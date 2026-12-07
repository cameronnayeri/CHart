// Sidebearings from the white beside each letter: the area engine.
//
// A port of HT Letterspacer (https://letterspacer.htfonts.com), tied to the n counter
// as PLAN.md describes under "Spacing":
//
//   1. Take a horizontal zone: baseline to x-height, plus the zone overshoot at both ends.
//   2. On each side, measure the white between the letter's edge and a vertical line
//      at its outermost point, inside the zone.
//   3. Leave out white deeper than the depth from that outermost point, so open
//      shapes (c, r) do not soak up space. A row that misses the letter entirely
//      counts as white down to the depth.
//   4. Put the sidebearing where the white beside the letter reaches the target area:
//        sidebearing = (target - white already beside the letter) / zone height
//
// The target is the space ratio times the area of the n counter, so the white inside
// the letters and the white between them stay in proportion (Highsmith's glyph space).
//
// Sides built from the same part share one value (side classes). The engine runs once
// per class, on the first member that exists, and every member takes that value. Each
// side can then carry a class offset and a letter offset, the same inherit-plus-offset
// rule the shapes use.
//
// Pure functions, no DOM. Scanning works on flattened outlines and the nonzero rule,
// so overlapping parts need no boolean operation first.

import { type Shape, cubicAt, flatten } from './geometry.ts';

export type Side = 'left' | 'right';

// ---------- tolerance ----------

/**
 * How far a gap may stray from the ideal gap, as an equivalent width in font units
 * (gap area divided by zone height). Sidebearings are whole units, so each side can
 * be up to half a unit off its exact value, one unit per gap; compiled outlines round
 * every point to a whole unit, which moves an edge by up to half a unit more. 1.5 units
 * is that budget. At 1000 units per em it is 0.11 pt at 72 pt, and 0.02 pt at 12 pt.
 * Set in phase 2: see DECISIONS.md.
 */
export const GAP_TOLERANCE = 1.5;

// ---------- side classes ----------

export interface SideClass {
  id: string;
  side: Side;
  /** What the side is built from, in words. */
  label: string;
  /** In order of preference for the letter the engine measures. */
  members: string[];
}

/** PLAN.md, "Linked sides". Every side not listed here is unique to its letter. */
export const SIDE_CLASSES: SideClass[] = [
  // The plan lists u here too. The u is built as the n turned over, so its left side is
  // the n's landing curve, not a straight stem: it is measured on its own (see DECISIONS.md).
  { id: 'xstem-left', side: 'left', label: 'x-height stem', members: ['n', 'm', 'r', 'i', 'j', 'p', 'ı'] },
  { id: 'ascstem-left', side: 'left', label: 'ascender stem', members: ['h', 'b', 'k', 'l'] },
  { id: 'stem-right', side: 'right', label: 'stem', members: ['i', 'l', 'd', 'q', 'u', 'ı'] },
  { id: 'arch-right', side: 'right', label: 'arch landing', members: ['n', 'm', 'h'] },
  // The plan shares the o's sides with the bowls of b d p q. The bowl is built from two
  // arches, not from the o (phase 5), and holds about 2 units more white, so the bowls
  // share among themselves instead (see DECISIONS.md).
  { id: 'round-left', side: 'left', label: 'round', members: ['o', 'c', 'e'] },
  { id: 'round-right', side: 'right', label: 'round', members: ['o'] },
  { id: 'bowl-left', side: 'left', label: 'bowl', members: ['d', 'q'] },
  { id: 'bowl-right', side: 'right', label: 'bowl', members: ['b', 'p'] },
  // Phase 7: capitals. The H's stems and the O's sides, as the n and o are for the lowercase.
  { id: 'capstem-left', side: 'left', label: 'cap stem', members: ['H', 'B', 'D', 'E', 'F', 'I', 'K', 'L', 'M', 'N', 'P', 'R'] },
  { id: 'capstem-right', side: 'right', label: 'cap stem', members: ['H', 'I', 'M', 'N'] },
  // Only the Q shares the O's left side exactly: C and G are narrower rounds, and the
  // Q's tail takes white from its right, so those sides are measured on the letter itself.
  { id: 'capround-left', side: 'left', label: 'cap round', members: ['O', 'Q'] },
];

