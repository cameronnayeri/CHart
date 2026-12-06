// Project to letters: resolve, generate, assemble, space.
//
// A letter is a recipe of parts. Phase 1 has two recipes, written out by hand:
//   n  stem + arch
//   o  round
// Phase 3 turns recipes into data and adds mirror, rotate and clip.

import { type Shape, bounds, pt } from './geometry.ts';
import type { PartType } from './schema.ts';
import type { Project } from './project.ts';
import { type Resolver, createResolver } from './resolve.ts';
import { GENERATORS, type PartInputs, type PartShape, type PNode } from './parts/index.ts';
import {
  type Side, type SideMeasure, type Zone, ROWS, autoSidebearing, counterArea, measureFromRows, moveMeasure, rows, scanRows, sideClassOf,
} from './spacing.ts';
import { type FontSource, type GlyphSource, notdef } from './font.ts';

export interface PartInstance {
  /** Unique within the letter, e.g. `stem`, `arch`. */
  key: string;
  type: PartType;
  /** The part in glyph coordinates. */
  shape: PartShape;
  /** One-line measurements for the status line. */
  measure: string;
}

/** How one side of a letter got its sidebearing. */
export interface SideInfo {
  /** Side class id and what the side is built from (spacing.ts). */
  classId: string;
  classLabel: string;
  /** Letters sharing this side, and the one the engine measured. */
  members: string[];
  measuredOn: string;
  /** Engine value: distance from the outermost ink to the sidebearing line. */
  auto: number;
  classOffset: number;
  letterOffset: number;
  /** This letter's own white, in glyph coordinates. */
  measure: SideMeasure;
}

export interface Letter {
  name: string;
  unicode: number;
  parts: PartInstance[];
  /** All contours in glyph coordinates. Parts may overlap. */
  contours: Shape;
  /** Left sidebearing, width of the black, right sidebearing. */
  lsb: number;
  width: number;
  rsb: number;
  advance: number;
  /** Part parameters this letter reads, for the Part group of the panel. */
  partTypes: PartType[];
  sides: Record<Side, SideInfo>;
}

export interface SpacingInfo {
  zone: Zone;
  /** Depth in font units. */
  depth: number;
  /** White beside each side, in square units: space ratio × n counter area. */
  target: number;
  /** Area of the n counter, between the stems from the baseline to the x-height. */
  counterArea: number;
}

export interface Model {
  metrics: { upm: number; xHeight: number; ascender: number; descender: number; overshoot: number };
  /** In build order. */
  letters: Letter[];
  byName: Record<string, Letter>;
  /** Advance of the space. */
  space: number;
  spacing: SpacingInfo;
  /** Values a generator clamped to keep a shape valid, as `letter part: what`. */
  limits: string[];
}

/** Letters this phase can build, in build order. */
export const LETTERS = ['n', 'o'] as const;

// ---------- part cache ----------
// Generators are pure, so a part is rebuilt only when one of its inputs changed.

export type PartCache = Map<string, PartShape>;

function generate<K extends PartType>(type: K, input: PartInputs[K], cache?: PartCache): PartShape {
  if (!cache) return GENERATORS[type](input);
  const key = type + '|' + Object.values(input).join(',');
  let shape = cache.get(key);
  if (!shape) {
    if (cache.size > 2000) cache.clear();
    shape = GENERATORS[type](input);
    cache.set(key, shape);
  }
  return shape;
}

