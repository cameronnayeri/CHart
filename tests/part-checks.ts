// Checks every generated part and letter has to pass, whatever the parameters.
// Used by the property tests. Each returns a list of problems, empty when the shape is sound.

import {
  type Contour, type Pt, type Shape, cubicAt, flatten, interiorExtremes, isClosed, segments, signedArea, winding,
} from '../src/core/geometry.ts';
import { nodeNames, segBetween, type Edge, type PartShape } from '../src/core/parts/index.ts';

/** Thinnest stroke any generator may produce, in font units. */
export const MIN_STROKE = 1;

function points(c: Contour): Pt[] {
  const out = [c.start];
  for (const s of c.segs) {
    if (s.kind === 'cubic') out.push(s.c1, s.c2);
    out.push(s.to);
  }
  return out;
}

/** Polyline along an open or closed edge. */
export function edgePolyline(e: Edge, steps = 24, visibleOnly = true): Pt[] {
  const nodes = visibleOnly ? e.nodes.filter((n) => !n.hidden) : e.nodes;
  const out: Pt[] = [nodes[0].at];
  const count = e.closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < count; i++) {
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    const seg = segBetween(a, b);
    if (seg.kind === 'line') out.push(seg.to);
    else for (let t = 1; t <= steps; t++) out.push(cubicAt(a.at, seg.c1, seg.c2, seg.to, t / steps));
  }
  return out;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Smallest distance from any point of one polyline to another polyline. */
export function minDistance(from: Pt[], to: Pt[]): number {
  let min = Infinity;
  for (const p of from) for (let i = 0; i < to.length - 1; i++) min = Math.min(min, distToSegment(p, to[i], to[i + 1]));
  return min;
}

function cross(o: Pt, a: Pt, b: Pt) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** True when a closed polyline crosses itself. Neighbouring segments are skipped. */
export function selfIntersects(poly: Pt[]): boolean {
  const n = poly.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = poly[i], b = poly[i + 1], c = poly[j], d = poly[j + 1];
      const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
      if (d1 * d2 < -1e-9 && d3 * d4 < -1e-9) return true;
    }
  }
  return false;
}

/** Smallest stroke thickness of a curved part: inner edge to outer edge. */
export function strokeThickness(shape: PartShape): number {
  const outer = shape.edges.find((e) => e.name === 'outer')!;
  const inner = shape.edges.find((e) => e.name === 'inner');
  if (!inner) {
    // A straight part (stem, crossbar): its thickness is its narrower extent.
    const xs = outer.nodes.map((n) => n.at.x), ys = outer.nodes.map((n) => n.at.y);
    return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }
  const i = edgePolyline(inner), o = edgePolyline(outer);
  return Math.min(minDistance(i, o), minDistance(o, i));
}

export function checkPart(shape: PartShape): string[] {
  const problems: string[] = [];
  const names = shape.edges.flatMap((e) => e.nodes.map((n) => n.name));
  // A clipped part (phase 3) has its own fixed node list.
  if (names.join() !== nodeNames(shape).join()) problems.push(`node list is ${names.join()}`);

  for (const c of shape.contours) {
    if (points(c).some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) problems.push('a coordinate is not a finite number');
    if (!isClosed(c)) problems.push('a contour is not closed');
    for (const { from, seg } of segments(c)) if (interiorExtremes(from, seg).length) problems.push('a curve has an extreme between its nodes');
    if (selfIntersects(flatten(c, 16))) problems.push('a contour crosses itself');
  }
  if (problems.length) return problems;

  if (!(signedArea(shape.contours[0]) > 0)) problems.push('the outer contour is not counter-clockwise');
  if (shape.type === 'round' && !shape.variant) {
    if (!(signedArea(shape.contours[1]) < 0)) problems.push('the counter is not clockwise');
    const outer = [flatten(shape.contours[0], 24)];
    if (flatten(shape.contours[1], 8).some((p) => winding(outer, p) === 0)) problems.push('the counter leaves the outer edge');
  }
  const t = strokeThickness(shape);
  if (!(t >= MIN_STROKE)) problems.push(`a stroke is ${t.toFixed(3)} units thick`);
  return problems;
}

/**
 * Bounding numbers that must hold for a letter built from sound parts.
 * From phase 5 the advance is checked against the letter's width inside the spacing
 * zone (baseline to x-height), when the letter has spacing measures: a j's hook reaches
 * under the letter before it and an f's under the letter after, as in any font.
 */
export function checkLetter(l: {
  name: string; contours: Shape; advance: number; lsb: number; rsb: number; width: number;
  sides?: { left: { measure: { extreme: number } }; right: { measure: { extreme: number } } };
}): string[] {
  const problems: string[] = [];
  for (const v of [l.advance, l.lsb, l.rsb, l.width]) if (!Number.isFinite(v)) problems.push(`${l.name}: a metric is not finite`);
  if (!(l.width > 0)) problems.push(`${l.name}: no width`);
  const inZone = l.sides ? l.sides.right.measure.extreme - l.sides.left.measure.extreme : l.width;
  if (!(l.advance >= inZone - 1e-6)) problems.push(`${l.name}: advance is narrower than the letter`);
  return problems;
}

/** The same numbers every run. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
