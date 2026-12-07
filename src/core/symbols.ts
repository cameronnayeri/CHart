// Punctuation, symbols, marks and the letters that are not plain recipes (phase 8,
// PLAN.md: "Punctuation from dot, stem and hook parts").
//
// Every glyph here is built with the same kit as the capitals (caps.ts), from the same
// parts as the letters: the period is the i's dot, the exclamation mark a stem over it,
// the question mark the 2's hook, the brackets stems and bars, the parentheses half of a
// tall o, the guillemets a V turned on its side. So weight, contrast, the dot's size and
// every trait reach them.
//
// A recipe names the proportions it is drawn with: the lowercase's (punctuation, marks,
// lowercase letters), the capitals' or the figures' (currency and the number sign).
// Some glyphs use other glyphs as components: æ is a and e, ø is o with a stroke, the
// spacing accents are the combining marks.
//
// Marks are drawn centred on x = 0, at the height they sit above (or below) the letters,
// which is where accents.ts places them on their base.

import { type Box, type CapRecipe, type Kit, FIGURE_RECIPES, CAP_RECIPES } from './caps.ts';
import { MARKS, type MarkKind } from './accents.ts';

export type SizeGroup = 'lower' | 'cap' | 'figure';

export interface SymbolRecipe {
  size: SizeGroup;
  draw: CapRecipe;
}

const R = (size: SizeGroup, draw: CapRecipe): SymbolRecipe => ({ size, draw });

/** Weight of the strokes of maths signs, dashes and guillemets: between a stem and a bar. */
const mid = (k: Kit) => (k.s.S + k.s.T) / 2;

/**
 * The maths signs: half their width, measured on the x-height (a plus about four fifths
 * of it across, as in most text faces), and the height they centre on, half the cap
 * height, so they sit level with figures and capitals.
 */
const mathHalf = (k: Kit) => k.s.X * 0.4;
const mathAxis = (k: Kit) => k.s.C * 0.5;

/**
 * A hook's reach, at least the weight where it leaves the stem plus the weight over its
 * apex. Shorter than that, a hook with an angled terminal (the humanist's) cannot be
 * drawn whole and is eased. The letters' hooks are long enough; the small ones here
 * (the cedilla, the braces' ends) need the floor.
 */
const reachFor = (k: Kit, reach: number, weight = k.s.S) => Math.max(reach, weight + k.s.thin);

// ---------- shared pieces ----------

/** A comma: the dot with its bottom at y, and a tail running down and to the left. */
function comma(k: Kit, key: string, x: number, y: number) {
  const d = k.s.dot;
  k.dot(key, x + d / 2, y);
  k.diag(key + 'Tail', x + d * 0.14, y - d * 0.9, x + d * 0.6, y + d * 0.5, d * 0.32, d * 0.6);
}

/** A comma turned over: dot at the bottom, tail rising to the right. Its box matches the comma's. */
function turnedComma(k: Kit, key: string, x: number, y: number) {
  k.place(() => comma(k, key, x, y), { rotate: true });
}

/**
 * A V of this width and height with its point at the bottom, its middle at (cx, cy),
 * turned so the point faces left ('<') or right ('>'), or not at all.
 */
function chevron(k: Kit, key: string, cx: number, cy: number, across: number, deep: number, w: number, point: 'left' | 'right' | 'down' | 'up') {
  // Drawn as a V: across is the opening's width, deep the length of the strokes up.
  const draw = () => {
    const h = k.half((h) => across / 2 - h, deep, w);
    k.diag(key, across / 2, 0, h, deep, w, w);
    k.diag(key + '2', across / 2, 0, across - h, deep, w, w);
  };
  k.place(draw, (b) => ({
    ...(point === 'left' ? { turn: 'cw' } : point === 'right' ? { turn: 'ccw' } : point === 'up' ? { flip: true } : {}),
    dx: cx - (b.x0 + b.x1) / 2,
    dy: cy - (b.y0 + b.y1) / 2,
  }));
}

/**
 * A wave (the tilde): an arch and a cup joined where both run upright, from x0, its
 * bottom at y0, of this width, height and stroke.
 */
function wave(k: Kit, key: string, x0: number, y0: number, width: number, height: number, weight: number) {
  // Each half is a round turned upright, so its uprights are a round's thin strokes: they
  // take at most about a quarter of the half's width each, or the counter closes, and a
  // round is never under 100 units. The depth keeps a counter inside the stroke.
  const w = Math.min(weight, ((width + weight) / 2) * 0.27);
  width = Math.max(width, 204 - w);
  height = Math.max(height, w * 2.7);
  const kk = k.sized({ S: w, thin: w, os: 0 });
  const half = (width + w) / 2;
  // The cup (right half) and the arch (left half, a cup turned over), meeting at mid-height.
  k.place(() => void kk.cup(key + 'Cup', { x: 0, width: half, depth: height / 2 }), (b) => ({ dx: x0 + half - w - b.x0, dy: y0 - b.y0 }));
  k.place(() => void kk.cup(key, { x: 0, width: half, depth: height / 2 }), (b) => ({ rotate: true, dx: x0 - b.x0, dy: y0 + height - b.y1 }));
}

