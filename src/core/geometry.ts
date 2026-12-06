// Bezier geometry for outlines. Pure functions, no DOM.
// Coordinates are font units with y pointing up.

export interface Pt {
  x: number;
  y: number;
}

export type Seg =
  | { kind: 'line'; to: Pt }
  | { kind: 'cubic'; c1: Pt; c2: Pt; to: Pt };

/** A closed contour. The last segment ends where the contour started. */
export interface Contour {
  start: Pt;
  segs: Seg[];
}

/** One or more closed contours filled with the nonzero rule. */
export type Shape = Contour[];

export interface Box {
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
}

export const pt = (x: number, y: number): Pt => ({ x, y });
export const line = (x: number, y: number): Seg => ({ kind: 'line', to: pt(x, y) });
export const cubic = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): Seg => ({
  kind: 'cubic',
  c1: pt(x1, y1),
  c2: pt(x2, y2),
  to: pt(x, y),
});

/** Iterate segments with their start point. */
export function* segments(c: Contour): Generator<{ from: Pt; seg: Seg }> {
  let from = c.start;
  for (const seg of c.segs) {
    yield { from, seg };
    from = seg.to;
  }
}

/** True when the last segment returns to the start point. */
export function isClosed(c: Contour, eps = 1e-6): boolean {
  if (c.segs.length === 0) return false;
  const end = c.segs[c.segs.length - 1].to;
  return Math.abs(end.x - c.start.x) <= eps && Math.abs(end.y - c.start.y) <= eps;
}

export function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return pt(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y);
}

export function cubicDeriv(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const a = 3 * u * u, b = 6 * u * t, c = 3 * t * t;
  return pt(
    a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
    a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y),
  );
}

// 3-point Gauss-Legendre is exact for polynomials up to degree 5.
// x(t) * y'(t) on a cubic has degree 5, so the area below is exact.
const GL_T = [0.5 - Math.sqrt(15) / 10, 0.5, 0.5 + Math.sqrt(15) / 10];
const GL_W = [5 / 18, 8 / 18, 5 / 18];

/** Signed area. Positive means counter-clockwise (PostScript outer direction). */
export function signedArea(c: Contour): number {
  let a = 0;
  for (const { from, seg } of segments(c)) {
    if (seg.kind === 'line') {
      a += (from.x * seg.to.y - seg.to.x * from.y) / 2;
    } else {
      for (let i = 0; i < 3; i++) {
        const p = cubicAt(from, seg.c1, seg.c2, seg.to, GL_T[i]);
        const d = cubicDeriv(from, seg.c1, seg.c2, seg.to, GL_T[i]);
        a += (GL_W[i] * (p.x * d.y - p.y * d.x)) / 2;
      }
    }
  }
  return a;
}

/** Net filled area of a shape whose contours do not overlap (outer CCW, holes CW). */
export function shapeArea(s: Shape): number {
  return s.reduce((sum, c) => sum + signedArea(c), 0);
}

/** Roots in (0, 1) of the derivative of one coordinate of a cubic. */
function extremaT(a: number, b: number, c: number, d: number): number[] {
  // derivative coefficients: A t^2 + B t + C
  const A = 3 * (-a + 3 * b - 3 * c + d);
  const B = 6 * (a - 2 * b + c);
  const C = 3 * (b - a);
  const out: number[] = [];
  const eps = 1e-12;
  if (Math.abs(A) < eps) {
    if (Math.abs(B) > eps) out.push(-C / B);
  } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      out.push((-B + s) / (2 * A), (-B - s) / (2 * A));
    }
  }
  return out.filter((t) => t > 1e-9 && t < 1 - 1e-9);
}

/**
 * Points where a cubic reaches a horizontal or vertical extreme strictly inside the
 * segment. Font convention puts on-curve nodes there instead, so a well-formed
 * outline returns none (tiny overshoots below `tol` font units are ignored).
 */
