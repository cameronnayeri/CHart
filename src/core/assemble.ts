// Project to letters: resolve, generate, assemble, space.
//
// A letter is a recipe of parts. Phase 1 has two recipes, written out by hand:
//   n  stem + arch
//   o  round
// Phase 3 turns recipes into data and adds mirror, rotate and clip.

import { type Shape, pt } from './geometry.ts';
import type { PartType } from './schema.ts';
import type { Project } from './project.ts';
import { type Resolver, createResolver } from './resolve.ts';
import { GENERATORS, type PartInputs, type PartShape, type PNode } from './parts/index.ts';
import { type SideKind, PROVISIONAL_WORD_SPACE, provisionalSidebearing } from './spacing.ts';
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
}

export interface Model {
  metrics: { upm: number; xHeight: number; ascender: number; descender: number; overshoot: number };
  /** In build order. */
  letters: Letter[];
  byName: Record<string, Letter>;
  /** Advance of the space. */
  space: number;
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
  width: number;
  left: SideKind;
  right: SideKind;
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
    width: foot,
    left: 'stem',
    right: 'landing',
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
  const width = o.nodes[0].at.x;
  return {
    parts: [{
      key: 'round', type: 'round', shape,
      measure: `counter ${fmt(i.nodes[0].at.x - i.nodes[2].at.x)}  ·  sides ${fmt(o.nodes[0].at.x - i.nodes[0].at.x)}  ·  top ${fmt(o.nodes[1].at.y - i.nodes[3].at.y)}  ·  bottom ${fmt(i.nodes[1].at.y - o.nodes[3].at.y)}`,
    }],
    width,
    left: 'round',
    right: 'round',
  };
}

const RECIPES: Record<(typeof LETTERS)[number], (r: Resolver, cache?: PartCache) => Built> = { n: buildN, o: buildO };

// ---------- model ----------

/** The whole pipeline. Pass the same cache on every call to rebuild only what changed. */
export function buildModel(project: Project, cache?: PartCache): Model {
  const font = createResolver(project);
  const counterWidth = font.get('proportion.counterWidth');
  const letters: Letter[] = [];
  const limits: string[] = [];
  for (const name of LETTERS) {
    const r = project.letters[name]?.offsets ? createResolver(project, name) : font;
    const built = RECIPES[name](r, cache);
    const lsb = provisionalSidebearing(built.left, counterWidth) + (project.letters[name]?.spacing?.left ?? 0);
    const rsb = provisionalSidebearing(built.right, counterWidth) + (project.letters[name]?.spacing?.right ?? 0);
    const parts: PartInstance[] = built.parts.map((p) => ({ ...p, shape: movePart(p.shape, lsb) }));
    for (const p of parts) for (const l of p.shape.limits) limits.push(`${name} ${p.key}: ${l}`);
    letters.push({
      name,
      unicode: name.codePointAt(0)!,
      parts,
      contours: parts.flatMap((p) => p.shape.contours),
      lsb,
      width: built.width,
      rsb,
      advance: lsb + built.width + rsb,
      partTypes: [...new Set(parts.map((p) => p.type))],
    });
  }
  return {
    metrics: {
      upm: project.metrics.upm ?? 1000,
      xHeight: font.get('metrics.xHeight'),
      ascender: font.get('metrics.ascender'),
      descender: font.get('metrics.descender'),
      overshoot: font.get('metrics.overshoot'),
    },
    letters,
    byName: Object.fromEntries(letters.map((l) => [l.name, l])),
    space: Math.max(0, counterWidth) * PROVISIONAL_WORD_SPACE,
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