/**
 * A ring (the degree sign, the ring above å), its outer left at x and bottom at y. A ring
 * is a round, so it is never under 100 units tall, and its thin strokes stay under 28% of
 * its height so the counter stays open; its sides match them.
 */
function ringKit(k: Kit, height: number, w: number) {
  const h = Math.max(height, 102);
  const thin = Math.min(w * 0.9, h * 0.28);
  return { h, kk: k.sized({ side: Math.min(w, thin / 0.9), thin, os: 0 }) };
}

function ring(k: Kit, key: string, x: number, y: number, height: number, counter: number, w: number) {
  const { h, kk } = ringKit(k, height, w);
  return kk.round(key, { x, y, height: h, counter, upright: true });
}

/** Width of a ring before it is placed. */
function ringWidth(k: Kit, height: number, counter: number, w: number) {
  const { h, kk } = ringKit(k, height, w);
  const b = kk.round('probe', { x: 0, height: h, counter, dry: true, upright: true });
  return b.x1 - b.x0;
}

/** Draw another recipe (a figure, a capital) with smaller sizes, moved by dx and dy. */
function small(k: Kit, recipe: CapRecipe, scale: number, height: number, dx: number, dy: number): Box {
  const { S, T, thin, side, D, vertex, W } = k.s;
  const kk = k.sized({
    H: height, S: S * scale, T: T * scale, thin: thin * scale, side: side * scale, D: D * scale, vertex: vertex * scale,
    W: W * scale, hookDepth: k.s.hookDepth * (height / k.s.H), os: k.s.os * scale,
  });
  return k.place(() => recipe(kk), (b) => ({ dx: dx - b.x0, dy }));
}

/** The question mark, built like the 2: the hook on a stem, then a stroke down to the point over the dot. */
function question(k: Kit) {
  const { S, W, H, dot: d } = k.s;
  k.place(() => {
    // The hook as deep as a bowl, so the top reads round, and the stroke down to the
    // point over the dot leaning in under its middle.
    const hk = k.hook('hook', { x: 0, line: H, at: 'top', reach: reachFor(k, W * 0.72), depth: H * 0.42 });
    const meet = H * 0.46;
    k.stem('stem', 0, meet, hk.join, S);
    const low = d * 1.55;
    const lean = W * 0.3;
    const xb = S / 2 + lean;
    const dx = lean, dy = meet - low;
    k.diag('stroke', xb, low, S / 2, meet, S * 0.82, S * Math.max(dy / Math.hypot(dx, dy), 0.17));
    k.dot('dot', xb, 0);
  }, { mirror: true });
}

/** The exclamation mark's stroke and dot: a stroke that thins toward the dot. */
function exclam(k: Kit) {
  const { S, H, dot: d } = k.s;
  const cx = Math.max(S, d) / 2;
  k.diag('stroke', cx, d * 1.55, cx, H, S * 0.72, S);
  k.dot('dot', cx, 0);
}

/** The percent sign's two small zeros and stroke. A third zero makes the per mille. */
function percent(k: Kit, mille: boolean) {
  const { H, W, side, thin, D } = k.s;
  const zh = H * 0.4, zc = W * 0.36;
  const kz = k.sized({ side: side * 0.72, thin: thin * 0.8 });
  const zw = (() => { const b = kz.round('probe', { x: 0, height: zh, counter: zc, dry: true }); return b.x1 - b.x0; })();
  const gap = zw * 0.45;
  const total = 2 * zw + gap;
  kz.round('upper', { x: 0, y: H - zh, height: zh, counter: zc });
  kz.round('lower', { x: total - zw, y: 0, height: zh, counter: zc });
  if (mille) kz.round('lower2', { x: total + zw * 0.12, y: 0, height: zh, counter: zc });
  const w = D * 0.85;
  const h = k.half((h) => total - zw * 0.7 - 2 * h, H, w);
  k.diag('stroke', zw * 0.35 + h, 0, total - zw * 0.35 - h, H, w, w);
}

// ---------- marks ----------

/** Height of a lowercase mark, and of a capital one. */
const markHeight = (k: Kit, cap: boolean) => {
  const room = Math.max(k.s.asc - k.s.X - k.s.dotGap, k.s.dot * 1.2);
  const h = Math.max(room * 0.72, k.s.dot * 1.1);
  return cap ? h * 0.72 : h;
};

/** Where a mark above sits: its bottom. */
const markBottom = (k: Kit, cap: boolean) => (cap ? k.s.C + k.s.dotGap * 0.62 : k.s.X + k.s.dotGap);