export function interiorExtremes(from: Pt, seg: Seg, tol = 0.5): Pt[] {
  if (seg.kind === 'line') return [];
  const out: Pt[] = [];
  const check = (axis: 'x' | 'y') => {
    const ts = extremaT(from[axis], seg.c1[axis], seg.c2[axis], seg.to[axis]);
    for (const t of ts) {
      const p = cubicAt(from, seg.c1, seg.c2, seg.to, t);
      const lo = Math.min(from[axis], seg.to[axis]);
      const hi = Math.max(from[axis], seg.to[axis]);
      if (p[axis] < lo - tol || p[axis] > hi + tol) out.push(p);
    }
  };
  check('x');
  check('y');
  return out;
}

export function bounds(s: Shape): Box {
  const b: Box = { xMin: Infinity, yMin: Infinity, xMax: -Infinity, yMax: -Infinity };
  const add = (p: Pt) => {
    b.xMin = Math.min(b.xMin, p.x);
    b.yMin = Math.min(b.yMin, p.y);
    b.xMax = Math.max(b.xMax, p.x);
    b.yMax = Math.max(b.yMax, p.y);
  };
  for (const c of s) {
    add(c.start);
    for (const { from, seg } of segments(c)) {
      add(seg.to);
      if (seg.kind === 'cubic') {
        for (const axis of ['x', 'y'] as const) {
          for (const t of extremaT(from[axis], seg.c1[axis], seg.c2[axis], seg.to[axis])) {
            add(cubicAt(from, seg.c1, seg.c2, seg.to, t));
          }
        }
      }
    }
  }
  return b;
}

/** Polyline approximation with `steps` points per cubic. */
export function flatten(c: Contour, steps = 32): Pt[] {
  const pts: Pt[] = [c.start];
  for (const { from, seg } of segments(c)) {
    if (seg.kind === 'line') pts.push(seg.to);
    else for (let i = 1; i <= steps; i++) pts.push(cubicAt(from, seg.c1, seg.c2, seg.to, i / steps));
  }
  return pts;
}

/** Nonzero winding number of a point against flattened contours. */
export function winding(polys: Pt[][], p: Pt): number {
  let w = 0;
  for (const poly of polys) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i], b = poly[i + 1];
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++;
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--;
    }
  }
  return w;
}

/**
 * Filled area of any shape under the nonzero rule, measured by sampling a grid.
 * Slow, and only used by tests as an independent check on boolean results.
 */
export function sampledArea(s: Shape, step = 1): number {
  const polys = s.map((c) => flatten(c, 64));
  const b = bounds(s);
  let n = 0;
  for (let y = b.yMin + step / 2; y < b.yMax; y += step) {
    for (let x = b.xMin + step / 2; x < b.xMax; x += step) {
      if (winding(polys, pt(x, y)) !== 0) n++;
    }
  }
  return n * step * step;
}

export function reverse(c: Contour): Contour {
  const nodes: Pt[] = [c.start, ...c.segs.map((s) => s.to)];
  const segs: Seg[] = [];
  for (let i = c.segs.length - 1; i >= 0; i--) {
    const s = c.segs[i];
    const to = nodes[i];
    segs.push(s.kind === 'line' ? { kind: 'line', to } : { kind: 'cubic', c1: s.c2, c2: s.c1, to });
  }
  return { start: nodes[nodes.length - 1], segs };
}

export function mapPoints(c: Contour, f: (p: Pt) => Pt): Contour {
  return {
    start: f(c.start),
    segs: c.segs.map((s) =>
      s.kind === 'line' ? { kind: 'line', to: f(s.to) } : { kind: 'cubic', c1: f(s.c1), c2: f(s.c2), to: f(s.to) },
    ),
  };
}

/** Move a shape by (dx, dy). */
export function translate(s: Shape, dx: number, dy: number): Shape {
  if (dx === 0 && dy === 0) return s;
  return s.map((c) => mapPoints(c, (p) => pt(p.x + dx, p.y + dy)));
}