/** The class of one side of a letter. A side in no shared class is a class of one. */
export function sideClassOf(letter: string, side: Side): SideClass {
  return (
    SIDE_CLASSES.find((c) => c.side === side && c.members.includes(letter)) ??
    { id: `${letter}-${side}`, side, label: 'unique', members: [letter] }
  );
}

// ---------- scanning ----------

/**
 * Every crossing of the outline with each row, sorted by x within the row: crossing
 * k0..k1 of row k is xs[count[k]] .. xs[count[k + 1] - 1], with the direction of the
 * edge in dirs. Shared by scanRows and scanMargins.
 */
function crossings(shape: Shape, ys: number[], steps: number): { count: Int32Array; xs: Float64Array; dirs: Int8Array } {
  const n = ys.length;
  const y0 = ys[0];
  const dy = n > 1 ? (ys[n - 1] - y0) / (n - 1) : 1;
  const uniform = ys.every((y, i) => Math.abs(y - (y0 + i * dy)) < 1e-9) && dy > 0;
  const polys = shape.map((c) => flatten(c, steps));
  // Two passes over the edges, without an object per crossing: count the crossings on
  // each row, then fill flat arrays. A rebuild scans every letter, so this is hot.
  const count = new Int32Array(n + 1);
  for (const poly of polys) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1];
      if (a.y === b.y) continue;
      const lo = a.y < b.y ? a.y : b.y, hi = a.y < b.y ? b.y : a.y;
      const k0 = uniform ? Math.max(0, Math.ceil((lo - y0) / dy - 1e-9)) : 0;
      const k1 = uniform ? Math.min(n - 1, Math.ceil((hi - y0) / dy - 1e-9) - 1) : n - 1;
      for (let k = k0; k <= k1; k++) if (ys[k] >= lo && ys[k] < hi) count[k + 1]++;
    }
  }
  for (let k = 0; k < n; k++) count[k + 1] += count[k];
  const xs = new Float64Array(count[n]), dirs = new Int8Array(count[n]);
  const fill = count.slice(0, n);
  for (const poly of polys) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1];
      if (a.y === b.y) continue;
      const lo = a.y < b.y ? a.y : b.y, hi = a.y < b.y ? b.y : a.y;
      const dir = b.y > a.y ? 1 : -1;
      const k0 = uniform ? Math.max(0, Math.ceil((lo - y0) / dy - 1e-9)) : 0;
      const k1 = uniform ? Math.min(n - 1, Math.ceil((hi - y0) / dy - 1e-9) - 1) : n - 1;
      for (let k = k0; k <= k1; k++) {
        const y = ys[k];
        if (y < lo || y >= hi) continue;
        const j = fill[k]++;
        xs[j] = a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y);
        dirs[j] = dir;
      }
    }
  }
  for (let k = 0; k < n; k++) {
    const s0 = count[k], s1 = count[k + 1];
    // Insertion sort by x: a row crosses a letter a handful of times.
    for (let i = s0 + 1; i < s1; i++) {
      const x = xs[i], d = dirs[i];
      let j = i - 1;
      while (j >= s0 && xs[j] > x) {
        xs[j + 1] = xs[j];
        dirs[j + 1] = dirs[j];
        j--;
      }
      xs[j + 1] = x;
      dirs[j + 1] = d;
    }
  }
  return { count, xs, dirs };
}

/**
 * Where each row crosses into and out of ink, under the nonzero rule.
 * Returns, per row, the ink runs as a flat list [in, out, in, out, ...] in x order.
 * A row exactly on a horizontal edge counts the ink above it.
 */
export function scanRows(shape: Shape, ys: number[], steps = 24): number[][] {
  const n = ys.length;
  if (!n) return [];
  const { count, xs, dirs } = crossings(shape, ys, steps);
  const out: number[][] = new Array(n);
  for (let k = 0; k < n; k++) {
    const runs: number[] = [];
    let w = 0;
    for (let i = count[k]; i < count[k + 1]; i++) {
      const before = w;
      w += dirs[i];
      if ((before === 0) !== (w === 0)) runs.push(xs[i]);
    }
    out[k] = runs;
  }
  return out;
}

/**
 * The first ink met from each side on each row (NaN where the row misses the letter):
 * the first and last entries of scanRows' runs, without a list per row. Phase 8 measures
 * over two hundred glyphs in a rebuild, and only these two numbers are needed.
 */