/** Draw a mark centred on x = 0. */
function mark(k: Kit, kind: MarkKind, cap: boolean) {
  const h = markHeight(k, cap), y = markBottom(k, cap);
  const w = k.s.S * (cap ? 0.8 : 0.85);
  const d = k.s.dot * (cap ? 0.84 : 0.92);
  switch (kind) {
    case 'acute':
    case 'grave': {
      const a = h * 0.36;
      const x = kind === 'acute' ? a : -a;
      k.diag('stroke', -x, y, x, y + h, w * 0.72, w);
      return;
    }
    case 'circumflex':
    case 'caron': {
      chevron(k, 'stroke', 0, y + h * 0.42, h * 1.5, h * 0.84, w * 0.86, kind === 'circumflex' ? 'up' : 'down');
      return;
    }
    case 'dieresis': {
      const off = d * 0.5 + d * 0.62;
      k.dot('dot', -off, y, d);
      k.dot('dot2', off, y, d);
      return;
    }
    case 'ring': {
      // As wide as the other marks: a ring as small as a capital mark would be all stroke.
      const rh = Math.max(markHeight(k, false) * 1.12, k.s.X * 0.26) * (cap ? 0.9 : 1), rc = rh * 0.36, rw = ringWidth(k, rh, rc, w * 0.8);
      ring(k, 'ring', -rw / 2, y, rh, rc, w * 0.8);
      return;
    }
    case 'tilde': {
      // The capital tilde is as wide as the lowercase one, and flatter.
      const tw = markHeight(k, false) * 1.9, th = h * 0.5;
      wave(k, 'wave', -tw / 2, y + h * 0.18, tw, th, w * 0.8);
      return;
    }
    case 'cedilla': {
      // A short stroke down from the letter and a tail curling back to the left.
      // The hook's curve is thinner than its depth, and reaches past it, as a hook needs.
      const X = k.s.X, wc = k.s.thin * 1.05, depth = X * 0.14, thin = Math.min(k.s.thin, depth * 0.5);
      const kc = k.sized({ thin });
      k.place(() => {
        const hk = kc.hook('hook', { x: 0, line: -X * 0.3, at: 'bottom', reach: reachFor(kc, X * 0.14, wc), depth, weight: wc });
        k.stem('stem', 0, hk.join, X * 0.05, wc);
      }, (b) => ({ mirror: true, dx: -(b.x0 + b.x1) / 2 }));
      return;
    }
  }
}

// ---------- the recipes ----------

