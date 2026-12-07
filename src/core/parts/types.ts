// What every part generator returns, and the small helpers they share.
//
// A part is a shape with named edges. Curved parts have an outer edge and an inner
// edge, built directly: there is no centre line with a thickness, so the inner edge
// can be squarer, rounder or more tilted than the outer one.
//
// Every part type has a fixed list of named nodes (`arch.outer.apex`,
// `arch.inner.join`, ...). Every instance of the part has the same nodes in the same
// order, which is what lets hand edits (phase 4) and masters (phase 9) line up.

import { type Contour, type Pt, type Seg, type Shape, pt } from '../geometry.ts';
import type { PartType } from '../schema.ts';

export interface PNode {
  /** Name within the part: `outer.apex`, `inner.join`, `outer.topLeft`. */
  name: string;
  at: Pt;
  /** Handle of the curve arriving at this node. Absent for a straight arrival. */
  in?: Pt;
  /** Handle of the curve leaving this node. Absent for a straight departure. */
  out?: Pt;
  /** Sits inside another part of the letter, where it is never seen. Not shown or edited. */
  hidden?: boolean;
}

export interface Edge {
  name: 'outer' | 'inner';
  nodes: PNode[];
  /** A closed edge returns from its last node to its first. */
  closed: boolean;
}

export interface PartShape {
  type: PartType;
  /** Set when the part was cut for one letter: `c`, `e` (from the round), `r` (from the arch). */
  variant?: 'c' | 'e' | 'r';
  edges: Edge[];
  /** Closed contours ready to fill. Outer contours counter-clockwise, holes clockwise. */
  contours: Shape;
  /** Values clamped to keep the shape valid, in words. Empty when nothing was clamped. */
  limits: string[];
}

export const KAPPA = 0.5522847498; // handle length of a circular quarter, as a share of the radius

export const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));
export const rad = (deg: number) => (deg * Math.PI) / 180;

/** NaN and infinities become the fallback, so one bad input cannot poison a shape. */
export const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

/**
 * Tension to handle length. 0 is a circular quarter. 1 pushes the handles to 95% of
 * the way to the corner, which reads as a rounded rectangle. Outside 0 to 1 the
 * handles stop at 0.4 (pinched toward a diamond) and 1.0 (handles meet at the corner).
 */
export function tensionToKappa(tension: number): number {
  return clamp(KAPPA + (0.95 - KAPPA) * tension, 0.4, 1);
}

/** Segment between two neighbouring nodes of an edge. */
export function segBetween(a: PNode, b: PNode): Seg {
  if (!a.out && !b.in) return { kind: 'line', to: b.at };
  return { kind: 'cubic', c1: a.out ?? a.at, c2: b.in ?? b.at, to: b.at };
}

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** One closed contour through a run of nodes, closing with a straight line if needed. */
export function contourThrough(nodes: PNode[], closeWithCurve = false): Contour {
  const segs: Seg[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const seg = segBetween(nodes[i], nodes[i + 1]);
    if (seg.kind === 'line' && same(nodes[i].at, seg.to)) continue; // two nodes on one spot
    segs.push(seg);
  }
  const first = nodes[0], last = nodes[nodes.length - 1];
  if (closeWithCurve) segs.push(segBetween(last, first));
  else if (!same(last.at, first.at)) segs.push({ kind: 'line', to: first.at });
  return { start: first.at, segs };
}

/**
 * Support point of an elliptical pen: the point of the pen furthest in direction n.
 * The pen has half-width p along its own axis, which is rotated by `angle` from the
 * horizontal, and half-width q across it.
 *
 * Inner edges are found by carrying this pen around the outer edge: the inner point
 * that matches an outer point with outward normal n is `outer - support(n)`. With an
 * upright pen that gives the stem weight on the sides and the thin weight at the top
 * and bottom. Rotating the pen rotates the thin points, which is what stress is.
 */
export function penSupport(p: number, q: number, angle: number, nx: number, ny: number): Pt {
  const c = Math.cos(angle), s = Math.sin(angle);
  const m11 = p * p * c * c + q * q * s * s;
  const m12 = (p * p - q * q) * s * c;
  const m22 = p * p * s * s + q * q * c * c;
  const mx = m11 * nx + m12 * ny, my = m12 * nx + m22 * ny;
  const d = Math.sqrt(Math.max(nx * mx + ny * my, 1e-12));
  return pt(mx / d, my / d);
}

/**
 * Handles of a quarter curve between a side node (vertical tangent) and a cap node
 * (horizontal tangent). hSide and hCap are handle lengths as a share of the quarter's
 * height and width.
 */
export function quarterHandles(side: Pt, cap: Pt, hSide: number, hCap: number): { sideHandle: Pt; capHandle: Pt } {
  return {
    sideHandle: pt(side.x, side.y + (cap.y - side.y) * hSide),
    capHandle: pt(cap.x + (side.x - cap.x) * hCap, cap.y),
  };
}

