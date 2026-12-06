// Round: a closed oval with an outer and an inner edge. Designed on the o.
//
// The outer edge is four quarters with nodes at the extremes. The inner edge is found
// by carrying an elliptical pen around the outer edge (see penSupport): the side
// weight on the sides, the thin weight at top and bottom, and an even stroke between.
// Stress rotates the pen. Inside/outside agreement then makes the inner edge squarer
// or rounder than that even-stroke result.

import { type Pt, pt } from '../geometry.ts';
import {
  type PartShape, type PNode, clamp, contourThrough, finite, fitQuarter, insidePolyline, penSupport,
  penWidth, quarterHandles, quarterMid, rad, sampleNodes, tensionToKappa, thickness,
} from './types.ts';

export interface RoundInput {
  xHeight: number;
  overshoot: number;
  /** White inside at its widest. */
  counter: number;
  /** Stroke thickness on the sides. */
  side: number;
  /** Stroke thickness at top and bottom. */
  thin: number;
  tension: number;
  agreement: number;
  /** Degrees. */
  stress: number;
  bias: number;
}

/** Thinnest any stroke of the round may be. */
export const MIN_WEIGHT = 2;
/** Thickness below which the inner edge is rebuilt with gentler settings. */
const SOUND = 1.5;

export const ROUND_NODES = [
  'outer.right', 'outer.top', 'outer.left', 'outer.bottom',
  'inner.right', 'inner.bottom', 'inner.left', 'inner.top',
] as const;

