// Project to letters: resolve, generate, assemble, space.
//
// A letter is a recipe of parts (recipes.ts). Each step resolves its values for the
// letter, runs the part's generator (cached: a part is rebuilt only when its inputs
// change), and places the result: next to the part before it, cut open (clip.ts), or
// turned over (transform.ts). Spacing then reads the finished letters (spacing.ts).

import { type Pt, type Shape, bounds, pt, translate } from './geometry.ts';
import type { PartType } from './schema.ts';
import type { Project } from './project.ts';
import { type Resolver, createResolver } from './resolve.ts';
import { GENERATORS, NODE_NAMES, contoursOf, cutC, cutE, cutR, cutRoundAt, eCutSide, type PartInputs, type PartShape, type PNode } from './parts/index.ts';
import type { NodeDelta } from './project.ts';
import { flipPartY, mirrorPart, movePart, rotatePart, turnPart } from './transform.ts';
import { type Line, LETTERS, recipeOf, stepsOf } from './recipes.ts';
import {
  type Side, type SideMeasure, type Zone, ROWS, autoSidebearing, counterArea, measureFromMargins, moveMeasure, rows, scanMargins, sideClassOf, zoneExtremes,
} from './spacing.ts';
import { type FontSource, type GlyphSource, notdef } from './font.ts';
import { type FontInfo, FONT_INFO_DEFAULTS } from './naming.ts';

import { type Box, type CapRecipe, type CapSize, type Kit, type Placing, CAPS, CAP_RECIPES, FIGURES, FIGURE_RECIPES } from './caps.ts';
import { SYMBOL_RECIPES } from './symbols.ts';
import { ACCENTED, ACCENTED_GLYPHS, MARK_GLYPHS, markOf } from './accents.ts';
import { REQUIRED_CHARS, glyphNameOf, unicodeOf } from './charset.ts';
import { kernPairs, ufoKerning } from './kerning.ts';

export { LETTERS, CAPS, FIGURES };

/**
 * Which set a glyph belongs to: its spacing zone and target follow from it. Phase 8 adds
 * punctuation and symbols (each spaced in its own height) and marks (not spaced: they
 * are components of the accented letters).
 */
export type GlyphGroup = 'lower' | 'cap' | 'figure' | 'symbol' | 'mark';

/** Letters drawn with the kit (symbols.ts) that are spaced as lowercase or as capitals. */
const LOWER_EXTRA = ['ı', 'æ', 'œ', 'ø', 'ß', 'ð', 'þ', 'µ'];
const CAP_EXTRA = ['Æ', 'Œ', 'Ø', 'Ð', 'Þ'];
const OLD = new Set<string>([...LETTERS, ...CAPS, ...FIGURES]);
const ACCENTED_SET = new Set(ACCENTED_GLYPHS);

/** Punctuation, symbols and the extra letters, in code point order, then the marks (drawn first). */
export const SYMBOLS: readonly string[] = [
  ...MARK_GLYPHS,
  'ı',
  ...REQUIRED_CHARS.filter((c) => c !== ' ' && !OLD.has(c) && !ACCENTED_SET.has(c)),
];

export function groupOf(name: string): GlyphGroup {
  if (ACCENTED[name]) return groupOf(ACCENTED[name].base);
  if ((LETTERS as readonly string[]).includes(name) || LOWER_EXTRA.includes(name)) return 'lower';
  if ((CAPS as readonly string[]).includes(name) || CAP_EXTRA.includes(name)) return 'cap';
  if ((FIGURES as readonly string[]).includes(name)) return 'figure';
  if (markOf(name)) return 'mark';
  return 'symbol';
}

/** Every glyph drawn, in build order: lowercase, capitals, figures, then (phase 8) symbols and marks, then accented letters. */
export const GLYPHS: readonly string[] = [...LETTERS, ...CAPS, ...FIGURES, ...SYMBOLS, ...ACCENTED_GLYPHS];

/** Glyphs with an outline of their own: every glyph but the accented letters. */
const DRAWN_SET = new Set<string>([...LETTERS, ...CAPS, ...FIGURES, ...SYMBOLS]);

/** Sides of a glyph with fixed spacing, or none: punctuation is otherwise measured in its own height. */
const FIXED_ADVANCE: Record<string, (upm: number, ink: number) => number> = {
  '–': (upm) => upm / 2,
  '—': (upm) => upm,
  // Underscores join up: the advance is the ink, rounded up so the rounded outline fits.
  _: (_upm, ink) => Math.ceil(ink - 1e-6),
};

/**
 * Small marks sit in a lot of white of their own: measured in their own height, a period
 * gets the sidebearing of an o's side, which is tight beside a word. These glyphs take
 * that much more white (a starting point; a letter offset changes any of them).
 */
const SIDE_FACTOR: Record<string, number> = {
  '.': 1.9, ',': 1.9, ':': 1.7, ';': 1.7, '…': 1.5, '‚': 1.9, '„': 1.6, '·': 1.4, '•': 1.1,
  "'": 1.3, '"': 1.2, '‘': 1.6, '’': 1.6, '“': 1.4, '”': 1.4, '!': 1.25, '¡': 1.25, '?': 1, '¿': 1,
  '-': 0.75, '\u00ad': 0.75, '«': 0.8, '»': 0.8, '‹': 0.8, '›': 0.8,
};

export interface PartInstance {
  /** Unique within the letter, e.g. `stem`, `arch`, `arch2`. */
  key: string;
  type: PartType;
  /** The resolved values the generator was given. */
  inputs: Record<string, number>;
  /** How the part was placed, when the letter was turned over or mirrored. */
  transform?: 'rotate180' | 'mirror';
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
  /** How far the letter moved the whole part from where its recipe put it (phase 10). */
  moved?: { dx: number; dy: number };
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
  /** Lowercase, capital or figure (phase 7), symbol or mark (phase 8): decides the spacing zone. */
  group: GlyphGroup;
  /** Its code point; none for a glyph used only as a component (the capital marks). */
  unicode?: number;
  /** Other glyphs it is made of (phase 8): an accented letter's base and mark, the a and e of æ. In glyph coordinates. */
  components?: Component[];
  /** Where marks attach (phase 8): top and bottom on letters, _top and _bottom on marks. */
  anchors?: Record<string, Pt>;
  parts: PartInstance[];
  /** All contours in glyph coordinates. Parts may overlap. */
  contours: Shape;
  /**
   * How far spacing moved the glyph from where it was drawn (phase 10). Taking it off a
   * point gives the point in the letter's own frame, which stays put while the letter is
   * edited: the editor's view, its snapping and the sketch layer are held in that frame.
   */
  shift: number;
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
  /** Zone and target of the capitals and of the figures (phase 7). The fields above are the lowercase's. */
  groups: Record<'cap' | 'figure', { zone: Zone; target: number }>;
}

export interface Model {
  metrics: { upm: number; xHeight: number; ascender: number; descender: number; overshoot: number; capHeight: number; figureHeight: number };
  /** The lowercase, in build order. */
  letters: Letter[];
  /** Capitals and figures, in build order (phase 7). */
  caps: Letter[];
  figures: Letter[];
  /** Punctuation, symbols, marks and the extra letters (phase 8). */
  symbols: Letter[];
  /** Accented letters, built from components (phase 8). */
  accented: Letter[];
  /** Every glyph: lowercase, capitals, figures, then the phase 8 glyphs. */
  glyphs: Letter[];
  /**
   * Every glyph by name. From phase 8 the lowercase, capitals and figures are built with
   * the model and the rest when first asked for, here or through the lists above (see
   * buildModel), so asking for one glyph builds that glyph and what it is made of.
   */
  byName: Record<string, Letter>;
  /** Every glyph's name, in build order, without building any (phase 8). */
  names: readonly string[];
  /** Whether a glyph has been built yet (phase 8). */
  isBuilt(name: string): boolean;
  /** Advance of the space. */
  space: number;
  spacing: SpacingInfo;
  /** Values a generator clamped to keep a shape valid, as `letter part: what`. Reading it builds every glyph. */
  limits: string[];
  /** The holds of the glyphs built so far, without building the rest (phase 8): what the status line shows. */
  limitsSoFar: string[];
}

// ---------- part cache ----------
// Generators are pure, so a part is rebuilt only when one of its inputs changed.

export type PartCache = Map<string, PartShape>;

/**
 * Entries a cache keeps before it starts again. A rebuild of the phase 8 glyph set makes
 * about 1500, so the limit holds a few rebuilds; at the phase 7 limit (2000) a drag
 * emptied the cache on every frame and nothing was reused.
 */