export const SYMBOL_RECIPES: Record<string, SymbolRecipe> = {
  // Basic Latin punctuation.
  '.': R('lower', (k) => void k.dot('dot', k.s.dot / 2, 0)),
  ',': R('lower', (k) => comma(k, 'dot', 0, 0)),
  ':': R('lower', (k) => {
    k.dot('dot', k.s.dot / 2, 0);
    k.dot('dot2', k.s.dot / 2, k.s.X - k.s.dot);
  }),
  ';': R('lower', (k) => {
    comma(k, 'dot', 0, 0);
    k.dot('dot2', k.s.dot / 2, k.s.X - k.s.dot);
  }),
  '!': R('cap', (k) => exclam(k)),
  '?': R('cap', (k) => question(k)),
  "'": R('cap', (k) => void k.stem('stem', 0, k.s.C - k.s.C * 0.3, k.s.C, k.s.S * 0.9)),
  '"': R('cap', (k) => {
    const w = k.s.S * 0.9;
    k.stem('stem', 0, k.s.C * 0.7, k.s.C, w);
    k.stem('stem2', w * 2, k.s.C * 0.7, k.s.C, w);
  }),
  '-': R('lower', (k) => void k.bar('bar', 0, k.s.W * 0.62, k.s.X * 0.48, mid(k))),
  '_': R('lower', (k) => void k.bar('bar', 0, k.s.W * 1.55, k.s.desc * 0.42, k.s.T)),
  '/': R('cap', (k) => {
    const { C, D, desc, W } = k.s;
    const run = W * 0.58, yb = desc * 0.3, yt = C + k.s.os;
    const h = k.half((h) => run - 2 * h, yt - yb, D);
    k.diag('stroke', h, yb, run - h, yt, D, D);
  }),
  '\\': R('cap', (k) => {
    SYMBOL_RECIPES['/'].draw(k);
    return 'mirror';
  }),
  '|': R('cap', (k) => void k.stem('stem', 0, k.s.desc * 0.92, k.s.asc, k.s.S * 0.85)),
  '(': R('cap', (k) => {
    const { asc, desc, W } = k.s;
    const y = desc * 0.82, height = asc * 0.98 - y;
    k.round('round', { x: 0, y, height, counter: W * 0.42, cut: [88, 88], square: [true, true], overshoot: 0 });
  }),
  ')': R('cap', (k) => {
    SYMBOL_RECIPES['('].draw(k);
    return 'mirror';
  }),
  '[': R('cap', (k) => {
    const { S, T, W, asc, desc } = k.s;
    const yb = desc * 0.82, yt = asc * 0.98;
    k.stem('stem', 0, yb, yt, S * 0.92);
    k.bar('top', S * 0.46, S * 0.92 + W * 0.26, yt - T / 2, T);
    k.bar('bottom', S * 0.46, S * 0.92 + W * 0.26, yb + T / 2, T);
  }),
  ']': R('cap', (k) => {
    SYMBOL_RECIPES['['].draw(k);
    return 'mirror';
  }),
  '{': R('cap', (k) => {
    const { S, W, asc, desc } = k.s;
    const w = S * 0.85, yb = desc * 0.82, yt = asc * 0.98, ym = (yb + yt) / 2;
    const x = W * 0.2, delta = (yt - yb) * 0.07, depth = (yt - yb) * 0.11;
    // The ends' curve is as light as a bar, and reaches past it so the terminal clears the stem.
    const kb = k.sized({ thin: Math.min(k.s.thin, w * 0.8, depth * 0.55) });
    const reach = reachFor(kb, W * 0.17, w);
    const top = kb.hook('hook', { x, line: yt, at: 'top', reach, depth, weight: w });
    const bottom = kb.hook('hook2', { x, line: yb, at: 'bottom', reach, depth, weight: w });
    // The stems run into the point: each half of it starts inside its stem, full weight,
    // and tapers to the tip, so the middle reads as one stroke turning, not an arrow.
    k.stem('stem', x, ym + delta * 0.35, top.join, w);
    k.stem('stem2', x, bottom.join, ym - delta * 0.35, w);
    // A diagonal's weight is across the stroke; its cut ends are level, so the end inside
    // the stem is as wide as the stem when the weight is the stem's times the slope's sine.
    const xp = x - W * 0.15, xc = x + w / 2, rise = delta * 1.3;
    const wd = w * (rise / Math.hypot(xc - xp, rise));
    k.diag('point', xp, ym, xc, ym + rise, wd * 0.55, wd);
    k.diag('point2', xc, ym - rise, xp, ym, wd, wd * 0.55);
  }),
  '}': R('cap', (k) => {
    SYMBOL_RECIPES['{'].draw(k);
    return 'mirror';
  }),
  '^': R('cap', (k) => chevron(k, 'stroke', k.s.W * 0.4, k.s.C * 0.73, k.s.W * 0.8, k.s.C * 0.52, mid(k), 'up')),
  '~': R('lower', (k) => wave(k, 'wave', 0, mathAxis(k) - k.s.X * 0.13, mathHalf(k) * 2, k.s.X * 0.26, mid(k) * 0.9)),
  '*': R('cap', (k) => {
    const { C } = k.s;
    const r = C * 0.2, cy = C - r, w = mid(k) * 0.9;
    const s60 = Math.sin(Math.PI / 3) * r, c60 = Math.cos(Math.PI / 3) * r;
    k.stem('stem', r - w / 2, cy - r, C, w);
    k.diag('arm', r - s60, cy - c60, r + s60, cy + c60, w, w);
    k.diag('arm2', r + s60, cy - c60, r - s60, cy + c60, w, w);
  }),
  '+': R('lower', (k) => {
    const a = mathHalf(k), w = mid(k), cy = mathAxis(k);
    k.stem('stem', a - w / 2, cy - a, cy + a, w);
    k.bar('bar', 0, 2 * a, cy, w);
  }),
  '=': R('lower', (k) => {
    const a = mathHalf(k), w = mid(k), cy = mathAxis(k), off = Math.max(w * 1.25, k.s.X * 0.13);
    k.bar('bar', 0, 2 * a, cy + off, w);
    k.bar('bar2', 0, 2 * a, cy - off, w);
  }),
  '<': R('lower', (k) => chevron(k, 'stroke', mathHalf(k), mathAxis(k), k.s.X * 0.86, mathHalf(k) * 2, mid(k), 'left')),
  '>': R('lower', (k) => chevron(k, 'stroke', mathHalf(k), mathAxis(k), k.s.X * 0.86, mathHalf(k) * 2, mid(k), 'right')),
  '#': R('figure', (k) => {
    const { H, W } = k.s;
    const w = mid(k), gap = W * 0.36, slant = H * 0.1, total = gap + 2 * w + slant + W * 0.36;
    const h = k.half(slant, H * 0.94, w);
    for (const [i, x] of [W * 0.18, W * 0.18 + gap].entries()) k.diag(i ? 'stroke2' : 'stroke', x + h, 0, x + slant + h, H * 0.94, w, w);
    k.bar('bar', 0, total, H * 0.33, w);
    k.bar('bar2', 0, total, H * 0.63, w);
  }),
  $: R('figure', (k) => {
    const { H, W, T } = k.s;
    const b = k.spine('spine', { x: 0, height: H, counter: W * 0.62 });
    const w = T * 0.95;
    k.stem('stem', (b.x0 + b.x1) / 2 - w / 2, -H * 0.1, H * 1.1, w);
  }),
  '%': R('figure', (k) => percent(k, false)),
  '&': R('cap', (k) => {
    const { C, W, D, roundRatio } = k.s;
    const lower = k.round('round', { x: 0, height: C * 0.62, counter: W * roundRatio * 0.78, cut: [58, 6] });
    const uh = C * 0.44, uc = W * 0.34;
    const ux = lower.x0 + (lower.x1 - lower.x0) * 0.12;
    k.round('loop', { x: ux, y: C - uh, height: uh, counter: uc });
    const xt = ux + (lower.x1 - lower.x0) * 0.08, yt = C * 0.62;
    const xb = lower.x1 + W * 0.04;
    const h = k.half((h) => xb - xt - 2 * h, yt, D);
    k.diag('leg', xb - h, 0, xt + h, yt, D, D);
  }),
  '@': R('cap', (k) => {
    const { C, W, T, S, desc, X } = k.s;
    const y0 = desc * 0.45, height = C - y0;
    const rw = ringWidth(k, height, W * 1.2, T * 1.05);
    k.sized({ side: T * 1.05, thin: T }).round('ring', { x: 0, y: y0, height, counter: W * 1.2, cut: [4, 34], square: [true, false] });
    const ih = X * 0.72, ic = W * 0.32;
    const kk = k.sized({ side: S * 0.82, thin: k.s.thin * 0.9 });
    const iw = (() => { const b = kk.round('probe', { x: 0, height: ih, counter: ic, dry: true }); return b.x1 - b.x0; })();
    const ix = rw / 2 - iw / 2 - S * 0.25, iy = y0 + height / 2 - ih / 2;
    kk.round('bowl', { x: ix, y: iy, height: ih, counter: ic });
    k.stem('stem', ix + iw - S * 0.82, iy, iy + ih, S * 0.82);
  }),
  '`': R('lower', (k) => void k.comp('\u0300')),

  // Latin-1.
  ' ': R('lower', () => {}),
  '¡': R('cap', (k) => {
    const { S, C, X, dot: d } = k.s;
    const cx = Math.max(S, d) / 2;
    k.dot('dot', cx, X - d);
    k.diag('stroke', cx, X - C, cx, X - d * 1.55, S, S * 0.72);
  }),
  '¢': R('figure', (k) => {
    const { H, W, T, roundRatio, aperture } = k.s;
    const o = k.round('round', { x: 0, height: H * 0.72, counter: W * roundRatio * 0.76, cut: [aperture, aperture] });
    const w = T * 0.95;
    k.stem('stem', (o.x0 + o.x1) / 2 - w / 2, -H * 0.08, H * 0.82, w);
  }),
  '£': R('figure', (k) => {
    const { H, W, S, T } = k.s;
    const x = W * 0.22;
    const hk = k.hook('hook', { x, line: H, at: 'top', reach: reachFor(k, W * 0.55), depth: H * 0.3 });
    k.stem('stem', x, T * 0.5, hk.join, S);
    k.bar('base', 0, x + S + W * 0.66, T / 2, T);
    k.bar('bar', x - W * 0.16, x + S + W * 0.34, H * 0.45, T);
  }),
  '¤': R('figure', (k) => {
    const { H, W, T } = k.s;
    const rh = H * 0.5, rc = W * 0.36, w = T * 1.05;
    const rw = ringWidth(k, rh, rc, w);
    const x0 = W * 0.14, y0 = k.s.axis - rh / 2 + H * 0.05;
    ring(k, 'ring', x0, y0, rh, rc, w);
    const ext = W * 0.14, inset = w * 0.6;
    const L = x0, Rr = x0 + rw, B = y0, Tt = y0 + rh;
    k.diag('arm', Rr - inset, Tt - inset, Rr + ext, Tt + ext, w, w);
    k.diag('arm2', L + inset, Tt - inset, L - ext, Tt + ext, w, w);
    k.diag('arm3', L - ext, B - ext, L + inset, B + inset, w, w);
    k.diag('arm4', Rr + ext, B - ext, Rr - inset, B + inset, w, w);
  }),
  '¥': R('figure', (k) => {
    const { S, W, H, D, T } = k.s;
    const width = S + W * 1.0, yj = H * 0.45, m = width / 2;
    const h = k.half((h) => m - h, H - yj, D);
    k.diag('left', m, yj, h, H, D, D);
    k.diag('right', m, yj, width - h, H, D, D);
    k.stem('stem', m - S / 2, 0, yj + S * 0.3, S);
    k.bar('bar', W * 0.12, width - W * 0.12, H * 0.36, T);
    k.bar('bar2', W * 0.12, width - W * 0.12, H * 0.2, T);
  }),
  '¦': R('cap', (k) => {
    const { asc, desc, axis, S } = k.s;
    const gap = S * 1.1, w = S * 0.85;
    k.stem('stem', 0, desc * 0.92, axis - gap / 2, w);
    k.stem('stem2', 0, axis + gap / 2, asc, w);
  }),
  '§': R('figure', (k) => {
    const { H, W } = k.s;
    const hs = H * 0.64;
    // Two s spines, each shorter than a figure: their thin strokes stay under a fifth of
    // their height, as the spine needs.
    const ks = k.sized({ thin: Math.min(k.s.thin, hs * 0.18), S: Math.min(k.s.S, hs * 0.27), side: Math.min(k.s.side, hs * 0.27) });
    k.place(() => void ks.spine('spine', { x: 0, height: hs, counter: W * 0.56 }), { dy: H - hs });
    k.place(() => void ks.spine('spine2', { x: 0, height: hs, counter: W * 0.56 }), { dy: -H * 0.14 });
  }),
  '¨': R('lower', (k) => void k.comp('\u0308')),
  '©': R('cap', (k) => circled(k, (kk, cx, cy, size) => {
    const { W, roundRatio, aperture } = kk.s;
    const probe = kk.round('probe', { x: 0, height: size, counter: W * roundRatio * 0.52, cut: [aperture, aperture], dry: true });
    kk.round('letter', { x: cx - (probe.x1 - probe.x0) / 2, y: cy - size / 2, height: size, counter: W * roundRatio * 0.52, cut: [aperture, aperture] });
  })),
  ª: R('cap', (k) => ordinal(k, false)),
  '«': R('lower', (k) => guillemets(k, 'left', true)),
  '¬': R('lower', (k) => {
    const a = mathHalf(k) * 2, w = mid(k), cy = mathAxis(k) + w;
    k.bar('bar', 0, a, cy, w);
    k.stem('stem', a - w, cy - k.s.X * 0.3, cy + w / 2, w);
  }),
  '­': R('lower', (k) => void k.comp('-')),
  '®': R('cap', (k) => circled(k, (kk, cx, cy, size) => {
    const { S, W, D } = kk.s;
    const x = cx - size * 0.3, y = cy - size / 2, bar = size * 0.44;
    kk.stem('stem', x, y, y + size, S);
    kk.bowl('bowl', { x, y: y + bar, height: size - bar, counter: W * 0.42 });
    const right = x + S + W * 0.56;
    const hb = kk.half((h) => right - h - x - S - W * 0.14, bar, D);
    kk.diag('leg', right - hb, y, x + S + W * 0.14, y + bar, D, D);
  })),
  '¯': R('lower', (k) => void k.bar('bar', 0, k.s.W * 0.62, markBottom(k, false) + markHeight(k, false) * 0.4, k.s.T)),
  '°': R('cap', (k) => {
    const { C, W, T } = k.s;
    const rh = C * 0.36;
    ring(k, 'ring', 0, C - rh, rh, W * 0.2, T * 1.05);
  }),
  '±': R('lower', (k) => {
    const a = mathHalf(k) * 0.9, w = mid(k), cy = mathAxis(k) + a * 0.42;
    k.stem('stem', a - w / 2, cy - a, cy + a, w);
    k.bar('bar', 0, 2 * a, cy, w);
    k.bar('bar2', 0, 2 * a, cy - a - w * 1.4, w);
  }),
  '²': R('figure', (k) => void superior(k, '2')),
  '³': R('figure', (k) => void superior(k, '3')),
  '´': R('lower', (k) => void k.comp('\u0301')),
  µ: R('lower', (k) => {
    const u = k.comp('u');
    const w = k.s.S;
    k.stem('stem', u.x0, k.s.desc, k.s.X * 0.42, w);
  }),
  '¶': R('cap', (k) => {
    const { C, S, T, desc } = k.s;
    const size = C * 0.5, w = S * 0.85;
    k.dot('bowl', size / 2, C - size, size);
    const x1 = size * 0.5, x2 = x1 + w + S * 0.9;
    k.stem('stem', x1, desc * 0.6, C, w);
    k.stem('stem2', x2, desc * 0.6, C, w);
    k.bar('bar', size / 2, x2 + w, C - T / 2, T);
  }),
  '·': R('lower', (k) => void k.dot('dot', k.s.dot / 2, k.s.X * 0.5 - k.s.dot / 2)),
  '¸': R('lower', (k) => void k.comp('\u0327')),
  '¹': R('figure', (k) => void superior(k, '1')),
  º: R('cap', (k) => ordinal(k, true)),
  '»': R('lower', (k) => guillemets(k, 'right', true)),
  '¼': R('figure', (k) => fraction(k, '1', '4')),
  '½': R('figure', (k) => fraction(k, '1', '2')),
  '¾': R('figure', (k) => fraction(k, '3', '4')),
  '¿': R('cap', (k) => void k.place(() => question(k), { rotate: true, dy: k.s.X - k.s.C })),
  '×': R('lower', (k) => {
    const a = mathHalf(k) * 0.72, w = mid(k), cy = mathAxis(k);
    k.diag('stroke', 0, cy - a, 2 * a, cy + a, w, w);
    k.diag('stroke2', 2 * a, cy - a, 0, cy + a, w, w);
  }),
  '÷': R('lower', (k) => {
    const a = mathHalf(k), w = mid(k), cy = mathAxis(k), d = k.s.dot * 0.86;
    k.bar('bar', 0, 2 * a, cy, w);
    k.dot('dot', a, cy + w / 2 + d * 0.55, d);
    k.dot('dot2', a, cy - w / 2 - d * 1.55, d);
  }),

  // What 1252 adds.
  ƒ: R('lower', (k) => {
    const { S, W, asc, desc, X, T } = k.s;
    const xs = W * 0.3, depth = (asc - X) * 0.55;
    const top = k.hook('hook', { x: xs, line: asc, at: 'top', reach: reachFor(k, W * 0.4), depth });
    let join = desc;
    k.place(() => {
      const hk = k.hook('hook2', { x: 0, line: desc, at: 'bottom', reach: reachFor(k, W * 0.4), depth });
      join = hk.join;
    }, (b) => ({ mirror: true, dx: xs - (2 * (b.x0 + b.x1) / 2 - S) }));
    k.stem('stem', xs, join, top.join, S);
    k.bar('bar', xs - W * 0.24, xs + S + W * 0.3, X - T / 2, T);
  }),
  'ˆ': R('lower', (k) => void k.comp('\u0302')),
  '˜': R('lower', (k) => void k.comp('\u0303')),
  // The dashes leave a little white at each end of their fixed widths, more for a
  // heavier stem; never less than none, whatever the stem.
  '–': R('lower', (k) => void k.bar('bar', 0, k.s.upm * 0.5 - Math.min(Math.max(k.s.S, 0) * 1.3, k.s.upm * 0.2), k.s.X * 0.48, mid(k))),
  '—': R('lower', (k) => void k.bar('bar', 0, k.s.upm - Math.min(Math.max(k.s.S, 0) * 0.9, k.s.upm * 0.2), k.s.X * 0.48, mid(k))),
  '‘': R('cap', (k) => turnedComma(k, 'dot', 0, k.s.C - k.s.dot)),
  '’': R('cap', (k) => comma(k, 'dot', 0, k.s.C - k.s.dot)),
  '‚': R('lower', (k) => comma(k, 'dot', 0, 0)),
  '“': R('cap', (k) => {
    turnedComma(k, 'dot', 0, k.s.C - k.s.dot);
    turnedComma(k, 'dot2', k.s.dot * 1.75, k.s.C - k.s.dot);
  }),
  '”': R('cap', (k) => {
    comma(k, 'dot', 0, k.s.C - k.s.dot);
    comma(k, 'dot2', k.s.dot * 1.75, k.s.C - k.s.dot);
  }),
  '„': R('lower', (k) => {
    comma(k, 'dot', 0, 0);
    comma(k, 'dot2', k.s.dot * 1.75, 0);
  }),
  '†': R('cap', (k) => {
    const { C, S, W, T, desc } = k.s;
    const a = W * 0.33;
    k.stem('stem', a - S * 0.45, desc * 0.55, C, S * 0.9);
    k.bar('bar', 0, 2 * a, C * 0.68, T);
  }),
  '‡': R('cap', (k) => {
    const { C, S, W, T, desc } = k.s;
    const a = W * 0.33;
    k.stem('stem', a - S * 0.45, desc * 0.55, C, S * 0.9);
    k.bar('bar', 0, 2 * a, C * 0.7, T);
    k.bar('bar2', 0, 2 * a, C * 0.14, T);
  }),
  '•': R('lower', (k) => void k.dot('dot', k.s.dot * 0.85, k.s.X * 0.5 - k.s.dot * 0.85, k.s.dot * 1.7)),
  '…': R('lower', (k) => {
    const d = k.s.dot, step = d * 2.2;
    for (const i of [0, 1, 2]) k.dot(i ? `dot${i + 1}` : 'dot', d / 2 + i * step, 0);
  }),
  '‰': R('figure', (k) => percent(k, true)),
  '‹': R('lower', (k) => guillemets(k, 'left', false)),
  '›': R('lower', (k) => guillemets(k, 'right', false)),
  '€': R('figure', (k) => {
    const { H, W, T, roundRatio, aperture } = k.s;
    const o = k.round('round', { x: W * 0.16, height: H, counter: W * roundRatio * 0.92, cut: [aperture, aperture] });
    const x1 = o.x0 + (o.x1 - o.x0) * 0.62;
    k.bar('bar', 0, x1, H * 0.58, T);
    k.bar('bar2', 0, x1 - W * 0.04, H * 0.42, T);
  }),
  '™': R('cap', (k) => {
    const { C, W } = k.s;
    const h = C * 0.4, y = C - h;
    const t = small(k, CAP_RECIPES.T, 0.62, h, 0, y);
    small(k, CAP_RECIPES.M, 0.62, h, t.x1 + W * 0.08, y);
  }),

  // Letters that are not plain recipes.
  æ: R('lower', (k) => {
    const a = k.comp('a');
    k.comp('e', a.x1 - k.s.S * 1.02, 0);
  }),
  œ: R('lower', (k) => {
    const o = k.comp('o');
    k.comp('e', o.x1 - k.s.side * 0.98, 0);
  }),
  ø: R('lower', (k) => slashed(k, 'o', k.s.X)),
  ß: R('lower', (k) => {
    // Built like a B on a tall stem whose top turns over in a hook: a small bowl above and
    // a larger one below, at the x-height's three quarters. The hook's own end is hidden
    // inside the upper bowl's curve.
    const { S, W, asc, X, thin } = k.s;
    const hk = k.hook('hook', { x: 0, line: asc, at: 'top', reach: reachFor(k, W * 0.5), depth: (asc - X) * 0.8 });
    k.stem('stem', 0, 0, hk.join, S);
    const mid = X * 0.74;
    // The upper bowl's top stroke starts past the stem, where the hook is already at its
    // full height, so its square end stays inside the hook.
    k.bowl('bowl', { x: S * 0.6, y: mid - thin / 2, height: asc - mid + thin / 2, counter: W * 0.4 });
    k.bowl('bowl2', { x: 0, y: 0, height: mid + thin / 2, counter: W * 0.62 });
  }),
  ð: R('lower', (k) => {
    const o = k.comp('o');
    const { asc, X, thin, T, W } = k.s;
    const xb = o.x1 - k.s.side * 0.55, yb = X * 0.5, xt = (o.x0 + o.x1) / 2 - W * 0.05, yt = asc * 0.97;
    const w = thin * 1.15;
    k.diag('stroke', xb, yb, xt, yt, w, w * 0.9);
    const yBar = X + (asc - X) * 0.42, f = (yBar - yb) / (yt - yb), xm = xb + (xt - xb) * f;
    k.bar('bar', xm - W * 0.2, xm + W * 0.2, yBar, T * 0.9);
  }),
  þ: R('lower', (k) => {
    const p = k.comp('p');
    const st = p.parts.stem;
    k.stem('stem', st.x0, k.s.X - 1, k.s.asc, st.x1 - st.x0);
  }),
  Æ: R('cap', (k) => {
    const { S, W, H, T, D, bar } = k.s;
    const xs = W * 0.62;
    const xt = xs + S / 2, dy = H;
    const h = k.half((h) => xt - h, dy, D);
    const ht = k.half((h) => xt - h, dy, S);
    k.diag('diagonal', h, 0, xt, H, D, S * Math.min(1, (S / 2) / Math.max(ht, 1)));
    k.stem('stem', xs, 0, H);
    k.bar('top', xs + S / 2, xs + S + W * 0.62, H - T / 2);
    const yb = H * bar, xd = h + (xt - h) * (yb / H);
    k.bar('middle', xd, xs + S + W * 0.54, yb);
    k.bar('bottom', xs + S / 2, xs + S + W * 0.66, T / 2);
  }),
  Œ: R('cap', (k) => {
    const o = k.comp('O');
    k.comp('E', o.x1 - k.s.S, 0);
  }),
  Ø: R('cap', (k) => slashed(k, 'O', k.s.C)),
  Ð: R('cap', (k) => {
    k.comp('D');
    k.bar('bar', -k.s.W * 0.14, k.s.S + k.s.W * 0.32, k.s.C * 0.5, k.s.T);
  }),
  Þ: R('cap', (k) => {
    const { H, W } = k.s;
    k.stem('stem', 0);
    k.bowl('bowl', { x: 0, y: H * 0.18, height: H * 0.62, counter: W * 0.78 });
  }),
};

