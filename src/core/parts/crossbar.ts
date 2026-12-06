// Crossbar: a horizontal bar. Designed on the e, inherited by f and t (phase 5).
//
// Phase 3 needs it for the e, so the generator arrives here, ahead of the other phase 5
// parts. It is a plain rectangle; overhang and angled ends come with f and t.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, contourThrough, finite } from './types.ts';

export interface CrossbarInput {
  /** Left and right ends. */
  x0: number;
  x1: number;
  /** Height of the bar's middle. */
  y: number;
  /** Thickness. */
  weight: number;
}

export const CROSSBAR_NODES = ['outer.bottomLeft', 'outer.bottomRight', 'outer.topRight', 'outer.topLeft'] as const;

export const MIN_BAR = 2;

export function crossbar(input: CrossbarInput): PartShape {
  const limits: string[] = [];
  const x0 = finite(input.x0, 0);
  let x1 = finite(input.x1, x0 + 200);
  if (x1 < x0 + MIN_BAR) {
    x1 = x0 + MIN_BAR;
    limits.push(`bar lengthened to ${MIN_BAR} units`);
  }
  let w = finite(input.weight, 70);
  if (w < MIN_BAR) {
    w = MIN_BAR;
    limits.push(`bar weight raised to ${MIN_BAR} units`);
  }
  const y = finite(input.y, 250);
  const nodes: PNode[] = [
    { name: CROSSBAR_NODES[0], at: pt(x0, y - w / 2) },
    { name: CROSSBAR_NODES[1], at: pt(x1, y - w / 2) },
    { name: CROSSBAR_NODES[2], at: pt(x1, y + w / 2) },
    { name: CROSSBAR_NODES[3], at: pt(x0, y + w / 2) },
  ];
  return { type: 'crossbar', edges: [{ name: 'outer', nodes, closed: true }], contours: [contourThrough(nodes)], limits };
}
