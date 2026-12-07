// Project to letters: resolve, generate, assemble, space.
//
// A letter is a recipe of parts (recipes.ts). Each step resolves its values for the
// letter, runs the part's generator (cached: a part is rebuilt only when its inputs
// change), and places the result: next to the part before it, cut open (clip.ts), or
// turned over (transform.ts). Spacing then reads the finished letters (spacing.ts).

import { type Pt, type Shape, bounds, pt } from './geometry.ts';
import type { PartType } from './schema.ts';
import type { Project } from './project.ts';
import { type Resolver, createResolver } from './resolve.ts';
import { GENERATORS, NODE_NAMES, contoursOf, cutC, cutE, cutR, type PartInputs, type PartShape, type PNode } from './parts/index.ts';
import type { NodeDelta } from './project.ts';
import { movePart, rotatePart } from './transform.ts';
import { LETTERS, RECIPES, stepsOf } from './recipes.ts';
import {
  type Side, type SideMeasure, type Zone, ROWS, autoSidebearing, counterArea, measureFromRows, moveMeasure, rows, scanRows, sideClassOf, zoneExtremes,
} from './spacing.ts';
import { type FontSource, type GlyphSource, notdef } from './font.ts';

export { LETTERS };

export interface PartInstance {
  /** Unique within the letter, e.g. `stem`, `arch`, `arch2`. */
  key: string;
  type: PartType;
  /** The resolved values the generator was given. */
  inputs: Record<string, number>;
  /** How the part was placed, when it was turned. */
  transform?: 'rotate180';
  /** Size of the part as generated, before hand edits: the frame its edits are stored in. */
  frame: { w: number; h: number };
  /** Direction of the part's frame on the page: -1 where the part was turned over. */
  orient: { x: 1 | -1; y: 1 | -1 };
  /** Nodes and handles (`outer.apex.out`) that can be dragged. Hidden nodes and nodes a cut made are not. */
  editable: string[];
  /** Nodes and handles carrying a hand edit, and where it is stored. */
  edited: Record<string, 'part' | 'letter' | 'both'>;
  /** Edited nodes whose edit was made when the part was more than a quarter larger or smaller. */
  far: string[];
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

const fmt = (n: number) => String(Math.round(n * 10) / 10);

// ---------- hand edits ----------

/** How far from its size at the time of the edit a part can drift before the edit is marked. */
export const FAR = 0.25;

interface Edited {
  shape: PartShape;
  frame: { w: number; h: number };
  edited: Record<string, 'part' | 'letter' | 'both'>;
  far: string[];
}

/**
 * Apply hand edits to a generated part: each node moves by its delta times the part's
 * width and height, carrying its handles; a handle delta (`name.in`, `name.out`) moves
 * that handle alone. Part-scope and letter-scope deltas on the same node add up.
 */
function applyEdits(shape: PartShape, part?: Record<string, NodeDelta>, letter?: Record<string, NodeDelta>): Edited {
  const b = bounds(shape.contours);
  const frame = { w: Math.max(b.xMax - b.xMin, 1), h: Math.max(b.yMax - b.yMin, 1) };
  const edited: Record<string, 'part' | 'letter' | 'both'> = {};
  const far: string[] = [];
  const names = new Set([...Object.keys(part ?? {}), ...Object.keys(letter ?? {})]);
  if (!names.size) return { shape, frame, edited, far };
  const total = (name: string) => {
    const a = part?.[name], c = letter?.[name];
    if (!a && !c) return null;
    edited[name] = a && c ? 'both' : a ? 'part' : 'letter';
    for (const d of [a, c]) {
      if (d?.w && d.h && (Math.abs(frame.w / d.w - 1) > FAR || Math.abs(frame.h / d.h - 1) > FAR) && !far.includes(name.replace(/\.(in|out)$/, ''))) {
        far.push(name.replace(/\.(in|out)$/, ''));
      }
    }
    return pt(((a?.dx ?? 0) + (c?.dx ?? 0)) * frame.w, ((a?.dy ?? 0) + (c?.dy ?? 0)) * frame.h);
  };
  const add = (p: Pt | undefined, d: Pt | null) => (p && d ? pt(p.x + d.x, p.y + d.y) : p);
  const node = (n: PNode): PNode => {
    const d = total(n.name), din = total(`${n.name}.in`), dout = total(`${n.name}.out`);
    if (!d && !din && !dout) return n;
    return { ...n, at: add(n.at, d)!, in: add(add(n.in, d), din), out: add(add(n.out, d), dout) };
  };
  const edges = shape.edges.map((e) => ({ ...e, nodes: e.nodes.map(node) }));
  return { shape: { ...shape, edges, contours: contoursOf(edges) }, frame, edited, far };
}

/** Nodes of a placed part that can be dragged, with their handles on a part that was not cut. */
function editableOf(shape: PartShape): string[] {
  const own = new Set(NODE_NAMES[shape.type]);
  const out: string[] = [];
  for (const n of shape.edges.flatMap((e) => e.nodes)) {
    if (n.hidden || !own.has(n.name)) continue;
    out.push(n.name);
    if (!shape.variant) {
      if (n.in) out.push(`${n.name}.in`);
      if (n.out) out.push(`${n.name}.out`);
    }
  }
  return out;
}

// ---------- recipes ----------

type Built = PartInstance[];

/** Everything a stem, arch or round needs from the resolver, for one letter. */
function stemInput(r: Resolver, top: number): PartInputs['stem'] {
  return { weight: r.get('weight.stem') + r.get('stem.weightOffset'), bottom: 0, top, topCut: r.get('stem.topCut') };
}

function archInput(r: Resolver, stem: number, stemTop: number): PartInputs['arch'] {
  return {
    xHeight: r.get('metrics.xHeight'),
    overshoot: r.get('metrics.overshoot'),
    stem,
    stemTop,
    counter: r.get('arch.width'),
    landing: r.get('weight.stem') * r.get('arch.landingWeight'),
    thin: r.get('weight.stem') * r.get('weight.contrast'),
    shoulder: r.get('arch.shoulder'),
    apexShift: r.get('arch.apexShift'),
    tension: r.get('traits.tension'),
    agreement: r.get('traits.agreement'),
    stress: r.get('traits.stressAngle'),
    joinDepth: r.get('traits.joinDepth'),
    joinThinning: r.get('traits.joinThinning'),
  };
}

function roundInput(r: Resolver): PartInputs['round'] {
  return {
    xHeight: r.get('metrics.xHeight'),
    overshoot: r.get('metrics.overshoot'),
    counter: r.get('round.width'),
    side: r.get('weight.stem') * r.get('weight.curveWeight'),
    thin: r.get('weight.stem') * r.get('weight.contrast'),
    tension: r.get('traits.tension') + r.get('round.tensionOffset'),
    agreement: r.get('traits.agreement'),
    stress: r.get('traits.stressAngle'),
    bias: r.get('traits.bias'),
  };
}

/** Cache a cut part by everything it was made from, like the generators. */
function cached(kind: string, f: () => PartShape, key: Record<string, number | string>, cache?: PartCache): PartShape {
  if (!cache) return f();
  const k = kind + '|' + Object.values(key).join(',');
  let shape = cache.get(k);
  if (!shape) {
    if (cache.size > 2000) cache.clear();
    shape = f();
    cache.set(k, shape);
  }
  return shape;
}

/** A cache key for a set of hand edits. */
const editKey = (e: Edited) => (Object.keys(e.edited).length ? JSON.stringify(e.shape.edges.map((x) => x.nodes.map((n) => [n.at, n.in, n.out]))) : '');

function measureOf(type: PartType, shape: PartShape): string {
  if (type === 'stem') {
    const n = shape.edges[0].nodes;
    return `weight ${fmt(n[1].at.x - n[0].at.x)}`;
  }
  if (type === 'crossbar') {
    const n = shape.edges[0].nodes;
    return `weight ${fmt(n[2].at.y - n[1].at.y)}  ·  length ${fmt(n[1].at.x - n[0].at.x)}`;
  }
  if (type === 'arch') {
    const o = shape.edges[0].nodes, i = shape.edges[1].nodes;
    const apexOut = o.find((n) => n.name === 'outer.apex')!.at, apexIn = i.find((n) => n.name === 'inner.apex')!.at;
    if (shape.variant) return `top ${fmt(apexOut.y - apexIn.y)}`;
    const foot = o[0].at.x, innerFoot = i[4].at.x, stemRight = i[1].at.x;
    return `counter ${fmt(innerFoot - stemRight)}  ·  top ${fmt(apexOut.y - apexIn.y)}  ·  landing ${fmt(foot - innerFoot)}`;
  }
  const o = shape.edges[0].nodes, i = shape.edges[1].nodes;
  const get = (e: typeof o, name: string) => e.find((n) => n.name === name)?.at;
  const oTop = get(o, 'outer.top')!, iTop = get(i, 'inner.top')!, oBottom = get(o, 'outer.bottom')!, iBottom = get(i, 'inner.bottom')!;
  const oLeft = get(o, 'outer.left')!, iLeft = get(i, 'inner.left')!;
  const sides = `left ${fmt(iLeft.x - oLeft.x)}`;
  if (shape.variant) return `${sides}  ·  top ${fmt(oTop.y - iTop.y)}  ·  bottom ${fmt(iBottom.y - oBottom.y)}`;
  const iRight = get(i, 'inner.right')!;
  return `counter ${fmt(iRight.x - iLeft.x)}  ·  sides ${fmt(iLeft.x - oLeft.x)}  ·  top ${fmt(oTop.y - iTop.y)}  ·  bottom ${fmt(iBottom.y - oBottom.y)}`;
}

/** Run a letter's steps. Parts are drawn from x = 0; spacing places the letter later. */
function build(letter: string, r: Resolver, project: Project, cache?: PartCache): Built {
  const X = r.get('metrics.xHeight');
  const out: Built = [];
  const placed = new Map<string, { shape: PartShape; type: PartType }>();
  // Arches always leave an x-height stem, whatever stem the letter has, so the h arch
  // is the n arch exactly.
  const xStem = generate('stem', stemInput(r, X), cache);
  const xStemTop = xStem.edges[0].nodes[2].at.y;
  const own = project.letters[letter]?.nodes;
  /** This letter's hand edits on one part instance, keyed by node name. */
  const letterEdits = (key: string) => {
    if (!own) return undefined;
    const out: Record<string, NodeDelta> = {};
    for (const [k, d] of Object.entries(own)) if (k.startsWith(key + '.')) out[k.slice(key.length + 1)] = d;
    return out;
  };
  for (const step of stepsOf(letter)) {
    let shape: PartShape;
    let inputs: Record<string, number>;
    let edits: Edited;
    const edit = (s: PartShape) => (edits = applyEdits(s, project.parts[step.part]?.nodes, letterEdits(step.key))).shape;
    if (step.part === 'stem') {
      const input = stemInput(r, step.top === 'ascender' ? r.get('metrics.ascender') : X);
      shape = edit(generate('stem', input, cache));
      inputs = { ...input };
    } else if (step.part === 'arch') {
      // The stem this arch leaves: a stem, or the landing stem of an earlier arch.
      const from = placed.get(step.on)!;
      let leave: number, at: number;
      if (from.type === 'stem') {
        const n = from.shape.edges[0].nodes;
        at = n[0].at.x;
        leave = n[1].at.x - n[0].at.x;
      } else {
        const o = from.shape.edges[0].nodes, i = from.shape.edges[1].nodes;
        at = i[i.length - 1].at.x; // inner foot: left edge of the landing stem
        leave = o[0].at.x - at; // outer foot minus inner foot
      }
      const input = archInput(r, leave, xStemTop);
      shape = edit(generate('arch', input, cache));
      inputs = { ...input };
      if (step.clip === 'r') {
        const reach = r.get('traits.terminalReach'), terminalAngle = r.get('traits.terminalAngle');
        const base = shape;
        shape = cached('arch.r', () => cutR(base, reach, terminalAngle), { ...input, reach, terminalAngle, edits: editKey(edits!) }, cache);
        inputs = { ...input, reach, terminalAngle };
      }
      shape = movePart(shape, at);
    } else if (step.part === 'round') {
      const input = roundInput(r);
      inputs = { ...input };
      const base = edit(generate('round', input, cache));
      const aperture = r.get('traits.aperture'), terminalAngle = r.get('traits.terminalAngle');
      if (step.clip === 'c') {
        shape = cached('round.c', () => cutC(base, aperture, terminalAngle), { ...input, aperture, terminalAngle, edits: editKey(edits!) }, cache);
        inputs = { ...input, aperture, terminalAngle };
      } else if (step.clip === 'e') {
        const barBottom = X * r.get('crossbar.height') - (r.get('weight.stem') * r.get('weight.contrast') * r.get('crossbar.weight')) / 2;
        shape = cached('round.e', () => cutE(base, aperture, terminalAngle, barBottom), { ...input, aperture, terminalAngle, barBottom, edits: editKey(edits!) }, cache);
        inputs = { ...input, aperture, terminalAngle, barBottom };
      } else shape = base;
    } else {
      // A crossbar across a round: from the middle of its left stroke to the middle of its right.
      const across = placed.get(step.across)!.shape;
      const o = across.edges[0].nodes, i = across.edges[1].nodes;
      const left = o.find((n) => n.name === 'outer.left')!.at.x, innerLeft = i.find((n) => n.name === 'inner.left')!.at.x;
      const right = Math.max(...o.map((n) => n.at.x));
      const side = innerLeft - left;
      const weight = r.get('weight.stem') * r.get('weight.contrast') * r.get('crossbar.weight');
      // Held so the bar stays inside the counter, the same hold the e's cut applies.
      const iTop = i.find((n) => n.name === 'inner.top')!.at.y;
      const eye = o[0].at.y; // where the round was cut, under the bar
      const input = { x0: left + side / 2, x1: right - side / 2, y: Math.min(eye + weight / 2, iTop - weight / 2 - 1), weight };
      shape = edit(generate('crossbar', input, cache));
      inputs = { ...input };
    }
    const e = edits!;
    placed.set(step.key, { shape, type: step.part });
    out.push({
      key: step.key, type: step.part, shape, inputs, measure: measureOf(step.part, shape),
      frame: e.frame, orient: { x: 1, y: 1 }, editable: editableOf(shape), edited: e.edited, far: e.far,
    });
  }
  const recipe = RECIPES[letter];
  if ('transform' in recipe) {
    // Turn the whole letter over about the middle of its black and of the x-height.
    const b = bounds(out.flatMap((p) => p.shape.contours));
    return out.map((p) => ({ ...p, shape: rotatePart(p.shape, (b.xMin + b.xMax) / 2, X / 2), transform: recipe.transform, orient: { x: -1, y: -1 } }));
  }
  return out;
}

// ---------- model ----------

/** The whole pipeline. Pass the same cache on every call to rebuild only what changed. */
export function buildModel(project: Project, cache?: PartCache): Model {
  const font = createResolver(project);
  const limits: string[] = [];

  // 1. Draw every letter at its own origin.
  const drawn = LETTERS.map((name) => {
    const r = project.letters[name]?.offsets ? createResolver(project, name) : font;
    const built = build(name, r, project, cache);
    for (const p of built) for (const l of p.shape.limits) limits.push(`${name} ${p.key}: ${l}`);
    const contours = built.flatMap((p) => p.shape.contours);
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
    const exact = zoneExtremes(d.contours, zone);
    return [d.name, { left: measureFromRows(runs, ys, 'left', depth, exact.min), right: measureFromRows(runs, ys, 'right', depth, exact.max) }];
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
    const short = -(L.total - (own.left.extreme - box.xMin) + R.total - (box.xMax - own.right.extreme));
    if (short > 0) {
      L.total += short / 2;
      R.total += short / 2;
      limits.push(`${name} spacing: sidebearings held so the letter does not overlap itself`);
    }
    // A sidebearing is measured from the outermost ink in the zone; the font measures
    // it from the outermost ink anywhere (the bounding box). Where the letter reaches
    // further outside the zone (a hook, say), the font's sidebearing is that much smaller.
    const width = box.xMax - box.xMin;
    const lsb = Math.round(L.total - (own.left.extreme - box.xMin));
    // Rounding must not undo the hold, nor push a letter that just clears it under its ink.
    const advance = Math.max(Math.round(lsb + width + R.total - (box.xMax - own.right.extreme)), short > -1 ? Math.ceil(width) : -Infinity);
    const dx = lsb - box.xMin;
    const parts: PartInstance[] = built.map((p) => ({ ...p, shape: movePart(p.shape, dx) }));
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