/** The marks: each combining mark, and its capital form. */
for (const [kind, m] of Object.entries(MARKS) as [MarkKind, (typeof MARKS)[MarkKind]][]) {
  SYMBOL_RECIPES[m.char] = R('lower', (k) => mark(k, kind, false));
  if (kind !== 'cedilla') SYMBOL_RECIPES[m.caseName] = R('lower', (k) => mark(k, kind, true));
}

/** Guillemets: one chevron or two, on the x-height's middle. */
function guillemets(k: Kit, point: 'left' | 'right', double: boolean) {
  const { X } = k.s;
  const w = mid(k) * 0.92, across = X * 0.72, deep = X * 0.38;
  chevron(k, 'stroke', deep / 2, X * 0.47, across, deep, w, point);
  if (double) chevron(k, 'chevron2', deep / 2 + deep * 0.85, X * 0.47, across, deep, w, point);
}

/** A ring with a small letter inside: the copyright and registered signs. */
function circled(k: Kit, inside: (kk: Kit, cx: number, cy: number, size: number) => void) {
  const { C, W, T, S } = k.s;
  const height = C * 1.02, counter = W * 1.06, w = T * 1.05;
  const rw = ringWidth(k, height, counter, w);
  ring(k, 'ring', 0, (C - height) / 2, height, counter, w);
  const size = C * 0.48, scale = 0.62;
  // The small letter's thin strokes stay under 15% of its height, so the R's bowl, half
  // its height, keeps a counter.
  const kk = k.sized({ H: size, S: S * scale, T: T * scale, thin: Math.min(k.s.thin * scale, size * 0.15), side: k.s.side * scale, D: k.s.D * scale, W: W * 0.62, os: k.s.os * scale });
  inside(kk, rw / 2, C / 2, size);
}

