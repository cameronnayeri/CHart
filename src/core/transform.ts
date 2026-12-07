// Placing a part in a letter: move, mirror and turn (PLAN.md, "How a letter uses a part").
//
// Each transform maps every point of the part (nodes, handles, contours) and keeps the
// part's fixed node list. Turning 180 degrees keeps the direction of every contour.
// Mirroring flips it, so contours are reversed to stay counter-clockwise outside and
// clockwise inside. Edges keep their node order (and so their names in order): an edge
// is drawn node to node with each node's own handles, so it needs no reversing.
// Resizing is never done here: sizes come from parameters, so stems keep their weight.

import { type Pt, pt, mapPoints, reverse } from './geometry.ts';
import type { PartShape, PNode } from './parts/index.ts';

function mapPart(shape: PartShape, f: (p: Pt) => Pt): PartShape {
  const m = <T extends Pt | undefined>(p: T): T => (p ? (f(p) as T) : p);
  const node = (n: PNode): PNode => ({ ...n, at: f(n.at), in: m(n.in), out: m(n.out) });
  return {
    ...shape,
    edges: shape.edges.map((e) => ({ ...e, nodes: e.nodes.map(node) })),
    contours: shape.contours.map((c) => mapPoints(c, f)),
  };
}

/** The same part, dx units to the right. */
export function movePart(shape: PartShape, dx: number, dy = 0): PartShape {
  if (dx === 0 && dy === 0) return shape;
  return mapPart(shape, (p) => pt(p.x + dx, p.y + dy));
}

/** The part turned 180 degrees about (cx, cy). */
export function rotatePart(shape: PartShape, cx: number, cy: number): PartShape {
  return mapPart(shape, (p) => pt(2 * cx - p.x, 2 * cy - p.y));
}

/** The part mirrored left to right about the vertical line x = axis. */
export function mirrorPart(shape: PartShape, axis: number): PartShape {
  const flipped = mapPart(shape, (p) => pt(2 * axis - p.x, p.y));
  return { ...flipped, contours: flipped.contours.map(reverse) };
}

/** The part turned upside down about the horizontal line y = axis. */
export function flipPartY(shape: PartShape, axis: number): PartShape {
  const flipped = mapPart(shape, (p) => pt(p.x, 2 * axis - p.y));
  return { ...flipped, contours: flipped.contours.map(reverse) };
}

/**
 * The part turned a quarter clockwise about the origin: (x, y) becomes (y, -x). A quarter
 * turn keeps horizontal and vertical handles horizontal and vertical, so nodes stay at
 * extremes, and keeps the direction of every contour. Used for the bottom of the U.
 */
export function turnPart(shape: PartShape): PartShape {
  return mapPart(shape, (p) => pt(p.y, -p.x));
}