export function round(input: RoundInput): PartShape {
  const limits: string[] = [];
  const note = (changed: boolean, text: string) => {
    if (changed) limits.push(text);
  };

  const X = Math.max(finite(input.xHeight, 500), 100);
  note(X !== input.xHeight, 'x-height raised to 100 units');
  const os = clamp(finite(input.overshoot, 0), 0, X * 0.25);
  const top = X + os, bottom = -os, h = top - bottom;
  const side = Math.max(finite(input.side, 80), MIN_WEIGHT);
  const counter = Math.max(finite(input.counter, 300), 4);
  note(side !== input.side, `side weight raised to ${MIN_WEIGHT} units`);
  note(counter !== input.counter, 'counter raised to 4 units');
  const width = counter + 2 * side;
  const cx = width / 2;

  const bias = clamp(finite(input.bias, 0), -0.6, 0.6);
  note(bias !== input.bias, 'top/bottom bias held at 0.6');
  const ySide = bottom + h * (0.5 - 0.25 * bias);
  // The thin strokes never take more than 60% of the space between a cap and the widest point.
  const thinIn = Math.max(finite(input.thin, 70), MIN_WEIGHT);
  const thinTop = clamp(thinIn * (1 - 0.5 * bias), MIN_WEIGHT, (top - ySide) * 0.6);
  const thinBottom = clamp(thinIn * (1 + 0.5 * bias), MIN_WEIGHT, (ySide - bottom) * 0.6);
  note(
    thinIn !== input.thin || thinTop < thinIn * (1 - 0.5 * bias) - 1e-9 || thinBottom < thinIn * (1 + 0.5 * bias) - 1e-9,
    'thin strokes held so the counter stays open',
  );
  const thinMid = (thinTop + thinBottom) / 2;

  const k = tensionToKappa(finite(input.tension, 0));
  const R = pt(width, ySide), T = pt(cx, top), L = pt(0, ySide), B = pt(cx, bottom);

  const oTR = quarterHandles(R, T, k, k), oTL = quarterHandles(L, T, k, k);
  const oBL = quarterHandles(L, B, k, k), oBR = quarterHandles(R, B, k, k);
  const outer: PNode[] = [
    { name: ROUND_NODES[0], at: R, in: oBR.sideHandle, out: oTR.sideHandle },
    { name: ROUND_NODES[1], at: T, in: oTR.capHandle, out: oTL.capHandle },
    { name: ROUND_NODES[2], at: L, in: oTL.sideHandle, out: oBL.sideHandle },
    { name: ROUND_NODES[3], at: B, in: oBL.capHandle, out: oBR.capHandle },
  ];
  const outerLine = sampleNodes(outer, true, 16);

  /** The inner edge for one pen angle and one agreement, or null when it is not sound. */
  const innerFor = (angle: number, agreement: number): PNode[] | null => {
    // Inner extremes: each outer extreme moved inward by the pen.
    const up = penSupport(side, thinTop, angle, 0, 1);
    const down = penSupport(side, thinBottom, angle, 0, 1);
    const out = penSupport(side, thinMid, angle, 1, 0);
    const iT = pt(T.x - up.x, T.y - up.y), iB = pt(B.x + down.x, B.y + down.y);
    const iR = pt(R.x - out.x, R.y - out.y), iL = pt(L.x + out.x, L.y + out.y);
    const gapX = Math.min(iR.x - iT.x, iT.x - iL.x, iR.x - iB.x, iB.x - iL.x);
    const gapY = Math.min(iT.y - iR.y, iT.y - iL.y, iR.y - iB.y, iL.y - iB.y);
    if (gapX < 1 || gapY < 1) return null;

    // One quarter at a time: the inner handles are fitted so the stroke on the diagonal
    // is as thick as the pen is wide there.
    const quarter = (oSide: Pt, oCap: Pt, iSide: Pt, iCap: Pt, thin: number) => {
      const mid = quarterMid(oSide, oCap, k, k);
      const w = oSide.x - oCap.x, hgt = oCap.y - oSide.y;
      const len = Math.hypot(w, hgt);
      const nx = (Math.sign(w) * Math.abs(hgt)) / len, ny = (Math.sign(hgt) * Math.abs(w)) / len;
      const fit = fitQuarter(iSide, iCap, mid, penWidth(side, thin, angle, nx, ny), agreement);
      return quarterHandles(iSide, iCap, fit, fit);
    };
    const TR = quarter(R, T, iR, iT, thinTop), TL = quarter(L, T, iL, iT, thinTop);
    const BL = quarter(L, B, iL, iB, thinBottom), BR = quarter(R, B, iR, iB, thinBottom);
    // The counter is a hole, so it runs clockwise.
    const nodes: PNode[] = [
      { name: ROUND_NODES[4], at: iR, in: TR.sideHandle, out: BR.sideHandle },
      { name: ROUND_NODES[5], at: iB, in: BR.capHandle, out: BL.capHandle },
      { name: ROUND_NODES[6], at: iL, in: BL.sideHandle, out: TL.sideHandle },
      { name: ROUND_NODES[7], at: iT, in: TL.capHandle, out: TR.capHandle },
    ];
    const line = sampleNodes(nodes, true, 10);
    if (line.some((p) => !insidePolyline(p, outerLine))) return null;
    if (thickness(line, outerLine) < SOUND) return null;
    return nodes;
  };

  // A tilted pen in a narrow or high-contrast round can push the inner edge through the
  // outer one. The tilt is halved until the shape is sound, and after that the inner
  // edge gives up its squareness. An upright pen and a plain curve always fit.
  const stressIn = clamp(finite(input.stress, 0), -45, 45);
  note(stressIn !== input.stress, 'stress angle held at 45 degrees');
  const agreementIn = clamp(finite(input.agreement, 0), -2, 2);
  const a0 = rad(stressIn);
  const plan: [number, number, string][] = [
    [a0, agreementIn, ''],
    [a0 / 2, agreementIn, 'stress angle reduced to fit the shape'],
    [a0 / 4, agreementIn, 'stress angle reduced to fit the shape'],
    [0, agreementIn, 'stress angle reduced to fit the shape'],
    [0, Math.min(agreementIn, 0), 'inner edge held to an even stroke'],
    [0, -1, 'inner edge held to a plain curve'],
  ];
  let inner: PNode[] | null = null;
  for (let i = 0; i < plan.length && !inner; i++) {
    if (i > 0 && plan[i][0] === plan[i - 1][0] && plan[i][1] === plan[i - 1][1]) continue;
    inner = innerFor(plan[i][0], plan[i][1]);
    if (inner && plan[i][2]) limits.push(plan[i][2]);
  }
  if (!inner) {
    // Inputs far outside any design. A smaller copy of the outer edge, shrunk toward its
    // own middle, is always inside it with at least the thinner weight to spare.
    limits.push('inner edge drawn as a smaller copy of the outer edge');
    const scale = 1 - Math.max(side / cx, thinTop / (top - ySide), thinBottom / (ySide - bottom));
    const sh = (p: Pt) => pt(cx + (p.x - cx) * scale, ySide + (p.y - ySide) * scale);
    const copy = (name: string, n: PNode, flip: boolean): PNode => ({ name, at: sh(n.at), in: sh(flip ? n.out! : n.in!), out: sh(flip ? n.in! : n.out!) });
    inner = [copy(ROUND_NODES[4], outer[0], true), copy(ROUND_NODES[5], outer[3], true), copy(ROUND_NODES[6], outer[2], true), copy(ROUND_NODES[7], outer[1], true)];
  }

  return {
    type: 'round',
    edges: [
      { name: 'outer', nodes: outer, closed: true },
      { name: 'inner', nodes: inner, closed: true },
    ],
    contours: [contourThrough(outer, true), contourThrough(inner, true)],
    limits,
  };
}