export function scanMargins(shape: Shape, ys: number[], steps = 24): { left: number[]; right: number[] } {
  const n = ys.length;
  const left: number[] = new Array(n), right: number[] = new Array(n);
  if (!n) return { left, right };
  const { count, xs, dirs } = crossings(shape, ys, steps);
  for (let k = 0; k < n; k++) {
    let w = 0, first = NaN, last = NaN;
    for (let i = count[k]; i < count[k + 1]; i++) {
      const before = w;
      w += dirs[i];
      if ((before === 0) !== (w === 0)) {
        if (Number.isNaN(first)) first = xs[i];
        last = xs[i];
      }
    }
    left[k] = first;
    right[k] = last;
  }
  return { left, right };
}

/**
 * Rows through the middle of `count` equal bands from a to b. Areas are summed band
 * by band (the midpoint rule), so no row ever sits exactly on the edge of the zone.
 */
export function rows(a: number, b: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => a + ((b - a) * (i + 0.5)) / count);
}

/** Height of one band of a set of rows from rows(). */
const band = (ys: number[], a: number, b: number) => (ys.length ? (b - a) / ys.length : 0);

/** Band height of rows from rows(), read back from the rows themselves. */
const step = (ys: number[]) => (ys.length > 1 ? (ys[ys.length - 1] - ys[0]) / (ys.length - 1) : 0);

/** Rows per zone for the engine. About 3 units apart at a 500 unit x-height. */
export const ROWS = 320;

// ---------- one side ----------

export interface SideMeasure {
  side: Side;
  /** Row heights, bottom to top. */
  ys: number[];
  /** First ink met from this side on each row, or NaN where the row misses the letter. */
  margins: number[];
  /** Outermost ink inside the zone. */
  extreme: number;
  /** extreme moved inward by the depth: white past this line is not counted. */
  limit: number;
  /** White between the extreme and the letter, inside the depth, in square units. */
  area: number;
}

export interface Zone {
  bottom: number;
  top: number;
}

/** Measure one side from rows already scanned (see scanRows). */
export function measureFromRows(runs: number[][], ys: number[], side: Side, depth: number, exact?: number): SideMeasure {
  const margins = runs.map((r) => (r.length ? (side === 'left' ? r[0] : r[r.length - 1]) : NaN));
  return measureFromMargins(margins, ys, side, depth, exact);
}

/** Measure one side from its margins, the first ink met on each row (see scanMargins). */
export function measureFromMargins(margins: number[], ys: number[], side: Side, depth: number, exact?: number): SideMeasure {
  const n = margins.length;
  let rowExtreme = side === 'left' ? Infinity : -Infinity;
  for (let k = 0; k < n; k++) {
    const x = margins[k];
    if (side === 'left' ? x < rowExtreme : x > rowExtreme) rowExtreme = x;
  }
  if (!Number.isFinite(rowExtreme)) return { side, ys, margins, extreme: 0, limit: 0, area: 0 };
  // Rows can pass either side of a sharp corner (a cut terminal), so the exact
  // outermost point, when given, wins.
  const extreme = exact === undefined || !Number.isFinite(exact) ? rowExtreme : side === 'left' ? Math.min(rowExtreme, exact) : Math.max(rowExtreme, exact);
  const d = Math.max(0, depth);
  const limit = side === 'left' ? extreme + d : extreme - d;
  let white = 0;
  for (let k = 0; k < n; k++) {
    const x = margins[k];
    white += Number.isNaN(x) ? d : side === 'left' ? Math.min(x, limit) - extreme : extreme - Math.max(x, limit);
  }
  return { side, ys, margins, extreme, limit, area: white * step(ys) };
}

/**
 * Leftmost and rightmost ink inside the zone, exactly: nodes, and the extremes of curves,
 * that lie between the zone's bottom and top. (Points where the outline crosses the zone
 * edge are found by the rows, which reach within a band of them.)
 */
