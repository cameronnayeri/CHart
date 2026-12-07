// Capitals and figures (PLAN.md, phase 7): recipes for A to Z and 0 to 9.
//
// They are built from the same parts as the lowercase (stem, crossbar, round, hook,
// diagonal, spine), so traits, part adjustments and hand edits on a part
// reach them too. What differs is size: each takes its height from the cap height or
// the figure height, its stems from the lowercase stem times the cap weight ratio, and
// its width from the H counter (capitals) or the 0 counter (figures).
//
// The lowercase recipes are data (recipes.ts). Capitals and figures place their parts
// at positions worked out from each other (where an N's diagonal meets its stems, where
// an R's leg leaves its bowl), so each recipe here is a short function over a kit of
// placing calls (`Kit`), which assemble.ts provides. The numbers in them are the
// proportions of each letter relative to the H or the 0; they are starting points,
// and letter offsets change any of them per letter (e.g. `proportion.capWidth` on the E).

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Sizes for one capital or figure, resolved for that letter. */
export interface CapSize {
  /** Height: the cap height for capitals, the figure height for figures. */
  H: number;
  os: number;
  /** Stem weight. */
  S: number;
  /** Bars (E, F, H, T and so on). */
  T: number;
  /** Thin strokes of rounds, bowls and hooks. */
  thin: number;
  /** Round sides. */
  side: number;
  /** Diagonal strokes. */
  D: number;
  /** Diagonals where they meet at a point (V, W, M). */
  vertex: number;
  /** Counter width: the H's for capitals, the 0's for figures. */
  W: number;
  /** Rounds relative to straights (O against H). */
  roundRatio: number;
  /** Height of the middle bars, as a share of H. */
  bar: number;
  /** Aperture of C, G, S, 2, 3, 5 as an angle round from the horizontal. */
  aperture: number;
  /** Lowercase hook depth scaled to this height. */
  hookDepth: number;
  /** Lowercase x-height, for parts whose lowercase size scales. */
  xHeight: number;
  // Phase 8: the font's lines, for punctuation and marks.
  /** x-height, cap height and figure height. */
  X: number;
  C: number;
  F: number;
  asc: number;
  desc: number;
  upm: number;
  /** The i's dot: its size, and its gap above the x-height. */
  dot: number;
  dotGap: number;
  /** Height of the middle of + = and the other maths signs. */
  axis: number;
}

/** How `place` moves a group of parts: about the group's own middle, then by dx and dy. */
export interface Placing {
  turn?: 'cw' | 'ccw';
  rotate?: boolean;
  mirror?: boolean;
  flip?: boolean;
  dx?: number;
  dy?: number;
}

export interface Kit {
  s: CapSize;
  /** A vertical stem with its left edge at x. */
  stem(key: string, x: number, bottom?: number, top?: number, weight?: number): Box;
  /** A horizontal bar from x0 to x1, its middle at y. */
  bar(key: string, x0: number, x1: number, y: number, weight?: number): Box;
  /** A straight stroke between the middles of its bottom end (xb, yb) and its top end (xt, yt). */
  diag(key: string, xb: number, yb: number, xt: number, yt: number, wb?: number, wt?: number): void;
  /**
   * Half the level width of a stroke of weight w that runs dx across and dy up. When the
   * run depends on the answer (a stroke placed by its corners, whose middle is h in from
   * them), pass dx as a function of h.
   */
  half(dx: number | ((h: number) => number), dy: number, w: number): number;
  /**
   * A round (the o) of this height and counter, its outer left at x and its bottom
   * (overshoot below) at y. `cut` opens it on the right between two angles (degrees
   * above and below the horizontal), like the c; `square` cuts that end square across
   * the stroke instead of at the terminal angle (a cut inside a figure, which no reader
   * sees as a terminal); `mirror` turns the opening to the left. Returns the outer box,
   * and the terminal points when cut. `dry` measures the round without placing it.
   * `upright` draws it without the stress angle or the weight bias.
   */
  round(key: string, o: { x: number; y?: number; height: number; counter: number; cut?: [number, number]; square?: [boolean, boolean]; mirror?: boolean; overshoot?: number; dry?: boolean; upright?: boolean }): Box & { ends: { x: number; y: number }[] };
  /**
   * A capital's bowl on a stem whose left edge is at x, from y up `height`: two level
   * strokes off the stem (parts `<key>Top` and `<key>Bottom`) and half a round between
   * their ends. `counter` is the white from the stem to the inside of the curve.
   */
  bowl(key: string, o: { x: number; y: number; height: number; counter: number }): Box;
  /** The bottom of a U: the lower half of a turned O, spanning x to x + width, its bottom at the overshoot and its ends at the depth. The box's top is the lower corner of its ends, where a stem stands on it. */
  cup(key: string, o: { x: number; width: number; depth: number }): Box;
  /** A hook on a stem (of `weight`, the stem weight unless given) whose left edge is at x, at a line, turning right. Returns where the stem meets it. */
  hook(key: string, o: { x: number; line: number; at: 'top' | 'bottom'; reach: number; depth: number; weight?: number }): { join: number };
  /** The s spine at this height. */
  spine(key: string, o: { x: number; height: number; counter: number }): Box;
  // Phase 8.
  /** The same kit with some sizes changed: smaller figures for a fraction, a lighter stroke for a mark. */
  sized(o: Partial<CapSize>): Kit;
  /** A dot (the i's) of this size, its middle at cx and its bottom at y. */
  dot(key: string, cx: number, y: number, size?: number): Box;
  /** Another drawn glyph as a component, moved by dx and dy. Returns its box and the boxes of its parts. */
  comp(name: string, dx?: number, dy?: number): Box & { parts: Record<string, Box> };
  /**
   * The parts that fn places, turned, mirrored, flipped or moved together. fn may return
   * 'mirror' or 'rotate180', as a recipe does; t may be worked out from the group's box
   * before it moves. Returns the box after.
   */
  place(fn: () => void | 'mirror' | 'rotate180', t: Placing | ((b: Box) => Placing)): Box;
}