/** Point a symmetric-parameter quarter passes through at its middle (t = 0.5). */
export function quarterMid(side: Pt, cap: Pt, hSide: number, hCap: number): Pt {
  return pt(cap.x + (side.x - cap.x) * (0.5 + 0.375 * hCap), side.y + (cap.y - side.y) * (0.5 + 0.375 * hSide));
}

/** Width of the pen measured along direction n: the stroke thickness it leaves there. */
export function penWidth(p: number, q: number, angle: number, nx: number, ny: number): number {
  const s = penSupport(p, q, angle, nx, ny);
  return s.x * nx + s.y * ny;
}

/**
 * Handle length (one value for both handles) that puts an inner quarter `thickness`
 * away from `outerMid`, the middle of the outer quarter. This is how the inner edge
 * is made to follow the outer: the stroke is as thick on the diagonal as the pen is
 * wide there, so it runs evenly from the side weight to the thin weight.
 *
 * `agreement` then pushes the result squarer (positive) or rounder (negative). A
 * squarer inner edge moves toward the outer one, and may use up to 45% of the stroke.
 */
export function fitQuarter(side: Pt, cap: Pt, outerMid: Pt, thickness: number, agreement: number): number {
  const a = side.x - cap.x, b = cap.y - side.y; // signed width and height of the quarter
  const len = Math.hypot(a, b);
  if (Math.abs(a) < 1e-9 || Math.abs(b) < 1e-9) return KAPPA;
  // Normal of the inner quarter at its middle, pointing outward.
  const nx = (Math.sign(a) * Math.abs(b)) / len, ny = (Math.sign(b) * Math.abs(a)) / len;
  const reach = (2 * Math.abs(a * b)) / len; // how far the middle moves along the normal per unit of f
  const f = ((outerMid.x - cap.x) * nx + (outerMid.y - side.y) * ny - thickness) / reach;
  const even = clamp(finite((f - 0.5) / 0.375, KAPPA), 0.25, MAX_HANDLE);
  if (agreement <= 0) {
    // Rounder: toward a plain ellipse, never past it toward a diamond.
    const roundest = Math.min(even, KAPPA * ROUNDEST);
    return even + (even - roundest) * Math.max(agreement, -1);
  }
  const room = (0.45 * thickness) / (0.375 * reach);
  return clamp(even + Math.min(agreement * AGREEMENT_RANGE, room), 0.25, MAX_HANDLE);
}

/** Longest inner handle. At 1 both handles meet at the corner and the curve pinches at its nodes. */
export const MAX_HANDLE = 0.94;
/** How far inside/outside agreement at 1 lengthens the inner handles. */
export const AGREEMENT_RANGE = 0.3;
/** Inner handle length at agreement -1, as a share of the circular handle length: a plain ellipse. */
export const ROUNDEST = 1;

/** Points along the curve between two nodes, the first node left out. */
export function sampleBetween(a: PNode, b: PNode, steps: number, into: Pt[]): void {
  const seg = segBetween(a, b);
  if (seg.kind === 'line') {
    into.push(seg.to);
    return;
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    into.push(pt(w0 * a.at.x + w1 * seg.c1.x + w2 * seg.c2.x + w3 * seg.to.x, w0 * a.at.y + w1 * seg.c1.y + w2 * seg.c2.y + w3 * seg.to.y));
  }
}

/** Points along a run of nodes. A closed run returns to its first node. */
export function sampleNodes(nodes: PNode[], closed: boolean, steps: number): Pt[] {
  const out: Pt[] = [nodes[0].at];
  for (let i = 0; i < nodes.length - 1; i++) sampleBetween(nodes[i], nodes[i + 1], steps, out);
  if (closed) sampleBetween(nodes[nodes.length - 1], nodes[0], steps, out);
  return out;
}

/** Smallest distance from the points of one sampled curve to another sampled curve. */
export function clearance(from: Pt[], to: Pt[]): number {
  let min = Infinity;
  for (const p of from) {
    for (let i = 0; i < to.length - 1; i++) {
      const a = to[i], b = to[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
      const ex = p.x - (a.x + t * dx), ey = p.y - (a.y + t * dy);
      const d2 = ex * ex + ey * ey;
      if (d2 < min) min = d2;
    }
  }
  return Math.sqrt(min);
}

/** Thinnest place between two sampled edges, measured from the points of each to the other. */
export function thickness(a: Pt[], b: Pt[]): number {
  return Math.min(clearance(a, b), clearance(b, a));
}

/** True when a point is inside a closed polyline (even-odd, which is enough for a simple outline). */
export function insidePolyline(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1];
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

/**
 * Contours from edges, after the nodes have been moved by hand edits: a part whose
 * edges are all closed (stem, round, crossbar) has one contour per edge; a part with
 * open edges (arch, clipped parts) is one contour running through all of them.
 */
export function contoursOf(edges: Edge[]): Shape {
  if (edges.every((e) => e.closed)) return edges.map((e) => contourThrough(e.nodes, true));
  return [contourThrough(edges.flatMap((e) => e.nodes))];
}