export function zoneExtremes(shape: Shape, zone: Zone): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  const add = (x: number, y: number) => {
    if (y < zone.bottom || y > zone.top) return;
    if (x < min) min = x;
    if (x > max) max = x;
  };
  for (const c of shape) {
    let from = c.start;
    add(from.x, from.y);
    for (const seg of c.segs) {
      add(seg.to.x, seg.to.y);
      if (seg.kind === 'cubic') {
        // x extremes of the curve: roots of x'(t)
        const a = -from.x + 3 * seg.c1.x - 3 * seg.c2.x + seg.to.x, b = 2 * (from.x - 2 * seg.c1.x + seg.c2.x), cc = seg.c1.x - from.x;
        const ts: number[] = [];
        if (Math.abs(a) < 1e-12) {
          if (Math.abs(b) > 1e-12) ts.push(-cc / b);
        } else {
          const disc = b * b - 4 * a * cc;
          if (disc >= 0) ts.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
        }
        for (const t of ts) if (t > 0 && t < 1) {
          const p = cubicAt(from, seg.c1, seg.c2, seg.to, t);
          add(p.x, p.y);
        }
      }
      from = seg.to;
    }
  }
  return { min, max };
}

/** Measure one side of a shape inside a zone. */
export function measureSide(shape: Shape, side: Side, zone: Zone, depth: number, count = ROWS): SideMeasure {
  const ys = rows(zone.bottom, zone.top, count);
  return measureFromRows(scanRows(shape, ys), ys, side, depth);
}

/** Distance from the outermost ink to the sidebearing line that makes the side's white equal the target. */
export function autoSidebearing(m: { area: number }, target: number, zoneHeight: number): number {
  return zoneHeight > 0 ? (target - m.area) / zoneHeight : 0;
}

/**
 * Area of a letter's main counter, from the baseline to the x-height: the widest white
 * enclosed between two runs of ink at half the x-height, followed up and down row by
 * row for as long as it stays connected. For the n that is the white under the arch
 * (and not the notch where the arch leaves the stem), for the o the white inside the bowl.
 */
export function counterArea(shape: Shape, xHeight: number, count = 250): number {
  const ys = rows(0, xHeight, count);
  const gaps = scanRows(shape, ys).map((r) => {
    const out: [number, number][] = [];
    for (let i = 1; i + 1 < r.length; i += 2) out.push([r[i], r[i + 1]]);
    return out;
  });
  const mid = Math.floor(count / 2);
  if (!gaps[mid].length) return 0;
  const seed = gaps[mid].reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  let total = seed[1] - seed[0];
  for (const dir of [1, -1]) {
    let prev = seed;
    for (let i = mid + dir; i >= 0 && i < count; i += dir) {
      const next = gaps[i]
        .filter((g) => g[0] < prev[1] && g[1] > prev[0])
        .reduce<[number, number] | null>((a, b) => (!a || Math.min(b[1], prev[1]) - Math.max(b[0], prev[0]) > Math.min(a[1], prev[1]) - Math.max(a[0], prev[0]) ? b : a), null);
      if (!next) break;
      total += next[1] - next[0];
      prev = next;
    }
  }
  return total * band(ys, 0, xHeight);
}

/** Shift a measure sideways, for placing a letter at its sidebearing. */
export function moveMeasure(m: SideMeasure, dx: number): SideMeasure {
  if (dx === 0) return m;
  return { ...m, margins: m.margins.map((x) => x + dx), extreme: m.extreme + dx, limit: m.limit + dx };
}

/**
 * The white between two letters set side by side, as the engine counts it: the right
 * side of a and the left side of b, each inside the depth. `bx` is where b starts
 * relative to a. Both measures must share the same rows.
 */
export function gapArea(right: SideMeasure, left: SideMeasure, bx: number): number {
  const { ys } = right;
  const w = ys.map((_, i) => {
    const a = Number.isNaN(right.margins[i]) ? right.limit : Math.max(right.margins[i], right.limit);
    const b = (Number.isNaN(left.margins[i]) ? left.limit : Math.min(left.margins[i], left.limit)) + bx;
    return b - a;
  });
  return w.reduce((sum, x) => sum + x, 0) * step(ys);
}

/** Ink runs of a letter on one row, e.g. at half the x-height for the rhythm strip. */
export function inkRuns(shape: Shape, y: number): [number, number][] {
  const r = scanRows(shape, [y])[0];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < r.length; i += 2) out.push([r[i], r[i + 1]]);
  return out;
}