const CACHE_LIMIT = 8000;

function generate<K extends PartType>(type: K, input: PartInputs[K], cache?: PartCache): PartShape {
  if (!cache) return GENERATORS[type](input);
  const key = type + '|' + Object.values(input).join(',');
  let shape = cache.get(key);
  if (!shape) {
    if (cache.size > CACHE_LIMIT) cache.clear();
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
function stemInput(r: Resolver, top: number, bottom = 0): PartInputs['stem'] {
  return { weight: r.get('weight.stem') + r.get('stem.weightOffset'), bottom, top, topCut: r.get('stem.topCut') };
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

/** A hook (parts/hook.ts): it leaves the stem's end and curls to a cut terminal. */
function hookInput(r: Resolver, stem: number): PartInputs['hook'] {
  return {
    depth: r.get('hook.depth'),
    overshoot: r.get('metrics.overshoot'),
    stem,
    reach: r.get('hook.reach'),
    thin: r.get('weight.stem') * r.get('weight.contrast'),
    tension: r.get('traits.tension'),
    join: r.get('hook.join'),
    terminalReach: r.get('traits.terminalReach'),
    terminalAngle: r.get('traits.terminalAngle'),
  };
}

/** Where the e's bar ends below: its cut. */
function eBarBottom(r: Resolver): number {
  return r.get('metrics.xHeight') * r.get('crossbar.height') - (r.get('weight.stem') * r.get('weight.contrast') * r.get('crossbar.weight')) / 2;
}

/**
 * Choices a construction makes from its values that every master has to share to
 * interpolate (phase 9), read from the Regular: which side of the round's widest point
 * the e is cut. Hand edits are left out: they reach every master alike.
 */
export function structureOf(project: Project): NonNullable<Project['structure']> {
  const r = createResolver(project, 'e');
  return { e: eCutSide(GENERATORS.round(roundInput(r)), eBarBottom(r)) };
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
    if (cache.size > CACHE_LIMIT) cache.clear();
    shape = f();
    cache.set(k, shape);
  }
  return shape;
}

/** A cache key for a set of hand edits. */
const editKey = (e: Edited) => (Object.keys(e.edited).length ? JSON.stringify(e.shape.edges.map((x) => x.nodes.map((n) => [n.at, n.in, n.out]))) : '');

function measureOf(type: PartType, shape: PartShape): string {
  const nodes = shape.edges.flatMap((e) => e.nodes);
  const at = (name: string) => nodes.find((n) => n.name === name)?.at;
  if (type === 'stem' || type === 'crossbar' || type === 'diagonal') {
    const n = shape.edges[0].nodes;
    const w = n[1].at.x - n[0].at.x, h = n[2].at.y - n[1].at.y;
    return type === 'crossbar' ? `weight ${fmt(h)}  ·  length ${fmt(w)}` : `width ${fmt(w)} at the ${type === 'stem' ? 'foot' : 'bottom'}`;
  }
  if (type === 'dot') return `size ${fmt(at('outer.top')!.y - at('outer.bottom')!.y)}`;
  if (type === 'spine') return `spine ${fmt(at('inner.spine')!.y - at('outer.spine')!.y)}  ·  top ${fmt(at('outer.upperTop')!.y - at('inner.upperTop')!.y)}`;
  if (type === 'hook') {
    const o = shape.edges[0].nodes, i = shape.edges[1].nodes;
    return `top ${fmt(Math.abs(o[1].at.y - i[2].at.y))}  ·  terminal ${fmt(Math.abs(o[0].at.x - i[3].at.x))}`;
  }
  if (type === 'arch') {
    const apexOut = at('outer.apex')!, apexIn = at('inner.apex')!;
    if (shape.variant) return `top ${fmt(apexOut.y - apexIn.y)}`;
    const o = shape.edges[0].nodes, i = shape.edges[1].nodes;
    const foot = o[0].at.x, innerFoot = i[4].at.x, stemRight = i[1].at.x;
    return `counter ${fmt(innerFoot - stemRight)}  ·  top ${fmt(apexOut.y - apexIn.y)}  ·  landing ${fmt(foot - innerFoot)}`;
  }
  if (type === 'bowl') {
    return `counter ${fmt(at('inner.right')!.x - at('inner.joinTop')!.x)}  ·  side ${fmt(at('outer.right')!.x - at('inner.right')!.x)}  ·  top ${fmt(at('outer.top')!.y - at('inner.top')!.y)}`;
  }
  const oTop = at('outer.top')!, iTop = at('inner.top')!, oBottom = at('outer.bottom')!, iBottom = at('inner.bottom')!;
  const oLeft = at('outer.left')!, iLeft = at('inner.left')!;
  const sides = `left ${fmt(iLeft.x - oLeft.x)}`;
  if (shape.variant) return `${sides}  ·  top ${fmt(oTop.y - iTop.y)}  ·  bottom ${fmt(iBottom.y - oBottom.y)}`;
  const iRight = at('inner.right')!;
  return `counter ${fmt(iRight.x - iLeft.x)}  ·  sides ${fmt(iLeft.x - oLeft.x)}  ·  top ${fmt(oTop.y - iTop.y)}  ·  bottom ${fmt(iBottom.y - oBottom.y)}`;
}

/** The diagonal strokes (and the z's bars) of one letter, from the v's width and weight. */
function diagonalSet(shape: 'v' | 'w' | 'x' | 'y' | 'z' | 'k', r: Resolver, stemRight: number): { key: string; type: 'diagonal' | 'crossbar'; input: Record<string, number> }[] {
  const X = r.get('metrics.xHeight'), desc = r.get('metrics.descender');
  const W = r.get('diagonal.width'), Dw = r.get('weight.stem') * r.get('diagonal.weight');
  const thin = Dw * (1 - clamp01(r.get('diagonal.vertexThinning')));
  const vo = Math.max(0, r.get('diagonal.vertexOvershoot'));
  /** Half the level width of a stroke of weight w running dx across and dy up. */
  const half = (dx: number, dy: number, w: number) => w / Math.max(dy / Math.hypot(dx, dy), 0.17) / 2;
  /** The same when the run depends on the answer (a stroke placed by its corners): solved by iterating. */
  const solveHalf = (dx: (h: number) => number, dy: number, w: number) => {
    let h = half(dx(w / 2), dy, w);
    for (let i = 0; i < 24; i++) h = half(dx(h), dy, w);
    return h;
  };
  const stroke = (key: string, x0: number, y0: number, x1: number, y1: number, wb = Dw, wt = Dw) =>
    ({ key, type: 'diagonal' as const, input: { x0, y0, x1, y1, weightBottom: wb, weightTop: wt } });
  /** A stroke from a bottom point to the top whose outer top corner sits on x = edge. */
  const toEdge = (key: string, xb: number, yb: number, edge: number, side: -1 | 1, wb: number, wt: number) => {
    const h = half(Math.abs(edge - xb), X - yb, wt);
    return stroke(key, xb, yb, edge - side * h, X, wb, wt);
  };
  switch (shape) {
    case 'v': {
      const xv = W / 2;
      return [toEdge('left', xv, -vo, 0, -1, thin, Dw), toEdge('right', xv, -vo, W, 1, thin, Dw)];
    }
    case 'w': {
      const Ww = W * 1.5, w = Dw * 0.94, t = w * (1 - clamp01(r.get('diagonal.vertexThinning')));
      const left = toEdge('stroke1', 0, 0, 0, -1, t, w).input.x1, right = Ww - (left as number);
      const mid = Ww / 2, b1 = (left + mid) / 2, b2 = (mid + right) / 2;
      return [
        stroke('stroke1', b1, -vo, left, X, t, w), stroke('stroke2', b1, -vo, mid, X, t, t),
        stroke('stroke3', b2, -vo, mid, X, t, t), stroke('stroke4', b2, -vo, right, X, t, w),
      ];
    }
    case 'x': {
      const Wx = W * 0.96, h = half(Wx, X, Dw);
      return [stroke('rising', h, 0, Wx - h, X), stroke('falling', Wx - h, 0, h, X, Dw * 0.94, Dw * 0.94)];
    }
    case 'y': {
      const xv = W / 2;
      const right = toEdge('right', xv, 0, W, 1, Dw, Dw);
      const xr = right.input.x1;
      // The right stroke runs on past the vertex down to the descender.
      const xd = xv + ((xr - xv) * desc) / X;
      return [toEdge('left', xv, 0, 0, -1, thin, Dw), stroke('right', xd, desc, xr, X)];
    }
    case 'z': {
      const Wz = W * 0.86, bar = r.get('weight.stem') * r.get('weight.contrast') * r.get('crossbar.weight');
      // The diagonal runs from the inside of one bar to the inside of the other, its outer
      // corners on the bars' ends, so the outline turns the corner without a step.
      const h = solveHalf((h) => Wz - 2 * h, X - 2 * bar, Dw);
      return [
        { key: 'top', type: 'crossbar', input: { x0: 0, x1: Wz, y: X - bar / 2, weight: bar } },
        { key: 'bottom', type: 'crossbar', input: { x0: 0, x1: Wz, y: bar / 2, weight: bar } },
        stroke('diagonal', h, bar, Wz - h, X - bar),
      ];
    }
    case 'k': {
      const Wk = stemRight + W * 0.72, yj = X * 0.34;
      // The arm's level foot sits inside the stem, its right corner on the stem's right
      // edge. Where the slanted arm is wider across than the stem, it narrows to the
      // stem's width at its foot, so no corner shows on either side of the stem.
      const fitOf = (h: number) => Math.min(1, Math.max(stemRight - 2, 2) / (2 * h));
      const ha = solveHalf((h) => Wk - h - (stemRight - h * fitOf(h)), X - yj, Dw);
      const fit = fitOf(ha);
      const xb = stemRight - ha * fit, xt = Wk - ha;
      // The leg leaves the middle of the arm and lands at the right.
      const f = 0.42;
      const legTop = { x: xb + (xt - xb) * f, y: yj + (X - yj) * f };
      const hl = solveHalf((h) => Wk - h - legTop.x, legTop.y, Dw);
      // Its top end is no wider across than the arm there, so it stays inside the arm.
      const armHalf = ha * (fit + (1 - fit) * f);
      return [stroke('arm', xb, yj, xt, X, Dw * fit, Dw), stroke('leg', Wk - hl, 0, legTop.x, legTop.y, Dw, Dw * Math.min(1, armHalf / hl))];
    }
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Run a letter's steps. Parts are drawn from x = 0; spacing places the letter later. */
function build(letter: string, r: Resolver, project: Project, cache?: PartCache): Built {
  const X = r.get('metrics.xHeight');
  const lines = { baseline: 0, xHeight: X, ascender: r.get('metrics.ascender'), descender: r.get('metrics.descender') };
  const recipe = recipeOf(letter, project.letters[letter]?.recipe);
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
  const push = (key: string, type: PartType, shape: PartShape, inputs: Record<string, number>, e: Edited, orient: PartInstance['orient'] = { x: 1, y: 1 }) => {
    placed.set(key, { shape, type });
    out.push({ key, type, shape, inputs, measure: measureOf(type, shape), frame: e.frame, orient, editable: editableOf(shape), edited: e.edited, far: e.far });
  };
  /** Where a stem ends against a hook: the hook's outer join, placed. */
  const hookEnd = (key: string) => placed.get(key)!.shape.edges[0].nodes.find((n) => n.name === 'outer.join')!.at.y;
  const stemWeight = r.get('weight.stem') + r.get('stem.weightOffset');

  for (const step of stepsOf(recipe)) {
    const edit = (s: PartShape, type: PartType = step.part as PartType, key = step.key) => applyEdits(s, project.parts[type]?.nodes, letterEdits(key));
    if (step.part === 'stem') {
      const end = (v: Line | { hook: string }) => (typeof v === 'string' ? lines[v] : hookEnd(v.hook));
      const input = stemInput(r, end(step.top), end(step.bottom));
      // A stem that ends in a hook has its end inside the hook: no cut there (the f).
      if (typeof step.top !== 'string') input.topCut = 0;
      const e = edit(generate('stem', input, cache));
      push(step.key, 'stem', e.shape, { ...input }, e);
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
      const e = edit(generate('arch', input, cache));
      let shape = e.shape, inputs: Record<string, number> = { ...input };
      if (step.clip === 'r') {
        const reach = r.get('traits.terminalReach'), terminalAngle = r.get('traits.terminalAngle');
        shape = cached('arch.r', () => cutR(e.shape, reach, terminalAngle), { ...input, reach, terminalAngle, edits: editKey(e) }, cache);
        inputs = { ...input, reach, terminalAngle };
      }
      push(step.key, 'arch', movePart(shape, at), inputs, e);
    } else if (step.part === 'round') {
      const input = roundInput(r);
      const e = edit(generate('round', input, cache));
      const aperture = r.get('traits.aperture'), terminalAngle = r.get('traits.terminalAngle');
      let shape = e.shape, inputs: Record<string, number> = { ...input };
      if (step.clip === 'c') {
        shape = cached('round.c', () => cutC(e.shape, aperture, terminalAngle), { ...input, aperture, terminalAngle, edits: editKey(e) }, cache);
        inputs = { ...input, aperture, terminalAngle };
      } else if (step.clip === 'e') {
        const barBottom = eBarBottom(r);
        // A Light or Bold master keeps the Regular's side of the widest point (phase 9).
        const keep = project.structure?.e;
        shape = cached('round.e', () => cutE(e.shape, aperture, terminalAngle, barBottom, keep), { ...input, aperture, terminalAngle, barBottom, keep: keep ?? '', edits: editKey(e) }, cache);
        inputs = { ...input, aperture, terminalAngle, barBottom };
      }
      push(step.key, 'round', shape, inputs, e);
    } else if (step.part === 'crossbar') {
      const weight = r.get('weight.stem') * r.get('weight.contrast') * r.get('crossbar.weight');
      let input: PartInputs['crossbar'];
      if ('across' in step) {
        // Across a round: from the middle of its left stroke to the middle of its right.
        const across = placed.get(step.across)!.shape;
        const o = across.edges[0].nodes, i = across.edges[1].nodes;
        const left = o.find((n) => n.name === 'outer.left')!.at.x, innerLeft = i.find((n) => n.name === 'inner.left')!.at.x;
        const right = Math.max(...o.map((n) => n.at.x));
        const side = innerLeft - left;
        // Held so the bar stays inside the counter, the same hold the e's cut applies.
        const iTop = i.find((n) => n.name === 'inner.top')!.at.y;
        const eye = o[0].at.y; // where the round was cut, under the bar
        input = { x0: left + side / 2, x1: right - side / 2, y: Math.min(eye + weight / 2, iTop - weight / 2 - 1), weight };
      } else {
        // On a stem, its top at the x-height: a little over half the reach to the left, which
        // keeps the white beside the bar inside the spacing depth (DECISIONS.md, phase 5).
        const n = placed.get(step.on)!.shape.edges[0].nodes;
        const reach = r.get('crossbar.reach');
        input = { x0: n[0].at.x - reach * 0.55, x1: n[1].at.x + reach, y: X - weight / 2, weight };
      }
      const e = edit(generate('crossbar', input, cache));
      push(step.key, 'crossbar', e.shape, { ...input }, e);
    } else if (step.part === 'bowl') {
      const n = placed.get(step.on)!.shape.edges[0].nodes;
      const height = step.small ? X * r.get('bowl.aHeight') : X;
      const input: PartInputs['bowl'] = {
        xHeight: height,
        overshoot: r.get('metrics.overshoot'),
        stem: n[1].at.x - n[0].at.x,
        counter: r.get('bowl.width') * (step.small ? 0.92 : 1),
        side: r.get('weight.stem') * r.get('weight.curveWeight'),
        thin: r.get('weight.stem') * r.get('weight.contrast'),
        apexShift: r.get('bowl.apexShift'),
        tension: r.get('traits.tension'),
        agreement: r.get('traits.agreement'),
        stress: r.get('traits.stressAngle'),
        topJoin: r.get('bowl.topJoin'),
        bottomJoin: r.get('bowl.bottomJoin'),
        joinThinning: r.get('traits.joinThinning'),
      };
      const e = edit(generate('bowl', input, cache));
      push(step.key, 'bowl', movePart(e.shape, n[0].at.x), { ...input }, e);
    } else if (step.part === 'hook') {
      const input = hookInput(r, stemWeight);
      // Over a bowl (the double-storey a) the curl spans the bowl: its terminal ends above
      // the bowl's round side.
      const bowlSpan = r.get('bowl.width') + stemWeight * r.get('weight.curveWeight');
      if (step.reach === 'bowl') input.reach = bowlSpan - stemWeight * 0.5;
      if (step.reach === 'tail') {
        // The g's tail: under the bowl to within a twentieth of its far side, however long
        // the other hooks are (a longer Reach still lengthens it), starting higher up the
        // stem so the turn is larger, and turned further up at its end, as a bowl's
        // bottom would be.
        input.reach = bowlSpan * 0.95 + (input.reach - r.get('proportion.counterWidth') * 0.5);
        input.depth = Math.min(input.depth * 1.4, Math.max(-lines.descender * 0.8, input.depth));
        input.terminalReach = input.terminalReach + 0.35;
      }
      // The t's foot stops short of the end of the bar above it.
      if (step.reach === 'foot') input.reach *= 0.8;
      const e = edit(generate('hook', input, cache));
      let shape = e.shape;
      const d = input.depth, line = lines[step.line];
      let orient: PartInstance['orient'] = { x: 1, y: 1 };
      if (step.at === 'top') shape = movePart(shape, 0, line - d);
      else {
        shape = movePart(flipPartY(shape, d / 2), 0, line);
        orient = { x: 1, y: -1 };
      }
      push(step.key, 'hook', shape, { ...input }, e, orient);
    } else if (step.part === 'dot') {
      const n = placed.get(step.over)!.shape.edges[0].nodes;
      const size = stemWeight * r.get('dot.size');
      const want = X + r.get('dot.gap');
      // Held so the dot stays under the ascender, overshoot included.
      const y = Math.min(want, lines.ascender + r.get('metrics.overshoot') - size);
      const input = { cx: (n[0].at.x + n[1].at.x) / 2, y, size, roundness: r.get('dot.roundness') };
      const e = edit(generate('dot', input, cache));
      if (y < want - 1e-9) e.shape = { ...e.shape, limits: [...e.shape.limits, 'dot held under the ascender'] };
      push(step.key, 'dot', e.shape, input, e);
    } else if (step.part === 'spine') {
      const input: PartInputs['spine'] = {
        xHeight: X, overshoot: r.get('metrics.overshoot'), counter: r.get('spine.width'),
        side: r.get('weight.stem') * r.get('weight.curveWeight'), thin: r.get('weight.stem') * r.get('weight.contrast'),
        tension: r.get('traits.tension'), agreement: r.get('traits.agreement'), stress: r.get('traits.stressAngle'),
        balance: r.get('spine.balance'), slope: r.get('spine.slope'), aperture: r.get('traits.aperture'), terminalAngle: r.get('traits.terminalAngle'),
      };
      const e = edit(generate('spine', input, cache));
      push(step.key, 'spine', e.shape, { ...input }, e);
    } else {
      const stemRight = placed.get('stem')?.shape.edges[0].nodes[1].at.x ?? 0;
      for (const d of diagonalSet(step.shape, r, stemRight)) {
        if (d.type === 'crossbar') {
          const e = edit(generate('crossbar', d.input as unknown as PartInputs['crossbar'], cache), 'crossbar', d.key);
          push(d.key, 'crossbar', e.shape, d.input, e);
        } else {
          const e = edit(generate('diagonal', d.input as unknown as PartInputs['diagonal'], cache), 'diagonal', d.key);
          push(d.key, 'diagonal', e.shape, d.input, e);
        }
      }
    }
  }
  if (recipe.transform) {
    // Turn the whole letter over, or mirror it, about the middle of its black.
    const b = bounds(out.flatMap((p) => p.shape.contours));
    const cx = (b.xMin + b.xMax) / 2;
    if (recipe.transform === 'rotate180') return out.map((p) => ({ ...p, shape: rotatePart(p.shape, cx, X / 2), transform: 'rotate180', orient: { x: -1, y: -1 } }));
    return out.map((p) => ({ ...p, shape: mirrorPart(p.shape, cx), transform: 'mirror', orient: { x: (-p.orient.x) as 1 | -1, y: p.orient.y } }));
  }
  return out;
}

// ---------- capitals and figures (phase 7) ----------

/** Sizes of the capitals or the figures, for one letter's resolver. */
function capSize(r: Resolver, group: SizeGroup, upm = 1000): CapSize {
  const X = r.get('metrics.xHeight');
  const C = r.get('metrics.capHeight'), F = r.get('metrics.figureHeight');
  const H = group === 'cap' ? C : group === 'figure' ? F : X;
  const k = group === 'lower' ? 1 : r.get('weight.capRatio');
  const stem = r.get('weight.stem') * k;
  const S = (r.get('weight.stem') + r.get('stem.weightOffset')) * k;
  const D = stem * r.get('diagonal.weight');
  return {
    H, os: r.get('metrics.overshoot'), S,
    T: stem * r.get('weight.contrast') * r.get('crossbar.weight'),
    thin: stem * r.get('weight.contrast'),
    side: stem * r.get('weight.curveWeight'),
    D,
    vertex: D * (1 - clamp01(r.get('diagonal.vertexThinning'))),
    W: r.get(group === 'cap' ? 'proportion.capWidth' : group === 'figure' ? 'proportion.figureWidth' : 'proportion.counterWidth'),
    roundRatio: r.get('proportion.roundRatio'),
    bar: r.get('proportion.capBar'),
    aperture: clamp01(r.get('traits.aperture')) * 90,
    hookDepth: r.get('hook.depth') * (H / Math.max(X, 1)),
    xHeight: X,
    // Phase 8: what punctuation and marks are measured against. The dot is the i's.
    X, C, F,
    asc: r.get('metrics.ascender'), desc: r.get('metrics.descender'),
    upm,
    dot: (r.get('weight.stem') + r.get('stem.weightOffset')) * r.get('dot.size'),
    dotGap: r.get('dot.gap'),
    axis: X * 0.56,
  };
}

/** Which proportions a glyph built with the kit takes: the lowercase's, the capitals' or the figures'. */
export type SizeGroup = 'lower' | 'cap' | 'figure';

/** A glyph that is another drawn glyph, placed: an accented letter's base, or the a and e of æ. */
export interface Component {
  name: string;
  dx: number;
  dy: number;
}

/** A glyph as drawn, at its own origin: for the kit's components. */
type DrawnLookup = (name: string) => { built: Built; contours: Shape } | undefined;

/** Run a capital's or a figure's recipe (caps.ts) with a kit that places parts. */
function buildShaped(letter: string, r: Resolver, project: Project, cache?: PartCache): Built {
  const group = groupOf(letter) as 'cap' | 'figure';
  return runKit(letter, r, project, capSize(r, group), (group === 'cap' ? CAP_RECIPES : FIGURE_RECIPES)[letter], cache).built;
}

/**
 * Run a recipe with a kit that places parts (caps.ts). From phase 8 the kit can also
 * place dots, other drawn glyphs as components, and groups of parts turned, mirrored or
 * moved together, and can be given other sizes for one part of a glyph (the small
 * figures of a fraction).
 */
function runKit(letter: string, r: Resolver, project: Project, s0: CapSize, recipe: CapRecipe, cache?: PartCache, drawn?: DrawnLookup): { built: Built; components: Component[] } {
  const out: Built = [];
  const components: Component[] = [];
  const own = project.letters[letter]?.nodes;
  const letterEdits = (key: string) => {
    if (!own) return undefined;
    const o: Record<string, NodeDelta> = {};
    for (const [k, d] of Object.entries(own)) if (k.startsWith(key + '.')) o[k.slice(key.length + 1)] = d;
    return o;
  };
  const edit = (shape: PartShape, type: PartType, key: string) => applyEdits(shape, project.parts[type]?.nodes, letterEdits(key));
  const push = (key: string, type: PartType, shape: PartShape, inputs: Record<string, number>, e: Edited, orient: PartInstance['orient'] = { x: 1, y: 1 }, editable = true) => {
    out.push({ key, type, shape, inputs, measure: measureOf(type, shape), frame: e.frame, orient, editable: editable ? editableOf(shape) : [], edited: e.edited, far: e.far });
  };
  const boxOf = (shape: PartShape): Box => {
    const b = bounds(shape.contours);
    return { x0: b.xMin, x1: b.xMax, y0: b.yMin, y1: b.yMax };
  };
  const tension = r.get('traits.tension'), agreement = r.get('traits.agreement'), stress = r.get('traits.stressAngle');
  const terminalAngle = r.get('traits.terminalAngle');

  const make = (s: CapSize): Kit => {
  const kit: Kit = {
    s,
    sized: (o) => make({ ...s, ...o }),
    dot(key, cx, y, size = s.dot) {
      const input: PartInputs['dot'] = { cx, y, size, roundness: r.get('dot.roundness') };
      const e = edit(generate('dot', input, cache), 'dot', key);
      push(key, 'dot', e.shape, { ...input }, e);
      return boxOf(e.shape);
    },
    comp(name, dx = 0, dy = 0) {
      const d = drawn?.(name);
      if (!d) throw new Error(`${letter}: no glyph ${name} to use as a component`);
      components.push({ name, dx, dy });
      const b = bounds(d.contours);
      const parts: Record<string, Box> = {};
      for (const p of d.built) {
        const pb = bounds(p.shape.contours);
        parts[p.key] = { x0: pb.xMin + dx, x1: pb.xMax + dx, y0: pb.yMin + dy, y1: pb.yMax + dy };
      }
      return { x0: b.xMin + dx, x1: b.xMax + dx, y0: b.yMin + dy, y1: b.yMax + dy, parts };
    },
    place(fn, tIn) {
      const start = out.length;
      const own = fn();
      const placed = out.slice(start);
      if (!placed.length) return { x0: 0, x1: 0, y0: 0, y1: 0 };
      const b = bounds(placed.flatMap((p) => p.shape.contours));
      const cx = (b.xMin + b.xMax) / 2, cy = (b.yMin + b.yMax) / 2;
      // fn may ask to be mirrored or turned over, as a recipe does; tIn may depend on the box.
      const t: Placing = { ...(own === 'mirror' ? { mirror: true } : own === 'rotate180' ? { rotate: true } : {}), ...(typeof tIn === 'function' ? tIn({ x0: b.xMin, x1: b.xMax, y0: b.yMin, y1: b.yMax }) : tIn) };
      const moved = placed.map((p) => {
        let shape = p.shape, orient = p.orient, editable = p.editable;
        if (t.turn) {
          // A quarter turn about the group's middle. A turned part has no edit frame the editor can follow yet.
          shape = movePart(shape, -cx, -cy);
          shape = t.turn === 'cw' ? turnPart(shape) : turnPart(turnPart(turnPart(shape)));
          shape = movePart(shape, cx, cy);
          editable = [];
        }
        if (t.rotate) {
          shape = rotatePart(shape, cx, cy);
          orient = { x: (-orient.x) as 1 | -1, y: (-orient.y) as 1 | -1 };
        }
        if (t.mirror) {
          shape = mirrorPart(shape, cx);
          orient = { x: (-orient.x) as 1 | -1, y: orient.y };
        }
        if (t.flip) {
          shape = flipPartY(shape, cy);
          orient = { x: orient.x, y: (-orient.y) as 1 | -1 };
        }
        shape = movePart(shape, t.dx ?? 0, t.dy ?? 0);
        return { ...p, shape, orient, editable };
      });
      out.splice(start, placed.length, ...moved);
      const nb = bounds(moved.flatMap((p) => p.shape.contours));
      return { x0: nb.xMin, x1: nb.xMax, y0: nb.yMin, y1: nb.yMax };
    },
    stem(key, x, bottom = 0, top = s.H, weight = s.S) {
      const input: PartInputs['stem'] = { weight, bottom, top, topCut: 0 };
      const e = edit(generate('stem', input, cache), 'stem', key);
      const shape = movePart(e.shape, x);
      push(key, 'stem', shape, { ...input }, e);
      return boxOf(shape);
    },
    bar(key, x0, x1, y, weight = s.T) {
      const input: PartInputs['crossbar'] = { x0, x1, y, weight };
      const e = edit(generate('crossbar', input, cache), 'crossbar', key);
      push(key, 'crossbar', e.shape, { ...input }, e);
      return boxOf(e.shape);
    },
    diag(key, xb, yb, xt, yt, wb = s.D, wt = s.D) {
      const input: PartInputs['diagonal'] = { x0: xb, y0: yb, x1: xt, y1: yt, weightBottom: wb, weightTop: wt };
      const e = edit(generate('diagonal', input, cache), 'diagonal', key);
      push(key, 'diagonal', e.shape, { ...input }, e);
    },
    half(dx, dy, w) {
      // As the diagonal generator measures it. A run that depends on the answer (an end
      // placed by its own corner) is solved by iterating: it settles in a few steps.
      const at = (h: number) => w / Math.max(dy / Math.hypot(typeof dx === 'number' ? dx : dx(h), dy), 0.17) / 2;
      let h = at(w / 2);
      for (let i = 0; i < 24 && typeof dx !== 'number'; i++) h = at(h);
      return h;
    },
    round(key, o) {
      const input: PartInputs['round'] = {
        xHeight: o.height, overshoot: o.overshoot ?? s.os, counter: o.counter, side: s.side, thin: s.thin,
        tension: tension + r.get('round.tensionOffset'), agreement, stress: o.upright ? 0 : stress, bias: o.upright ? 0 : r.get('traits.bias'),
      };
      const e = edit(generate('round', input, cache), 'round', key);
      let shape = e.shape, inputs: Record<string, number> = { ...input };
      if (o.cut) {
        let [up, low] = o.cut;
        // A squat round (the bowls of 3 and 5) often cannot take a level cut: the cut is
        // then square across the stroke, as on the s. That is its normal shape, not a hold.
        const quiet = (x: PartShape): PartShape => ({ ...x, limits: x.limits.filter((l) => l !== 'terminal angle held perpendicular to the stroke') });
        const cutAt = (u: number, l: number) => {
          const tu = o.square?.[0] ? u : terminalAngle, tl = o.square?.[1] ? l : terminalAngle;
          return cached('round.cut', () => quiet(cutRoundAt(e.shape, u, tu, l, tl)), { ...input, up: u, low: l, tu, tl, edits: editKey(e) }, cache);
        };
        shape = cutAt(up, low);
        // A cut asked at 85 degrees or more means "as near the top or bottom as the stroke
        // allows" (the joins inside 3 and 5): with a tilted stress the extreme moves off 90,
        // so it steps back until it fits, rather than report a hold. If it still does not
        // fit at 60, the hold is the aperture's, and the cut stays as asked.
        const held = (x: PartShape) => x.limits.includes('aperture held to fit the stroke');
        const extreme = [up >= 85, low >= 85];
        if (held(shape) && (extreme[0] || extreme[1])) {
          let u = up, l = low, x = shape;
          while (held(x) && (extreme[0] ? u : l) > 60) {
            if (extreme[0]) u -= 2;
            if (extreme[1]) l -= 2;
            x = cutAt(u, l);
          }
          if (!held(x)) [shape, up, low] = [x, u, l];
        }
        inputs = { ...input, upper: up, lower: low, terminalAngle };
      }
      let orient: PartInstance['orient'] = { x: 1, y: 1 };
      if (o.mirror) {
        const b = bounds(shape.contours);
        shape = mirrorPart(shape, (b.xMin + b.xMax) / 2);
        orient = { x: -1, y: 1 };
      }
      const b = bounds(shape.contours);
      shape = movePart(shape, o.x - b.xMin, (o.y ?? 0));
      if (!o.dry) push(key, 'round', shape, inputs, e, orient);
      const ends = o.cut ? shape.edges.flatMap((ed) => ed.nodes.filter((n) => n.name.includes('terminal')).map((n) => ({ x: n.at.x, y: n.at.y }))) : [];
      return { ...boxOf(shape), ends };
    },
    bowl(key, o) {
      // A capital's bowl: two level strokes off the stem and half a round between their
      // ends. The counter is square where it meets the stem, as on a D, unlike the
      // lowercase bowl, whose strokes grow out of the stem as arches.
      const cw = Math.max(o.counter, 8), innerH = Math.max(o.height - 2 * s.thin, 4);
      // How much of the counter's width the curve takes: more when curves are round
      // (low tension), and never much more than a half circle of the counter's height.
      const rx = Math.max(Math.min(innerH * 0.62, cw * clamp01(0.8 - 0.6 * tension)), 2);
      // Upright (no stress angle), so its thin strokes end level where the bars take over.
      const half = { y: o.y, height: o.height, counter: 2 * rx, cut: [88, 88] as [number, number], square: [true, true] as [boolean, boolean], mirror: true, overshoot: 0, upright: true };
      // Placed by its right side: the counter ends the counter's width from the stem.
      const probe = kit.round(key, { ...half, x: 0, dry: true });
      const curve = kit.round(key, { ...half, x: o.x + s.S + cw + s.side - (probe.x1 - probe.x0) });
      const mid = o.y + o.height / 2;
      for (const [end, upper] of [['Top', true], ['Bottom', false]] as const) {
        const ends = curve.ends.filter((e) => (e.y > mid) === upper);
        const x1 = Math.max(...ends.map((e) => e.x)) + 1;
        const edge = upper ? o.y + o.height : o.y, inside = upper ? Math.min(...ends.map((e) => e.y)) : Math.max(...ends.map((e) => e.y));
        kit.bar(key + end, o.x + s.S / 2, Math.max(x1, o.x + s.S + 1), (edge + inside) / 2, Math.max(Math.abs(edge - inside), 2));
      }
      return { x0: o.x, x1: curve.x1, y0: o.y, y1: o.y + o.height };
    },
    cup(key, o) {
      // An O turned a quarter and cut square through its middle: what hangs below is the
      // U's bottom. Its thin strokes, turned upright, are as heavy as the stems they run
      // into, and it ends level at the depth, where the tangent is upright, so the stems
      // stand on it flush.
      const half = o.depth + s.os;
      const input: PartInputs['round'] = {
        xHeight: o.width, overshoot: 0, counter: Math.max(2 * (half - s.thin), 4), side: s.thin, thin: s.S,
        tension: tension + r.get('round.tensionOffset'), agreement, stress: 0, bias: 0,
      };
      const e = edit(generate('round', input, cache), 'round', key);
      // A cut keeps 2 degrees inside the quarter it falls in, so the closest to the middle is
      // 88: the ends stand a fraction of a unit off upright, inside the stems.
      const cut = cached('round.cut', () => cutRoundAt(e.shape, 88, 88, 88, 88), { ...input, up: 88, low: 88, tu: 88, tl: 88, edits: editKey(e) }, cache);
      // Three quarter turns: the cut side, on the right, now faces up.
      let shape = turnPart(turnPart(turnPart(cut)));
      const b = bounds(shape.contours);
      shape = movePart(shape, o.x - b.xMin, -s.os - b.yMin);
      // A turned part has no edit frame the editor can follow yet: it is not dragged.
      push(key, 'round', shape, { ...input, upper: 88, lower: 88 }, e, { x: 1, y: 1 }, false);
      // The ends are a few units off level (the 88 degree cut): the box's top is the lower
      // corner, up to which the stroke is whole, so a stem standing there leaves no notch.
      const ends = shape.edges.flatMap((ed) => ed.nodes).filter((n) => n.name.includes('terminal')).map((n) => n.at.y);
      return { ...boxOf(shape), y1: Math.min(...ends) };
    },
    hook(key, o) {
      const input: PartInputs['hook'] = {
        depth: o.depth, overshoot: s.os, stem: o.weight ?? s.S, reach: o.reach, thin: s.thin, tension, join: r.get('hook.join'),
        terminalReach: r.get('traits.terminalReach'), terminalAngle,
      };
      const e = edit(generate('hook', input, cache), 'hook', key);
      let shape = e.shape;
      let orient: PartInstance['orient'] = { x: 1, y: 1 };
      if (o.at === 'top') shape = movePart(shape, o.x, o.line - o.depth);
      else {
        shape = movePart(flipPartY(shape, o.depth / 2), o.x, o.line);
        orient = { x: 1, y: -1 };
      }
      push(key, 'hook', shape, { ...input }, e, orient);
      return { join: shape.edges[0].nodes.find((n) => n.name === 'outer.join')!.at.y };
    },
    spine(key, o) {
      const input: PartInputs['spine'] = {
        xHeight: o.height, overshoot: s.os, counter: o.counter, side: s.side, thin: s.thin, tension, agreement, stress,
        balance: r.get('spine.balance'), slope: r.get('spine.slope') * (o.height / Math.max(s.xHeight, 1)),
        aperture: r.get('traits.aperture'), terminalAngle,
      };
      const e = edit(generate('spine', input, cache), 'spine', key);
      const shape = movePart(e.shape, o.x);
      push(key, 'spine', shape, { ...input }, e);
      return boxOf(shape);
    },
  };
  return kit;
  };

  const transform = recipe(make(s0));
  if (transform) {
    const b = bounds(out.flatMap((p) => p.shape.contours));
    const cx = (b.xMin + b.xMax) / 2;
    if (transform === 'rotate180') return { built: out.map((p) => ({ ...p, shape: rotatePart(p.shape, cx, s0.H / 2), transform: 'rotate180', orient: { x: (-p.orient.x) as 1 | -1, y: (-p.orient.y) as 1 | -1 } })), components };
    return { built: out.map((p) => ({ ...p, shape: mirrorPart(p.shape, cx), transform: 'mirror', orient: { x: (-p.orient.x) as 1 | -1, y: p.orient.y } })), components };
  }
  return { built: out, components };
}

// ---------- model ----------

/** A shape moved by dx and rounded to whole units, as the font stores it. */
function roundedShape(shape: Shape, dx: number): Shape {
  const r = (q: Pt) => pt(Math.round(q.x + dx), Math.round(q.y));
  return shape.map((c) => ({ start: r(c.start), segs: c.segs.map((g) => (g.kind === 'line' ? { kind: 'line' as const, to: r(g.to) } : { kind: 'cubic' as const, c1: r(g.c1), c2: r(g.c2), to: r(g.to) })) }));
}

/** The whole pipeline. Pass the same cache on every call to rebuild only what changed. */
export function buildModel(project: Project, given?: PartCache): Model {
  // Without a cache from the caller, one for this build alone: from phase 8 many glyphs
  // draw the same part twice (a probe to measure, then the part; a comma's dot and the
  // period's), and it is drawn once.
  const cache = given ?? new Map();
  const font = createResolver(project);
  const limits: string[] = [];
  const resolverOf = (name: string) => (project.letters[name]?.offsets ? createResolver(project, name) : font);

  // 1. Draw every glyph at its own origin: the letters and figures, then (phase 8) the
  //    marks, punctuation, symbols and extra letters, which may use the glyphs before
  //    them as components.
  type Drawn = { name: string; built: Built; components: Component[]; contours: Shape; box: ReturnType<typeof bounds> };
  const drawnBy = new Map<string, Drawn>();
  // A component is drawn when a recipe first asks for it.
  const lookup: DrawnLookup = (n) => drawnBy.get(n) ?? (DRAWN_SET.has(n) ? draw(n) : undefined);
  const draw = (name: string): Drawn => {
    const done = drawnBy.get(name);
    if (done) return done;
    const r = resolverOf(name);
    let built: Built, components: Component[] = [];
    if (OLD.has(name) || name === 'ı') {
      built = groupOf(name) === 'lower' ? build(name, r, project, cache) : buildShaped(name, r, project, cache);
    } else {
      const recipe = SYMBOL_RECIPES[name];
      ({ built, components } = runKit(name, r, project, capSize(r, recipe.size, project.metrics.upm ?? 1000), recipe.draw, cache, lookup));
    }
    // Phase 10: parts the letter moved as a whole. Applied last, so nothing built from a
    // part (an arch from its stem, a dot over it) follows the move.
    const moves = project.letters[name]?.moves;
    if (moves) built = built.map((p) => (moves[p.key] ? { ...p, moved: moves[p.key], shape: movePart(p.shape, moves[p.key].dx, moves[p.key].dy) } : p));
    for (const p of built) for (const l of p.shape.limits) limits.push(`${name} ${p.key}: ${l}`);
    const contours = [
      ...built.flatMap((p) => p.shape.contours),
      ...components.flatMap((c) => translate(drawnBy.get(c.name)!.contours, c.dx, c.dy)),
    ];
    const d = { name, built, components, contours, box: bounds(contours) };
    drawnBy.set(name, d);
    return d;
  };
  // From phase 8 only the lowercase, the capitals and the figures are drawn here: over a
  // hundred more glyphs would not fit in the frame a drag allows. The others are drawn,
  // measured and spaced when first asked for (step 6), with the same rules, so a glyph is
  // the same whenever it is built.
  const drawn = [...LETTERS, ...CAPS, ...FIGURES].map(draw);

  // 2. Measure the white. The target is the space ratio times the n counter.
  const xHeight = font.get('metrics.xHeight');
  const over = font.get('spacing.zoneOvershoot');
  const zone: Zone = { bottom: -over, top: xHeight + over };
  const H = zone.top - zone.bottom;
  const depth = font.get('spacing.depth') * xHeight;
  const n = drawnBy.get('n');
  const nCounter = n ? counterArea(n.contours, xHeight) : font.get('proportion.counterWidth') * xHeight;
  const target = font.get('spacing.spaceRatio') * nCounter;
  // Capitals and figures are measured in their own zones, up to the cap height and the
  // figure height (phase 7). Their target keeps the lowercase's white per unit of
  // height, times the cap spacing ratio.
  const capHeight = font.get('metrics.capHeight'), figureHeight = font.get('metrics.figureHeight');
  const groupZone = (top: number): Zone => ({ bottom: -over, top: top + over });
  const groupTarget = (z: Zone, ratio = font.get('spacing.capRatio')) => (target / H) * (z.top - z.bottom) * ratio;
  const capZone = groupZone(capHeight), figureZone = groupZone(figureHeight);
  const zones: Record<'lower' | 'cap' | 'figure', { zone: Zone; target: number }> = {
    lower: { zone, target },
    cap: { zone: capZone, target: groupTarget(capZone) },
    figure: { zone: figureZone, target: groupTarget(figureZone) },
  };
  // As many rows per unit of height as the lowercase gets, so a taller zone is read as finely.
  const rowsFor = (z: Zone) => rows(z.bottom, z.top, Math.max(8, Math.ceil(ROWS * (z.top - z.bottom) / H)));
  const rowsOf = { lower: rows(zone.bottom, zone.top, ROWS), cap: rowsFor(capZone), figure: rowsFor(figureZone) };
  // Punctuation and symbols (phase 8) are measured in their own height, from the bottom
  // of their ink to its top, with the lowercase's white per unit of height times the
  // symbol spacing ratio: a period sits in a short zone at the baseline, a parenthesis in
  // a tall one.
  const symbolRatio = font.get('spacing.symbolRatio');
  const zoneFor = (d: Drawn): { zone: Zone; target: number; ys: number[] } | null => {
    const g = groupOf(d.name);
    if (g === 'mark' || !d.contours.length || FIXED_ADVANCE[d.name]) return null;
    if (g !== 'symbol') return { ...zones[g], ys: rowsOf[g] };
    // At least a unit past the ink, so an extreme at the top or bottom of the ink (an
    // acute's upper end) stays inside when the font rounds it.
    const z: Zone = { bottom: d.box.yMin - Math.max(over, 1), top: d.box.yMax + Math.max(over, 1) };
    // A quarter as many rows per unit of height as the letters: punctuation is set by eye
    // to a few units in any case, and there are over a hundred of these glyphs to measure
    // inside the frame.
    const ys = rows(z.bottom, z.top, Math.max(8, Math.ceil((ROWS / 4) * (z.top - z.bottom) / H)));
    return { zone: z, target: groupTarget(z, symbolRatio * (SIDE_FACTOR[d.name] ?? 1)), ys };
  };
  const zoneOfName = new Map<string, ReturnType<typeof zoneFor>>();
  const zoneOf = (name: string) => {
    if (!zoneOfName.has(name)) zoneOfName.set(name, zoneFor(draw(name)));
    return zoneOfName.get(name)!;
  };
  const none = (side: Side): SideMeasure => ({ side, ys: [], margins: [], extreme: 0, limit: 0, area: 0 });
  const measured = new Map<string, Record<Side, SideMeasure>>();
  const measure = (name: string): Record<Side, SideMeasure> => {
    const done = measured.get(name);
    if (done) return done;
    const d = draw(name);
    const z = zoneOf(name);
    let out: Record<Side, SideMeasure>;
    if (!z) {
      const b = d.contours.length ? d.box : { xMin: 0, xMax: 0 };
      out = { left: { ...none('left'), extreme: b.xMin }, right: { ...none('right'), extreme: b.xMax } };
    } else {
      const m = scanMargins(d.contours, z.ys);
      const exact = zoneExtremes(d.contours, z.zone);
      out = { left: measureFromMargins(m.left, z.ys, 'left', depth, exact.min), right: measureFromMargins(m.right, z.ys, 'right', depth, exact.max) };
    }
    measured.set(name, out);
    return out;
  };
  for (const d of drawn) measure(d.name);

  // 3. Each side takes its class's value, measured on the first member that exists,
  //    plus the class offset and the letter offset. Sidebearings and advances are
  //    rounded to whole units, as the font stores them.
  const upm = project.metrics.upm ?? 1000;
  const spaceAdvance = Math.max(0, Math.round(font.get('spacing.wordSpace')));
  const symbolFloor = Math.max(0, font.get('weight.stem') * 0.5);
  const space = ({ name, built, components, contours: shape, box }: Drawn): Letter => {
    const own = measure(name);
    const z = zoneOf(name);
    const group = groupOf(name);
    const side = (s: Side) => {
      const cls = sideClassOf(name, s);
      // A class shares one measurement because its sides are the same part. A letter that
      // carries its own shape (letter offsets, letter hand edits, another construction) no
      // longer has that part, so its sides are measured on itself (phase 5). The class
      // offset still applies to it.
      const ownShape = (l: string) => {
        const d = project.letters[l];
        return !!d && (Object.keys(d.offsets ?? {}).length > 0 || Object.keys(d.nodes ?? {}).length > 0 || Object.keys(d.moves ?? {}).length > 0 || !!d.recipe);
      };
      // Every glyph that is drawn can be measured on (phase 8: the first member that is
      // drawn, built now if it was not yet, as when every glyph was drawn first).
      const measuredOn = ownShape(name) ? name : cls.members.find((m) => DRAWN_SET.has(m) && !ownShape(m)) ?? name;
      const classOffset = cls.members.length > 1 ? project.sideClasses?.[cls.id] ?? 0 : 0;
      const letterOffset = project.letters[name]?.spacing?.[s] ?? 0;
      const zm = (DRAWN_SET.has(measuredOn) ? zoneOf(measuredOn) : null) ?? z;
      let auto = zm ? autoSidebearing(measure(measuredOn)[s], zm.target, zm.zone.top - zm.zone.bottom) : 0;
      // A spiky symbol (the dagger, a brace) holds so much white inside its outline that
      // the area rule would push its neighbours into it. Its sides keep at least half a
      // stem, as a typesetter would set them by eye (phase 8).
      if (group === 'symbol') auto = Math.max(auto, symbolFloor);
      return { classId: cls.id, classLabel: cls.label, members: cls.members, measuredOn, auto, classOffset, letterOffset, total: auto + classOffset + letterOffset };
    };
    const L = side('left'), R = side('right');
    const width = shape.length ? box.xMax - box.xMin : 0;
    let lsb: number, advance: number, dx: number;
    if (group === 'mark') {
      // A mark keeps its place: centred on x = 0, with no width of its own.
      lsb = shape.length ? box.xMin : 0;
      advance = 0;
      dx = 0;
    } else if (!shape.length) {
      // The no-break space.
      lsb = 0;
      advance = spaceAdvance;
      dx = 0;
    } else if (FIXED_ADVANCE[name]) {
      advance = Math.round(FIXED_ADVANCE[name](upm, width) + L.letterOffset + R.letterOffset);
      lsb = Math.round((advance - width) / 2 + L.letterOffset);
      dx = lsb - box.xMin;
    } else {
      // Hold: a letter is never narrower than its own ink, so it cannot overlap the
      // next copy of itself. Only reached when the space ratio is far below its range.
      // Measured inside the zone: a j's hook may reach under the letter before it, and an
      // f's under the letter after, as they should.
      const short = -(L.total + R.total);
      if (short > 0) {
        L.total += short / 2;
        R.total += short / 2;
        limits.push(`${name} spacing: sidebearings held so the letter does not overlap itself`);
      }
      // A sidebearing is measured from the outermost ink in the zone; the font measures
      // it from the outermost ink anywhere (the bounding box). Where the letter reaches
      // further outside the zone (a hook, say), the font's sidebearing is that much smaller.
      lsb = Math.round(L.total - (own.left.extreme - box.xMin));
      // Never narrower than its own ink inside the zone: rounding must not undo the hold.
      const inkStart = Math.max(0, lsb + (own.left.extreme - box.xMin));
      dx = lsb - box.xMin;
      // The font rounds every point to a whole unit, which moves the right extreme by up to
      // half a unit; rounding the advance as well could leave the right side a whole unit
      // off. So the advance is set from the right extreme as the font will have it (phase 7).
      // That holds when the right extreme is a point of the outline (a node, or a curve's
      // widest point), which rounding moves. Where it is the place a slanted edge leaves
      // the zone (the r's cut terminal), the rows found it and it is used as measured.
      const zoneHere = z!.zone;
      const atPoint = Math.abs(zoneExtremes(shape, zoneHere).max - own.right.extreme) < 1e-6;
      const rounded = atPoint ? zoneExtremes(roundedShape(shape, dx), zoneHere).max : NaN;
      const fontRight = Number.isFinite(rounded) ? rounded : own.right.extreme + dx;
      const inZone = own.right.extreme - own.left.extreme;
      // Never narrower than its own ink in the zone, whatever the rounding did.
      advance = Math.max(Math.round(fontRight + R.total), short > -1 ? Math.ceil(inkStart + inZone) : -Infinity, Math.ceil(inZone - 1e-9));
    }
    const parts: PartInstance[] = built.map((p) => ({ ...p, shape: movePart(p.shape, dx) }));
    shift.set(name, dx);
    // A component is the other glyph as the font has it (spaced, so moved by its own
    // shift), placed at a whole-unit offset: the font's points are whole units, and an
    // offset with a fraction would be rounded twice where the component is decomposed.
    // The outline is built the same way, so the live font and the UFO agree to the unit.
    const comps = components.map((c) => ({ ...c, dx: Math.round(c.dx + dx - (get(c.name), shift.get(c.name) ?? 0)), dy: Math.round(c.dy) }));
    const { total: _l, ...left } = L;
    const { total: _r, ...right } = R;
    const contours = comps.length
      ? [...parts.flatMap((p) => p.shape.contours), ...comps.flatMap((c) => translate(get(c.name).contours, c.dx, c.dy))]
      : translate(shape, dx, 0);
    return {
      name,
      group,
      unicode: unicodeOf(name),
      ...(comps.length ? { components: comps } : {}),
      parts,
      contours,
      shift: dx,
      lsb: shape.length ? lsb : 0,
      width,
      rsb: advance - (shape.length ? lsb : 0) - width,
      advance,
      partTypes: [...new Set(parts.map((p) => p.type))],
      sides: {
        left: { ...left, measure: moveMeasure(own.left, dx) },
        right: { ...right, measure: moveMeasure(own.right, dx) },
      },
    };
  };

  // 4. Anchors (phase 8): where a mark sits on a letter, and the point of a mark that sits there.
  const built = new Map<string, Letter>();
  /** How far spacing moved each glyph from where it was drawn. */
  const shift = new Map<string, number>();
  const spaced = (d: Drawn): Letter => {
    const l = space(d);
    l.anchors = anchorsOf(l, { X: xHeight, C: capHeight, os: font.get('metrics.overshoot') });
    built.set(d.name, l);
    return l;
  };
  const eager = drawn.map(spaced);

  // 5. Accented letters: the base, and each mark moved so its anchor lands on the base's.
  //    They keep the base's spacing and sides (so its kerning groups).
  const accent = (name: string): Letter => {
    const { base: baseName, marks } = ACCENTED[name];
    const base = get(baseName);
    const components: Component[] = [{ name: baseName, dx: 0, dy: 0 }];
    const parts: PartInstance[] = base.parts.map((p) => ({ ...p, editable: [] }));
    const contours = [...base.contours];
    for (const m of marks) {
      const mk = get(m);
      const at = mk.anchors!._bottom ? 'bottom' : 'top';
      const a = base.anchors![at], ma = mk.anchors![at === 'top' ? '_top' : '_bottom'];
      // Whole units, as every component offset (see step 3).
      const ddx = Math.round(a.x - ma.x), ddy = Math.round(a.y - ma.y);
      components.push({ name: m, dx: ddx, dy: ddy });
      parts.push(...mk.parts.map((p) => ({ ...p, key: `${m}.${p.key}`, shape: movePart(p.shape, ddx, ddy), editable: [] })));
      contours.push(...translate(mk.contours, ddx, ddy));
    }
    const b = bounds(contours);
    const l: Letter = {
      name,
      group: base.group,
      unicode: unicodeOf(name),
      components,
      parts,
      contours,
      shift: base.shift,
      lsb: base.lsb,
      width: b.xMax - b.xMin,
      rsb: base.advance - base.lsb - (b.xMax - b.xMin),
      advance: base.advance,
      partTypes: [...new Set(parts.map((p) => p.type))],
      sides: base.sides,
    };
    built.set(name, l);
    return l;
  };

  // 6. Every other glyph when first asked for: drawn (with what it is made of), measured,
  //    spaced and given anchors as in steps 1 to 4, or assembled as in step 5.
  function get(name: string): Letter {
    const done = built.get(name);
    if (done) return done;
    if (ACCENTED[name]) return accent(name);
    return spaced(draw(name));
  }
  const byName = {} as Record<string, Letter>;
  for (const name of GLYPHS) Object.defineProperty(byName, name, { enumerable: true, configurable: true, get: () => get(name) });
  const lists = new Map<string, Letter[]>();
  const list = (key: string, names: readonly string[]) => () => {
    let l = lists.get(key);
    if (!l) lists.set(key, (l = names.map(get)));
    return l;
  };
  const allGlyphs = list('glyphs', GLYPHS);

  return {
    metrics: {
      upm,
      xHeight,
      ascender: font.get('metrics.ascender'),
      descender: font.get('metrics.descender'),
      overshoot: font.get('metrics.overshoot'),
      capHeight,
      figureHeight,
    },
    letters: eager.filter((l) => l.group === 'lower'),
    caps: eager.filter((l) => l.group === 'cap'),
    figures: eager.filter((l) => l.group === 'figure'),
    get symbols() {
      return list('symbols', SYMBOLS)();
    },
    get accented() {
      return list('accented', ACCENTED_GLYPHS)();
    },
    get glyphs() {
      return allGlyphs();
    },
    byName,
    names: GLYPHS,
    isBuilt: (name: string) => built.has(name),
    space: spaceAdvance,
    spacing: { zone, depth, target, counterArea: nCounter, groups: { cap: zones.cap, figure: zones.figure } },
    get limits() {
      allGlyphs();
      return limits;
    },
    limitsSoFar: limits,
  };
}

/**
 * Anchors of one glyph (phase 8). On a letter: `top`, over the middle of its ink near
 * the x-height (or the cap height), at that height; `bottom`, under its lowest point, on
 * the baseline. On a mark: `_top` or `_bottom`, the middle of its ink at the same heights.
 */
function anchorsOf(l: Letter, m: { X: number; C: number; os: number }): Record<string, Pt> | undefined {
  if (!l.contours.length) return undefined;
  const mk = markOf(l.name);
  const b = bounds(l.contours);
  const cx = (b.xMin + b.xMax) / 2;
  if (mk) return mk.kind === 'cedilla' ? { _bottom: pt(cx, 0) } : { _top: pt(cx, mk.cap ? m.C : m.X) };
  if (l.group !== 'lower' && l.group !== 'cap') return undefined;
  const top = l.group === 'cap' ? m.C : m.X;
  const band = zoneExtremes(l.contours, { bottom: top * 0.55, top: top + m.os + 1 });
  const low = zoneExtremes(l.contours, { bottom: b.yMin - 1, top: b.yMin + top * 0.06 });
  return {
    top: pt(Number.isFinite(band.min) ? (band.min + band.max) / 2 : cx, top),
    bottom: pt(Number.isFinite(low.min) ? (low.min + low.max) / 2 : cx, 0),
  };
}

/**
 * The model as a font source, for the OTF and UFO writers. Pass the project for its
 * kerning (phase 8).
 */
export function toFontSource(model: Model, names: Partial<FontInfo> | { familyName: string; styleName: string } = FONT_INFO_DEFAULTS, project?: Project): FontSource {
  // Phases 1 to 5 passed { familyName, styleName }; phase 6 passes the project's FontInfo.
  const info: FontInfo = 'familyName' in names
    ? { ...FONT_INFO_DEFAULTS, family: names.familyName, style: names.styleName }
    : { ...FONT_INFO_DEFAULTS, ...names };
  const space: GlyphSource = { name: 'space', unicodes: [0x20], advance: Math.round(model.space), contours: [] };
  const glyphs: GlyphSource[] = (model.glyphs ?? model.letters).map((l) => ({
    name: glyphNameOf(l.name),
    unicodes: l.unicode === undefined ? [] : [l.unicode],
    advance: Math.round(l.advance),
    contours: l.contours,
    ...(l.components?.length
      // An accented letter carries its components' parts for the editor, but has no outline of its own.
      ? { components: l.components.map((c) => ({ base: glyphNameOf(c.name), dx: c.dx, dy: c.dy })), ownContours: ACCENTED[l.name] ? [] : l.parts.flatMap((p) => p.shape.contours) }
      : {}),
  }));
  const kern = project ? ufoKerning(project, model) : undefined;
  const pairs = project ? kernPairs(project, model).map(([a, b, v]) => [glyphNameOf(a), glyphNameOf(b), v] as [string, string, number]) : [];
  return {
    familyName: info.family,
    styleName: info.style,
    version: info.version,
    designer: info.designer,
    copyright: info.copyright,
    upm: model.metrics.upm,
    xHeight: Math.round(model.metrics.xHeight),
    capHeight: Math.round(model.metrics.capHeight),
    ascender: Math.round(model.metrics.ascender),
    descender: Math.round(model.metrics.descender),
    glyphs: [notdef, space, ...glyphs],
    ...(kern ? { kerning: { ...kern, pairs } } : {}),
  };
}