export type CapRecipe = (k: Kit) => void | 'mirror' | 'rotate180';

/** Capitals in build order: control letters H and O, then by part family. */
export const CAPS = [
  'H', 'O', 'I', 'L', 'E', 'F', 'T', 'D', 'P', 'B', 'R', 'N', 'M', 'K', 'A', 'V', 'W', 'X', 'Y', 'Z', 'C', 'G', 'Q', 'S', 'U', 'J',
] as const;

export const FIGURES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** Production glyph names: a figure's name cannot start with a digit. */
export const GLYPH_NAMES: Record<string, string> = {
  0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine',
};
export const glyphName = (c: string) => GLYPH_NAMES[c] ?? c;

/** Width of a whole letter of two stems around a counter. */
const span = (k: Kit, counter: number) => 2 * k.s.S + counter;

/** A diagonal pair meeting at a point: the V and the A share this. */
function vee(k: Kit, keyL: string, keyR: string, width: number, apexUp: boolean) {
  const { H, D, vertex } = k.s;
  const h = k.half((h) => width / 2 - h, H, D);
  if (apexUp) {
    // A: feet apart at the baseline, meeting at the top.
    k.diag(keyL, h, 0, width / 2, H, D, vertex);
    k.diag(keyR, width - h, 0, width / 2, H, D, vertex);
  } else {
    // V: tops apart at the cap height, meeting at the baseline.
    k.diag(keyL, width / 2, 0, h, H, vertex, D);
    k.diag(keyR, width / 2, 0, width - h, H, vertex, D);
  }
}