function movePart(shape: PartShape, dx: number): PartShape {
  if (dx === 0) return shape;
  const mv = <T extends { x: number; y: number } | undefined>(p: T): T => (p ? (pt(p.x + dx, p.y) as T) : p);
  const node = (n: PNode): PNode => ({ ...n, at: mv(n.at), in: mv(n.in), out: mv(n.out) });
  return {
    ...shape,
    edges: shape.edges.map((e) => ({ ...e, nodes: e.nodes.map(node) })),
    contours: shape.contours.map((c) => ({
      start: mv(c.start),
      segs: c.segs.map((s) => (s.kind === 'line' ? { kind: 'line', to: mv(s.to) } : { kind: 'cubic', c1: mv(s.c1), c2: mv(s.c2), to: mv(s.to) })),
    })),
  };
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

// ---------- recipes ----------

interface Built {
  parts: { key: string; type: PartType; shape: PartShape; measure: string }[];
}

function buildN(r: Resolver, cache?: PartCache): Built {
  const X = r.get('metrics.xHeight');
  const stemWeight = r.get('weight.stem') + r.get('stem.weightOffset');
  const stemShape = generate('stem', { weight: stemWeight, bottom: 0, top: X, topCut: r.get('stem.topCut') }, cache);
  const drawnStem = stemShape.edges[0].nodes[1].at.x; // weight after the generator's own limits
  const stemTop = stemShape.edges[0].nodes[2].at.y;
  const counter = r.get('arch.width');
  const landing = r.get('weight.stem') * r.get('arch.landingWeight');
  const thin = r.get('weight.stem') * r.get('weight.contrast');
  const archShape = generate('arch', {
    xHeight: X,
    overshoot: r.get('metrics.overshoot'),
    stem: drawnStem,
    stemTop,
    counter,
    landing,
    thin,
    shoulder: r.get('arch.shoulder'),
    apexShift: r.get('arch.apexShift'),
    tension: r.get('traits.tension'),
    agreement: r.get('traits.agreement'),
    stress: r.get('traits.stressAngle'),
    joinDepth: r.get('traits.joinDepth'),
    joinThinning: r.get('traits.joinThinning'),
  }, cache);
  const foot = archShape.edges[0].nodes[0].at.x;
  const innerFoot = archShape.edges[1].nodes[4].at.x;
  const apexOut = archShape.edges[0].nodes[2].at, apexIn = archShape.edges[1].nodes[2].at;
  return {
    parts: [
      { key: 'stem', type: 'stem', shape: stemShape, measure: `weight ${fmt(drawnStem)}` },
      {
        key: 'arch', type: 'arch', shape: archShape,
        measure: `counter ${fmt(innerFoot - drawnStem)}  ·  top ${fmt(apexOut.y - apexIn.y)}  ·  landing ${fmt(foot - innerFoot)}`,
      },
    ],
  };
}

function buildO(r: Resolver, cache?: PartCache): Built {
  const side = r.get('weight.stem') * r.get('weight.curveWeight');
  const thin = r.get('weight.stem') * r.get('weight.contrast');
  const shape = generate('round', {
    xHeight: r.get('metrics.xHeight'),
    overshoot: r.get('metrics.overshoot'),
    counter: r.get('round.width'),
    side,
    thin,
    tension: r.get('traits.tension') + r.get('round.tensionOffset'),
    agreement: r.get('traits.agreement'),
    stress: r.get('traits.stressAngle'),
    bias: r.get('traits.bias'),
  }, cache);
  const [o, i] = shape.edges;
  return {
    parts: [{
      key: 'round', type: 'round', shape,
      measure: `counter ${fmt(i.nodes[0].at.x - i.nodes[2].at.x)}  ·  sides ${fmt(o.nodes[0].at.x - i.nodes[0].at.x)}  ·  top ${fmt(o.nodes[1].at.y - i.nodes[3].at.y)}  ·  bottom ${fmt(i.nodes[1].at.y - o.nodes[3].at.y)}`,
    }],
  };
}

const RECIPES: Record<(typeof LETTERS)[number], (r: Resolver, cache?: PartCache) => Built> = { n: buildN, o: buildO };

// ---------- model ----------

/** The whole pipeline. Pass the same cache on every call to rebuild only what changed. */
export function buildModel(project: Project, cache?: PartCache): Model {
  const font = createResolver(project);
  const limits: string[] = [];

  // 1. Draw every letter at its own origin.
  const drawn = LETTERS.map((name) => {
    const r = project.letters[name]?.offsets ? createResolver(project, name) : font;
    const built = RECIPES[name](r, cache);
    for (const p of built.parts) for (const l of p.shape.limits) limits.push(`${name} ${p.key}: ${l}`);
    const contours = built.parts.flatMap((p) => p.shape.contours);
    return { name, built, contours, box: bounds(contours) };
  });

  // 2. Measure the white. The target is the space ratio times the n counter.
  const xHeight = font.get('metrics.xHeight');
  const over = font.get('spacing.zoneOvershoot');
  const zone: Zone = { bottom: -over, top: xHeight + over };
  const H = zone.top - zone.bottom;
  const depth = font.get('spacing.depth') * xHeight;
  const n = drawn.find((d) => d.name === 'n');
  const nCounter = n ? counterArea(n.contours, xHeight) : font.get('proportion.counterWidth') * xHeight;
  const target = font.get('spacing.spaceRatio') * nCounter;
  const ys = rows(zone.bottom, zone.top, ROWS);
  const measured = new Map<string, Record<Side, SideMeasure>>(drawn.map((d) => {
    const runs = scanRows(d.contours, ys);
    return [d.name, { left: measureFromRows(runs, ys, 'left', depth), right: measureFromRows(runs, ys, 'right', depth) }];
  }));

  // 3. Each side takes its class's value, measured on the first member that exists,
  //    plus the class offset and the letter offset. Sidebearings and advances are
  //    rounded to whole units, as the font stores them.
  const letters: Letter[] = drawn.map(({ name, built, box }) => {
    const own = measured.get(name)!;
    const side = (s: Side) => {
      const cls = sideClassOf(name, s);
      const measuredOn = cls.members.find((m) => measured.has(m)) ?? name;
      const classOffset = cls.members.length > 1 ? project.sideClasses?.[cls.id] ?? 0 : 0;
      const letterOffset = project.letters[name]?.spacing?.[s] ?? 0;
      const auto = autoSidebearing(measured.get(measuredOn)![s], target, H);
      return { classId: cls.id, classLabel: cls.label, members: cls.members, measuredOn, auto, classOffset, letterOffset, total: auto + classOffset + letterOffset };
    };
    const L = side('left'), R = side('right');
    // Hold: a letter is never narrower than its own ink, so it cannot overlap the
    // next copy of itself. Only reached when the space ratio is far below its range.
    const short = -(L.total + (own.left.extreme - box.xMin) + R.total + (box.xMax - own.right.extreme));
    if (short > 0) {
      L.total += short / 2;
      R.total += short / 2;
      limits.push(`${name} spacing: sidebearings held so the letter does not overlap itself`);
    }
    // A sidebearing is measured from the outermost ink in the zone; the font measures
    // it from the outermost ink anywhere. They differ only for letters reaching outside the zone.
    const width = box.xMax - box.xMin;
    const lsb = Math.round(L.total + (own.left.extreme - box.xMin));
    // Rounding must not undo the hold.
    const advance = Math.max(Math.round(lsb + width + R.total + (box.xMax - own.right.extreme)), short > 0 ? Math.ceil(width) : -Infinity);
    const dx = lsb - box.xMin;
    const parts: PartInstance[] = built.parts.map((p) => ({ ...p, shape: movePart(p.shape, dx) }));
    const { total: _l, ...left } = L;
    const { total: _r, ...right } = R;
    return {
      name,
      unicode: name.codePointAt(0)!,
      parts,
      contours: parts.flatMap((p) => p.shape.contours),
      lsb,
      width,
      rsb: advance - lsb - width,
      advance,
      partTypes: [...new Set(parts.map((p) => p.type))],
      sides: {
        left: { ...left, measure: moveMeasure(own.left, dx) },
        right: { ...right, measure: moveMeasure(own.right, dx) },
      },
    };
  });

  return {
    metrics: {
      upm: project.metrics.upm ?? 1000,
      xHeight,
      ascender: font.get('metrics.ascender'),
      descender: font.get('metrics.descender'),
      overshoot: font.get('metrics.overshoot'),
    },
    letters,
    byName: Object.fromEntries(letters.map((l) => [l.name, l])),
    space: Math.max(0, Math.round(font.get('spacing.wordSpace'))),
    spacing: { zone, depth, target, counterArea: nCounter },
    limits,
  };
}

/** The model as a font source, for the OTF and UFO writers. */
export function toFontSource(model: Model, names = { familyName: 'Sans Builder Test', styleName: 'Regular' }): FontSource {
  const space: GlyphSource = { name: 'space', unicodes: [0x20], advance: Math.round(model.space), contours: [] };
  const glyphs: GlyphSource[] = model.letters.map((l) => ({
    name: l.name,
    unicodes: [l.unicode],
    advance: Math.round(l.advance),
    contours: l.contours,
  }));
  return {
    ...names,
    version: '0.001',
    designer: 'Cameron Nayeri',
    upm: model.metrics.upm,
    xHeight: Math.round(model.metrics.xHeight),
    // No capitals until phase 7. A plausible value keeps apps that read it happy.
    capHeight: Math.round(model.metrics.ascender * 0.946),
    ascender: Math.round(model.metrics.ascender),
    descender: Math.round(model.metrics.descender),
    glyphs: [notdef, space, ...glyphs],
  };
}
