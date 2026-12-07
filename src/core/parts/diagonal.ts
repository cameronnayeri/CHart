// Diagonal: a straight stroke at an angle, cut level at both ends. Designed on the v,
// inherited by w, x, y, z and k. Letters put several together; where two meet at a
// vertex, the stroke can thin toward it (vertex thinning) so the join does not clot.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, contourThrough, finite } from './types.ts';

export interface DiagonalInput {
  /** Middle of the stroke at its bottom and top. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Thickness across the stroke at the bottom and the top. */
  weightBottom: number;
  weightTop: number;
}

export const DIAGONAL_NODES = ['outer.bottomLeft', 'outer.bottomRight', 'outer.topRight', 'outer.topLeft'] as const;

export const MIN_DIAGONAL = 2;

export function diagonal(input: DiagonalInput): PartShape {
  const limits: string[] = [];
  const x0 = finite(input.x0, 0), x1 = finite(input.x1, 200);
  const y0 = finite(input.y0, 0);
  let y1 = finite(input.y1, 500);
  if (y1 < y0 + 4) {
    y1 = y0 + 4;
    limits.push('stroke lengthened to 4 units');
  }
  const len = Math.hypot(x1 - x0, y1 - y0);
  // Never flatter than about 80 degrees from upright, so a level cut stays a cut.
  const cos = Math.max((y1 - y0) / len, 0.17);
  const wb = Math.max(finite(input.weightBottom, 80), MIN_DIAGONAL), wt = Math.max(finite(input.weightTop, 80), MIN_DIAGONAL);
  if (wb !== input.weightBottom || wt !== input.weightTop) limits.push(`stroke weight raised to ${MIN_DIAGONAL} units`);
  const hb = wb / cos / 2, ht = wt / cos / 2;
  const nodes: PNode[] = [
    { name: DIAGONAL_NODES[0], at: pt(x0 - hb, y0) },
    { name: DIAGONAL_NODES[1], at: pt(x0 + hb, y0) },
    { name: DIAGONAL_NODES[2], at: pt(x1 + ht, y1) },
    { name: DIAGONAL_NODES[3], at: pt(x1 - ht, y1) },
  ];
  return { type: 'diagonal', edges: [{ name: 'outer', nodes, closed: true }], contours: [contourThrough(nodes)], limits };
}