export const CAP_RECIPES: Record<string, CapRecipe> = {
  // 1. Control letters
  H: (k) => {
    const { S, W, H, bar } = k.s;
    k.stem('stem', 0);
    k.stem('stem2', S + W);
    k.bar('bar', S / 2, 1.5 * S + W, H * bar);
  },
  O: (k) => {
    k.round('round', { x: 0, height: k.s.H, counter: k.s.W * k.s.roundRatio * 1.1 });
  },
  // 2. Stems and bars
  I: (k) => {
    k.stem('stem', 0);
  },
  L: (k) => {
    const { S, W, T } = k.s;
    k.stem('stem', 0);
    k.bar('bottom', S / 2, S + W * 0.62, T / 2);
  },
  E: (k) => {
    const { S, W, T, H, bar } = k.s;
    k.stem('stem', 0);
    k.bar('top', S / 2, S + W * 0.66, H - T / 2);
    k.bar('middle', S / 2, S + W * 0.58, H * bar);
    k.bar('bottom', S / 2, S + W * 0.7, T / 2);
  },
  F: (k) => {
    const { S, W, T, H, bar } = k.s;
    k.stem('stem', 0);
    k.bar('top', S / 2, S + W * 0.64, H - T / 2);
    k.bar('middle', S / 2, S + W * 0.56, H * bar);
  },
  T: (k) => {
    const { S, W, T, H } = k.s;
    const width = S + W * 0.92;
    k.bar('top', 0, width, H - T / 2);
    k.stem('stem', (width - S) / 2);
  },
  // 3. Bowls
  D: (k) => {
    const { W, H } = k.s;
    k.stem('stem', 0);
    k.bowl('bowl', { x: 0, y: 0, height: H, counter: W * 1.04 });
  },
  P: (k) => {
    const { W, H, thin, bar } = k.s;
    k.stem('stem', 0);
    const y = H * bar - thin / 2;
    k.bowl('bowl', { x: 0, y, height: H - y, counter: W * 0.8 });
  },
  B: (k) => {
    const { W, H, thin, bar } = k.s;
    k.stem('stem', 0);
    const mid = H * bar;
    k.bowl('bowl', { x: 0, y: 0, height: mid + thin / 2, counter: W * 0.86 });
    k.bowl('bowl2', { x: 0, y: mid - thin / 2, height: H - mid + thin / 2, counter: W * 0.74 });
  },
  R: (k) => {
    const { S, W, H, D, thin, bar } = k.s;
    k.stem('stem', 0);
    const y = H * bar - thin / 2;
    k.bowl('bowl', { x: 0, y, height: H - y, counter: W * 0.8 });
    // The leg leaves the bowl a little right of the stem and lands under the bowl's side.
    const right = S + W * 0.92 + S;
    const top = H * bar;
    const hb = k.half((h) => right - h - S - W * 0.4, top, D);
    k.diag('leg', right - hb, 0, S + W * 0.4, top, D, D);
  },
  // 4. Diagonals with stems
  N: (k) => {
    const { S, W, H, D } = k.s;
    const width = span(k, W * 0.94);
    k.stem('stem', 0);
    k.stem('stem2', width - S);
    const h = k.half((h) => width - 2 * h, H, D);
    k.diag('diagonal', width - h, 0, h, H, D, D);
  },
  M: (k) => {
    const { S, W, H, D, vertex } = k.s;
    const width = span(k, W * 1.22);
    k.stem('stem', 0);
    k.stem('stem2', width - S);
    const h = k.half((h) => width / 2 - h, H, D * 0.92);
    k.diag('left', width / 2, 0, h, H, vertex, D * 0.92);
    k.diag('right', width / 2, 0, width - h, H, vertex, D * 0.92);
  },
  K: (k) => {
    const { S, W, H, D } = k.s;
    k.stem('stem', 0);
    const width = S + W * 0.86;
    const yj = H * 0.36;
    // The arm's level end sits inside the stem, its right corner on the stem's edge.
    // Where the slanted arm is wider across than the stem, it narrows to the stem's width
    // at its foot, so neither corner shows outside the stem.
    const fitOf = (h: number) => Math.min(1, (S - 2) / (2 * h));
    const ha = k.half((h) => width - h - (S - h * fitOf(h)), H - yj, D);
    const fit = fitOf(ha);
    const xb = S - ha * fit, xt = width - ha;
    k.diag('arm', xb, yj, xt, H, D * fit, D);
    // The leg leaves the middle of the arm 40% of the way up it and lands at the right;
    // its top end is narrower across than the arm there, so it stays inside it.
    const f = 0.4;
    const lx = xb + (xt - xb) * f, ly = yj + (H - yj) * f;
    const hl = k.half((h) => width - h - lx, ly, D);
    k.diag('leg', width - hl, 0, lx, ly, D, D * Math.min(1, (ha * (fit + (1 - fit) * f)) / hl));
  },
  // 5. Diagonals
  A: (k) => {
    const { W, H, T } = k.s;
    const width = span(k, W * 1.02);
    vee(k, 'left', 'right', width, true);
    // The bar between the strokes, low: about a quarter of the height.
    const y = H * 0.26;
    const h = k.half((h) => width / 2 - h, H, k.s.D);
    const xl = h + (width / 2 - h) * (y / H), xr = width - xl;
    k.bar('bar', xl, xr, y, T);
  },
  V: (k) => {
    vee(k, 'left', 'right', span(k, k.s.W * 1.02), false);
  },
  W: (k) => {
    const { H, D, vertex } = k.s;
    const width = span(k, k.s.W * 1.62);
    const inner = D * 0.86;
    const b1 = width * 0.27, b2 = width * 0.73, m = width / 2;
    const h = k.half((h) => b1 - h, H, D);
    k.diag('stroke1', b1, 0, h, H, vertex, D);
    k.diag('stroke2', b1, 0, m, H, vertex, inner);
    k.diag('stroke3', b2, 0, m, H, vertex, inner);
    k.diag('stroke4', b2, 0, width - h, H, vertex, D);
  },
  X: (k) => {
    const { H, D } = k.s;
    const width = span(k, k.s.W * 0.96);
    const h = k.half((h) => width - 2 * h, H, D);
    k.diag('rising', h, 0, width - h, H, D, D);
    k.diag('falling', width - h, 0, h, H, D * 0.94, D * 0.94);
  },
  Y: (k) => {
    const { S, H, D } = k.s;
    const width = span(k, k.s.W * 1.0);
    const yj = H * 0.42, m = width / 2;
    const h = k.half((h) => m - h, H - yj, D);
    k.diag('left', m, yj, h, H, D, D);
    k.diag('right', m, yj, width - h, H, D, D);
    k.stem('stem', m - S / 2, 0, yj + S * 0.3);
  },
  Z: (k) => {
    const { W, H, T, D } = k.s;
    const width = W * 0.86 + 2 * k.s.S;
    k.bar('top', width * 0.04, width, H - T / 2);
    k.bar('bottom', 0, width, T / 2);
    const h = k.half((h) => width - 2 * h, H - 2 * T, D);
    k.diag('diagonal', h, T, width - h, H - T, D, D);
  },
  // 6. Rounds
  C: (k) => {
    const { H, W, roundRatio, aperture } = k.s;
    k.round('round', { x: 0, height: H, counter: W * roundRatio * 1.04, cut: [aperture, aperture] });
  },
  G: (k) => {
    const { H, W, roundRatio, aperture, T } = k.s;
    const o = k.round('round', { x: 0, height: H, counter: W * roundRatio * 1.08, cut: [aperture, 4] });
    // The bar runs in from the right side, its top level with the end of the lower arc.
    const y = Math.max(...o.ends.map((e) => e.y)) - T / 2;
    k.bar('bar', (o.x0 + o.x1) / 2 + (o.x1 - o.x0) * 0.04, o.x1, Math.min(y, H / 2) , T);
  },
  Q: (k) => {
    const { H, W, roundRatio, D } = k.s;
    const o = k.round('round', { x: 0, height: H, counter: W * roundRatio * 1.1 });
    const w = o.x1 - o.x0;
    k.diag('tail', o.x1 - w * 0.06, -H * 0.08, o.x0 + w * 0.62, H * 0.24, D * 0.92, D * 0.92);
  },
  S: (k) => {
    k.spine('spine', { x: 0, height: k.s.H, counter: k.s.W * 0.74 });
  },
  // 7. U and J
  U: (k) => {
    const { S, W, H } = k.s;
    const width = span(k, W * 0.98);
    // The cup's depth is how far up the sides it reaches: a little over a third of the height.
    const depth = H * 0.38;
    const cup = k.cup('cup', { x: 0, width, depth });
    // The stems stand on the cup's level ends, a unit into them so the outline closes.
    k.stem('stem', 0, cup.y1 - 1, H);
    k.stem('stem2', width - S, cup.y1 - 1, H);
  },
  J: (k) => {
    const { S, W, H } = k.s;
    // Built like the j: the hook curls right from the stem, then the letter is mirrored.
    const hk = k.hook('hook', { x: 0, line: 0, at: 'bottom', reach: W * 0.5, depth: k.s.hookDepth });
    k.stem('stem', 0, hk.join, H, S);
    return 'mirror';
  },
};