/**
 * Tidy a contour produced by a boolean operation: drop zero-length segments,
 * merge collinear straight segments, and make sure it closes on its start point.
 */
export function cleanup(c: Contour, eps = 1e-3): Contour | null {
  // Gather as a cyclic list of (node, segment-into-next-node).
  let segs = c.segs.slice();
  const last = segs.length ? segs[segs.length - 1].to : c.start;
  if (Math.hypot(last.x - c.start.x, last.y - c.start.y) > eps) segs.push({ kind: 'line', to: c.start });
  let start = c.start;
  const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= eps;
  const degenerate = (from: Pt, s: Seg) =>
    near(from, s.to) && (s.kind === 'line' || (near(from, s.c1) && near(from, s.c2)));

  let changed = true;
  while (changed && segs.length > 1) {
    changed = false;
    const nodes = [start, ...segs.map((s) => s.to)];
    // drop degenerate segments
    for (let i = 0; i < segs.length; i++) {
      if (degenerate(nodes[i], segs[i])) {
        segs.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (changed) continue;
    // merge collinear lines a->b->c into a->c, cyclically
    const n = segs.length;
    for (let i = 0; i < n; i++) {
      const s1 = segs[i], s2 = segs[(i + 1) % n];
      if (s1.kind !== 'line' || s2.kind !== 'line') continue;
      const a = nodes[i], b = s1.to, cc = s2.to;
      const cross = (b.x - a.x) * (cc.y - a.y) - (b.y - a.y) * (cc.x - a.x);
      const dot = (b.x - a.x) * (cc.x - b.x) + (b.y - a.y) * (cc.y - b.y);
      if (Math.abs(cross) <= eps * Math.hypot(cc.x - a.x, cc.y - a.y) && dot > 0) {
        if (i + 1 < n) {
          segs.splice(i, 2, { kind: 'line', to: cc });
        } else {
          // b is the start point: move the start to a
          segs.splice(n - 1, 1);
          start = a;
          segs[0] = { kind: 'line', to: segs[0].to };
        }
        changed = true;
        break;
      }
    }
  }
  if (segs.length < 2) return null;
  return { start, segs };
}

/** Nesting depth of each contour: 0 for outer shapes, 1 for holes, 2 for islands in holes. */
export function nestingDepths(s: Shape): number[] {
  const polys = s.map((c) => flatten(c, 16));
  return s.map((c, i) => {
    const probe = firstSegmentMidpoint(c);
    let depth = 0;
    for (let j = 0; j < s.length; j++) if (j !== i && winding([polys[j]], probe) !== 0) depth++;
    return depth;
  });
}

function firstSegmentMidpoint(c: Contour): Pt {
  const s = c.segs[0];
  return s.kind === 'line'
    ? pt((c.start.x + s.to.x) / 2, (c.start.y + s.to.y) / 2)
    : cubicAt(c.start, s.c1, s.c2, s.to, 0.5);
}

/**
 * Orient a shape with no overlapping contours to PostScript convention:
 * outer contours counter-clockwise, holes clockwise.
 */
export function orient(s: Shape): Shape {
  const depths = nestingDepths(s);
  return s.map((c, i) => {
    const wantCCW = depths[i] % 2 === 0;
    return signedArea(c) > 0 === wantCCW ? c : reverse(c);
  });
}

/** SVG path data, flipping y so that it draws upright in a y-down viewBox. */
export function toSvgPath(s: Shape, flipY = true): string {
  const f = (p: Pt) => `${round(p.x)} ${round(flipY ? -p.y : p.y)}`;
  return s
    .map((c) => {
      let d = `M${f(c.start)}`;
      for (const seg of c.segs) d += seg.kind === 'line' ? `L${f(seg.to)}` : `C${f(seg.c1)} ${f(seg.c2)} ${f(seg.to)}`;
      return d + 'Z';
    })
    .join('');
}

const round = (n: number) => Math.round(n * 100) / 100;
