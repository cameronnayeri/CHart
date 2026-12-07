// Dot: the tittle of i and j. Round, square, or anything between.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, KAPPA, clamp, contourThrough, finite } from './types.ts';

export interface DotInput {
  /** Middle of the dot, and its bottom. */
  cx: number;
  y: number;
  size: number;
  /** 1 is a circle, 0 a square with softened corners. */
  roundness: number;
}

export const DOT_NODES = ['outer.right', 'outer.top', 'outer.left', 'outer.bottom'] as const;

export function dot(input: DotInput): PartShape {
  const limits: string[] = [];
  let size = finite(input.size, 90);
  if (size < 4) {
    size = 4;
    limits.push('dot raised to 4 units');
  }
  const r = size / 2, cx = finite(input.cx, 0), cy = finite(input.y, 600) + r;
  const roundness = clamp(finite(input.roundness, 1), 0, 1);
  const k = (KAPPA + (0.94 - KAPPA) * (1 - roundness)) * r;
  const nodes: PNode[] = [
    { name: DOT_NODES[0], at: pt(cx + r, cy), in: pt(cx + r, cy - k), out: pt(cx + r, cy + k) },
    { name: DOT_NODES[1], at: pt(cx, cy + r), in: pt(cx + k, cy + r), out: pt(cx - k, cy + r) },
    { name: DOT_NODES[2], at: pt(cx - r, cy), in: pt(cx - r, cy + k), out: pt(cx - r, cy - k) },
    { name: DOT_NODES[3], at: pt(cx, cy - r), in: pt(cx - k, cy - r), out: pt(cx + k, cy - r) },
  ];
  return { type: 'dot', edges: [{ name: 'outer', nodes, closed: true }], contours: [contourThrough(nodes, true)], limits };
}