export const FIGURE_RECIPES: Record<string, CapRecipe> = {
  0: (k) => {
    k.round('round', { x: 0, height: k.s.H, counter: k.s.W });
  },
  1: (k) => {
    const { W, H, T } = k.s;
    const x = W * 0.42;
    k.stem('stem', x);
    // The flag: a short stroke from the top of the stem down to the left.
    // Its top end sits on the stem's top, its right corner on the stem's right edge.
    const h = k.half((h) => W * 0.34 + k.s.S - h, H * 0.24, T * 1.1);
    k.diag('flag', x - W * 0.34, H * 0.76, x + k.s.S - h, H, T * 1.1, T * 1.1);
  },
  2: (k) => {
    // Built facing the other way, then mirrored: a hook on top of a stem, the stem
    // running down into a diagonal to the bottom corner, and a bar along the baseline.
    const { S, W, H, T, D } = k.s;
    const hk = k.hook('hook', { x: 0, line: H, at: 'top', reach: W * 0.9, depth: H * 0.36 });
    const mid = H * 0.48;
    // The stem runs down to the diagonal's top end, which is as wide across as the stem.
    const meet = mid + S * 0.2;
    k.stem('stem', 0, meet, hk.join, S);
    const right = S + W * 0.86;
    const h = k.half((h) => right - h - S / 2, mid + S * 0.2 - T, D);
    // Its top end is as wide across as the stem it runs into, so it shows no corner.
    const dx = right - h - S / 2, dy = meet - T;
    k.diag('diagonal', right - h, T, S / 2, meet, D, S * Math.max(dy / Math.hypot(dx, dy), 0.17));
    k.bar('bottom', -W * 0.06, right, T / 2);
    return 'mirror';
  },
  3: (k) => {
    const { H, W, os, thin, aperture } = k.s;
    // Two rounds open on the left, stacked so their middle strokes lie on each other and
    // end together: each is cut square as near its middle extreme as the stroke allows.
    const hl = H * 0.54;
    const lower = k.round('round', { x: 0, height: hl, counter: W * 1.02, cut: [88, aperture], square: [true, false], mirror: true });
    const y0 = hl + 2 * os - thin;
    const mean = (e: { x: number; y: number }[]) => e.reduce((a, p) => a + p.x, 0) / e.length;
    const byY = (e: { x: number; y: number }[]) => [...e].sort((a, b) => a.y - b.y);
    const upper = { y: y0, height: H - y0, counter: W * 0.86, cut: [aperture, 88] as [number, number], square: [false, true] as [boolean, boolean], mirror: true };
    const probe = k.round('round2', { ...upper, x: 0, dry: true });
    // The lower round's top end, and the upper round's bottom end, set on the same line.
    const x = mean(byY(lower.ends).slice(2)) - mean(byY(probe.ends).slice(0, 2));
    k.round('round2', { ...upper, x });
  },
  4: (k) => {
    const { S, W, H, T, D } = k.s;
    const width = S + W * 1.02;
    const x = width - S - W * 0.16;
    k.stem('stem', x);
    const y = H * 0.3;
    k.bar('bar', 0, width, y, T);
    const h = k.half(x, H - y + T / 2, D);
    k.diag('diagonal', h, y - T / 2, x + h, H, D, D);
  },
  5: (k) => {
    const { S, W, H, T, aperture } = k.s;
    const hl = H * 0.6;
    const bowl = k.round('round', { x: 0, height: hl, counter: W * 1.02, cut: [48, aperture], square: [true, false], mirror: true });
    // The stem stands on the bowl's upper end and runs to the top; the bar runs right from it.
    const upper = [...bowl.ends].sort((a, b) => b.y - a.y).slice(0, 2);
    const left = Math.min(...upper.map((e) => e.x));
    const bottom = Math.min(...upper.map((e) => e.y));
    k.stem('stem', left, bottom, H, S);
    k.bar('top', left + S / 2, left + W * 0.9, H - T / 2);
  },
  6: (k) => {
    const { W, H, side } = k.s;
    const h6 = H * 0.62;
    k.round('round', { x: 0, height: h6, counter: W * 0.98 });
    // The hook is as heavy as the round's side it runs down into.
    const hk = k.hook('hook', { x: 0, line: H, at: 'top', reach: W * 0.86, depth: H * 0.36, weight: side });
    k.stem('stem', 0, h6 / 2, hk.join, side);
  },
  7: (k) => {
    const { S, W, H, T, D } = k.s;
    const width = 2 * S + W * 0.9;
    k.bar('top', 0, width, H - T / 2);
    const h = k.half((h) => width * 0.66 - h, H - T, D);
    k.diag('diagonal', width * 0.34, 0, width - h, H - T, D, D);
  },
  8: (k) => {
    const { H, W, os, thin } = k.s;
    const hl = H * 0.54;
    const lower = k.round('round', { x: 0, height: hl, counter: W * 1.02 });
    const y0 = hl + 2 * os - thin;
    const uw = W * 0.86;
    const upperWidth = uw + (lower.x1 - lower.x0 - W * 1.02);
    k.round('round2', { x: (lower.x0 + lower.x1) / 2 - upperWidth / 2, y: y0, height: H - y0, counter: uw });
  },
  9: (k) => {
    FIGURE_RECIPES[6](k);
    return 'rotate180';
  },
};

/** Letters stacked on a selected capital or figure by the overlay view (key O). */
export const CAP_OVERLAY_GROUPS: string[][] = [
  ['H', 'I', 'L', 'E', 'F'], ['O', 'C', 'G', 'Q'], ['D', 'O'], ['P', 'B', 'R'], ['N', 'M', 'H'], ['V', 'A', 'W', 'Y'], ['X', 'K', 'Z'],
  ['U', 'H'], ['S', 'O'], ['J', 'U'], ['T', 'I'],
  ['0', 'O'], ['6', '9'], ['3', '8'], ['2', '7'], ['1', '4'], ['5', '6'],
];
