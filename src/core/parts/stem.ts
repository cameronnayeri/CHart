// Stem: a vertical stroke between two metric lines.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, clamp, contourThrough, finite, rad } from './types.ts';

export interface StemInput {
  /** Thickness in font units. */
  weight: number;
  bottom: number;
  top: number;
  /** Degrees. Positive lowers the top left corner, negative lowers the top right. */
  topCut: number;
}

export const STEM_NODES = ['outer.bottomLeft', 'outer.bottomRight', 'outer.topRight', 'outer.topLeft'] as const;

export const MIN_STEM = 2;

export function stem(input: StemInput): PartShape {
  const limits: string[] = [];
  const bottom = finite(input.bottom, 0);
  let top = finite(input.top, bottom + 500);
  if (top < bottom + 2) {
    top = bottom + 2;
    limits.push('stem height raised to 2 units');
  }
  let weight = finite(input.weight, 80);
  if (weight < MIN_STEM) {
    weight = MIN_STEM;
    limits.push(`stem weight raised to ${MIN_STEM} units`);
  }
  const cut = clamp(finite(input.topCut, 0), -30, 30);
  if (cut !== finite(input.topCut, 0)) limits.push('top cut held at 30 degrees');
  // The cut never takes more than half the height, so a heavy stem keeps its body.
  const drop = Math.min(Math.tan(rad(Math.abs(cut))) * weight, (top - bottom) / 2);
  const topLeft = cut > 0 ? top - drop : top;
  const topRight = cut < 0 ? top - drop : top;

  const nodes: PNode[] = [
    { name: STEM_NODES[0], at: pt(0, bottom) },
    { name: STEM_NODES[1], at: pt(weight, bottom) },
    { name: STEM_NODES[2], at: pt(weight, topRight) },
    { name: STEM_NODES[3], at: pt(0, topLeft) },
  ];
  return { type: 'stem', edges: [{ name: 'outer', nodes, closed: true }], contours: [contourThrough(nodes)], limits };
}