/** The ordinal indicators: a small a or o over a bar, at the top. */
function ordinal(k: Kit, o: boolean) {
  const { C, W, T, S } = k.s;
  const h = C * 0.36, scale = 0.68, top = C;
  const kk = k.sized({ side: k.s.side * scale, thin: k.s.thin * scale, S: S * scale });
  const counter = W * (o ? 0.34 : 0.3);
  const b = kk.round('round', { x: 0, y: top - h, height: h, counter });
  if (!o) kk.stem('stem', b.x1 - S * scale * 0.6, top - h, top - h * 0.18, S * scale);
  const right = o ? b.x1 : b.x1 + S * scale * 0.4;
  k.bar('bar', 0, right, top - h - h * 0.38, T * 0.9);
}

/** A superior figure: the figure drawn small, its top on the cap height. */
function superior(k: Kit, c: string): Box {
  const h = k.s.H * 0.56;
  return small(k, FIGURE_RECIPES[c], 0.66, h, 0, k.s.C - h);
}

/** A fraction: a superior figure, the fraction slash, an inferior figure on the baseline. */
function fraction(k: Kit, num: string, den: string) {
  const { H, D } = k.s;
  const h = H * 0.5;
  const n = small(k, FIGURE_RECIPES[num], 0.62, h, 0, k.s.C - h);
  const w = D * 0.7, rise = k.s.C;
  const xb = n.x1 - h * 0.12, xt = n.x1 + h * 0.62;
  k.diag('slash', xb, 0, xt, rise, w, w);
  const gap = h * 0.12;
  small(k, FIGURE_RECIPES[den], 0.62, h, xb + (xt - xb) * (h / rise) + w + gap, 0);
}

/** A letter with a stroke through it, corner to corner: Ø and ø. */
function slashed(k: Kit, base: string, height: number) {
  const o = k.comp(base);
  const w = k.s.thin * 1.05, ext = height * 0.06;
  const xb = o.x0 - ext * 0.3, xt = o.x1 + ext * 0.3, yb = o.y0 - ext, yt = o.y1 + ext;
  const h = k.half((h) => xt - xb - 2 * h, yt - yb, w);
  k.diag('slash', xb + h, yb, xt - h, yt, w, w);
}
