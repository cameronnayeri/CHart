// Arch: the curve that leaves a stem and lands on a second stem. Designed on the n.
//
// The part is drawn in the frame of the stem it leaves: x = 0 is that stem's left
// edge. It includes the stem it lands on, down to the baseline.
//
//   landing side   A quarter curve, like the top right of an o. The inner edge is the
//                  outer edge moved inward by the pen (see penSupport), so the stroke
//                  runs evenly from the landing stem weight to the thin weight at the top.
//   branch side    Outer and inner edges are each the top of an oval that the stem cuts
//                  off. Join depth sets where the inner edge meets the stem. Join
//                  thinning sets how thick the stroke is there, which places the outer edge.
//
// Both edges run a short way into the stem and are closed there, out of sight, so the
// arch and the stem overlap cleanly when they are merged.

import { type Pt, pt } from '../geometry.ts';
import {
  type PartShape, type PNode, KAPPA, clamp, contourThrough, finite, fitQuarter, penSupport, penWidth,
  quarterHandles, quarterMid, rad, sampleNodes, tensionToKappa, thickness,
} from './types.ts';

export interface ArchInput {
  xHeight: number;
  overshoot: number;
  /** Weight of the stem the arch leaves. */
  stem: number;
  /** Height of that stem's right corner. The outer edge never joins above it. */
  stemTop: number;
  /** White under the arch, between the two stems. */
  counter: number;
  /** Weight of the stem the arch lands on. */
  landing: number;
  /** Stroke thickness at the top of the arch. */
  thin: number;
  /** How far down the landing stem the curve starts, as a share of the x-height. */
  shoulder: number;
  /** Where the top sits across the counter. 0 is the middle. */
  apexShift: number;
  tension: number;
  agreement: number;
  /** Degrees. */
  stress: number;
  /** Share of the x-height. */
  joinDepth: number;
  /** 0 keeps the thin weight at the join, 1 thins to the minimum. */
  joinThinning: number;
}

export const ARCH_NODES = [
  'outer.foot', 'outer.shoulder', 'outer.apex', 'outer.join', 'outer.tail',
  'inner.tail', 'inner.join', 'inner.apex', 'inner.shoulder', 'inner.foot',
] as const;

/** Shortest the join may be, measured up the stem edge. */
export const MIN_JOIN = 2;
/** Thinnest any stroke of the arch may be. */
export const MIN_WEIGHT = 2;
/** Thickness below which an arch is rebuilt with gentler settings. */
const SOUND = 1.5;

interface Branch {
  apexHandle?: Pt;
  joinHandle?: Pt;
  /** Direction the curve leaves the stem, from the horizontal, in radians. */
  angle: number;
}

/**
 * The curve from the top of an oval, leftward and down to where the stem cuts it.
 * radiusY is the oval's vertical radius. If the join is lower than the oval's middle
 * the oval is stretched to reach it, and the curve arrives tangent to the stem.
 * tau scales the handles: 1 is a true elliptical arc, more is squarer.
 */
function branch(apex: Pt, join: Pt, radiusY: number, tau: number): Branch {
  const u = apex.x - join.x;
  const drop = apex.y - join.y;
  if (drop < 1e-6 || u < 1e-6) return { angle: 0 }; // level with the top: a straight line
  let b = radiusY, sin = 0, cos = 1;
  if (drop >= b) b = drop;
  else {
    sin = 1 - drop / b;
    cos = Math.sqrt(1 - sin * sin);
  }
  const a = u / cos;
  const sweep = Math.acos(sin);
  let kk = (4 / 3) * Math.tan(sweep / 4) * tau;
  // Keep the handles from passing each other, so the curve has no bump between its nodes.
  kk = Math.min(kk, (0.98 * u) / (a * (1 + sin)), (0.98 * drop) / (b * cos));
  return {
    apexHandle: pt(apex.x - kk * a, apex.y),
    joinHandle: pt(join.x + kk * a * sin, join.y + kk * b * cos),
    angle: Math.atan2(b * cos * cos, u * sin),
  };
}

/** Height of a sampled edge at x. The edge runs right to left with x never increasing. */
function heightAt(line: Pt[], x: number): number {
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    if (x <= a.x && x >= b.x) {
      const t = a.x - b.x < 1e-9 ? 0 : (a.x - x) / (a.x - b.x);
      return a.y + (b.y - a.y) * t;
    }
  }
  return x > line[0].x ? line[0].y : line[line.length - 1].y;
}

interface Attempt {
  outer: PNode[];
  inner: PNode[];
  sound: boolean;
  notes: string[];
}

export function arch(input: ArchInput): PartShape {
  const limits: string[] = [];
  const note = (changed: boolean, text: string) => {
    if (changed) limits.push(text);
  };

  const X = Math.max(finite(input.xHeight, 500), 100);
  note(X !== input.xHeight, 'x-height raised to 100 units');
  const os = clamp(finite(input.overshoot, 0), 0, X * 0.25);
  const top = X + os;
  const S = Math.max(finite(input.stem, 80), MIN_WEIGHT);
  const C = Math.max(finite(input.counter, 280), 4);
  const Sl = Math.max(finite(input.landing, 80), MIN_WEIGHT);
  note(C !== input.counter, 'counter raised to 4 units');
  note(Sl !== input.landing, `landing stem raised to ${MIN_WEIGHT} units`);
  const W = S + C + Sl;
  const stemTop = clamp(finite(input.stemTop, X), X * 0.3, X);

  const H = clamp(finite(input.thin, 70), MIN_WEIGHT, top * 0.5);
  note(H !== input.thin, `top of the arch held between ${MIN_WEIGHT} units and half the height`);
  const ry = clamp(finite(input.shoulder, 0.42) * X, H * 1.25 + 4, top);
  note(Math.abs(ry - input.shoulder * X) > 1e-9, 'shoulder held between the stroke weight and the baseline');
  const frac = clamp(0.5 + finite(input.apexShift, 0), 0.12, 0.88);
  note(Math.abs(frac - (0.5 + input.apexShift)) > 1e-9, 'apex held inside the counter');
  const thinning = clamp(finite(input.joinThinning, 0.4), -0.5, 1);
  note(thinning !== input.joinThinning, 'join thinning held between -0.5 and 1');
  const wantJoin = X * (1 - finite(input.joinDepth, 0.24));

  const k = tensionToKappa(finite(input.tension, 0));
  const tauOuter = k / KAPPA;
  const oShoulder = pt(W, top - ry);
  const oApex = pt(S + C * frac, top);
  const oQuarter = quarterHandles(oShoulder, oApex, k, k);
  const mid = quarterMid(oShoulder, oApex, k, k);
  const qw = oShoulder.x - oApex.x, qh = oApex.y - oShoulder.y, qlen = Math.hypot(qw, qh);
  const nx = qh / qlen, ny = qw / qlen;

  /** The whole arch for one pen angle and one agreement, and whether the result is sound. */
  const attempt = (angle: number, agreement: number): Attempt => {
    const notes: string[] = [];

    // ---------- landing side ----------
    const up = penSupport(Sl, H, angle, 0, 1);
    const out = penSupport(Sl, H, angle, 1, 0);
    // The landing stem keeps its weight whatever the pen angle, so only the height moves.
    const iShoulder = pt(S + C, Math.max(oShoulder.y - out.y, 0));
    const iApex = pt(oApex.x - up.x, top - up.y);
    const ordered = iShoulder.x - iApex.x >= C * 0.08 && iApex.x - S >= C * 0.08 && iApex.y - iShoulder.y >= 2;
    const fit = fitQuarter(iShoulder, iApex, mid, penWidth(Sl, H, angle, nx, ny), agreement);
    const iQuarter = quarterHandles(iShoulder, iApex, fit, fit);

    // ---------- branch side ----------
    const bi = Math.max(iApex.y - iShoulder.y, 1); // vertical radius of the oval the inner edge follows
    const yji = clamp(wantJoin, X * 0.05, Math.min(iShoulder.y + bi * 0.94, stemTop - MIN_JOIN));
    if (Math.abs(yji - wantJoin) > 1e-9) notes.push('join held between the top of the counter and the foot of the stem');
    let iJoin = pt(S, yji);
    let tauInner = tauOuter * (1 + 0.35 * agreement);
    let iBranch = branch(iApex, iJoin, bi, tauInner);

    // Thickness at the join is asked for across the stroke. Up the stem edge it is longer.
    const across = Math.max(H * (1 - thinning), MIN_WEIGHT);
    const wantOuter = yji + across / Math.max(Math.cos(iBranch.angle), 0.05);
    let yjo = clamp(wantOuter, yji + MIN_JOIN, stemTop);
    if (Math.abs(yjo - wantOuter) > 1e-9) notes.push('join thinned so the arch leaves the stem below its top');
    let oJoin = pt(S, yjo);
    let oBranch = branch(oApex, oJoin, ry, tauOuter);

    const branchLine = (apex: Pt, join: Pt, br: Branch) =>
      sampleNodes([{ name: '', at: apex, out: br.apexHandle }, { name: '', at: join, in: br.joinHandle }], false, 14);

    // The stroke must keep a minimum thickness from the join to the top. If it does not,
    // relax the inner edge to a plain arc, then thicken the join: first by raising the
    // outer edge as far as the top of the stem, then by lowering the inner edge.
    // Steep joins need this most: two near-vertical edges can be far apart up the stem
    // and still almost touch across the stroke.
    const floor = Math.min(MIN_WEIGHT, H * 0.9);
    for (let i = 0; i < 16; i++) {
      const gap = thickness(branchLine(iApex, iJoin, iBranch), branchLine(oApex, oJoin, oBranch));
      if (gap >= floor) break;
      if (tauInner > tauOuter) {
        tauInner = tauOuter;
        iBranch = branch(iApex, iJoin, bi, tauInner);
      } else if (yjo < stemTop - 1e-9) {
        yjo = Math.min(yjo + Math.max((stemTop - yjo) * 0.5, 2), stemTop);
        oJoin = pt(S, yjo);
        oBranch = branch(oApex, oJoin, ry, tauOuter);
      } else if (iJoin.y > X * 0.05 + 1e-9) {
        iJoin = pt(S, Math.max(iJoin.y - Math.max((yjo - iJoin.y) * 0.5, 2), X * 0.05));
        iBranch = branch(iApex, iJoin, bi, tauInner);
      } else break;
      if (i === 0) notes.push('join thickened to keep the stroke above the minimum');
    }

    // ---------- out of sight, inside the stem ----------
    const run = Math.min(S / 2, 40);
    const steep = clamp(Math.min(Math.tan(oBranch.angle), Math.tan(iBranch.angle)), 0.6, 3.7);
    const fall = Math.min(run * steep, iJoin.y);

    const outer: PNode[] = [
      { name: ARCH_NODES[0], at: pt(W, 0) },
      { name: ARCH_NODES[1], at: oShoulder, out: oQuarter.sideHandle },
      { name: ARCH_NODES[2], at: oApex, in: oQuarter.capHandle, out: oBranch.apexHandle },
      { name: ARCH_NODES[3], at: oJoin, in: oBranch.joinHandle },
      { name: ARCH_NODES[4], at: pt(S - run, yjo - fall), hidden: true },
    ];
    const inner: PNode[] = [
      { name: ARCH_NODES[5], at: pt(S - run, iJoin.y - fall), hidden: true },
      { name: ARCH_NODES[6], at: iJoin, out: iBranch.joinHandle },
      { name: ARCH_NODES[7], at: iApex, in: iBranch.apexHandle, out: iQuarter.capHandle },
      { name: ARCH_NODES[8], at: iShoulder, in: iQuarter.sideHandle },
      { name: ARCH_NODES[9], at: pt(S + C, 0) },
    ];

    return { outer, inner, sound: ordered && isSound(outer, inner), notes };
  };

  /** The inner edge stays under the outer one, and the stroke keeps a minimum thickness all the way round. */
  const isSound = (outer: PNode[], inner: PNode[], steps = 14, min = SOUND): boolean => {
    const oLine = sampleNodes(outer.slice(1, 4), false, steps); // shoulder, apex, join
    const iLine = sampleNodes(inner.slice(1, 4), false, steps); // join, apex, shoulder
    return iLine.every((p) => heightAt(oLine, p.x) > p.y) && thickness(iLine, oLine) >= min;
  };

  // A tilted pen can push the inner edge through the outer one when the contrast is high
  // or the arch is tight. The tilt is halved until the arch is sound, and after that the
  // inner edge gives up its squareness.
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
  let result = attempt(plan[0][0], plan[0][1]);
  for (let i = 1; i < plan.length && !result.sound; i++) {
    if (plan[i][0] === plan[i - 1][0] && plan[i][1] === plan[i - 1][1]) continue;
    result = attempt(plan[i][0], plan[i][1]);
    if (!result.notes.includes(plan[i][2])) result.notes.push(plan[i][2]);
  }
  limits.push(...result.notes);
  if (!result.sound) {
    // Inputs far outside any design. Press the inner edge toward the baseline until the
    // stroke is whole: the counter gets shorter, the outer shape is untouched.
    limits.push('counter lowered to keep the stroke whole');
    const press = (p: Pt | undefined, f: number) => (p ? pt(p.x, p.y * f) : p);
    let inner = result.inner;
    for (let i = 0; i < 40 && !isSound(result.outer, inner, 40, MIN_WEIGHT); i++) {
      inner = inner.map((n) => ({ ...n, at: press(n.at, 0.85)!, in: press(n.in, 0.85), out: press(n.out, 0.85) }));
    }
    result = { ...result, inner };
  }

  return {
    type: 'arch',
    edges: [
      { name: 'outer', nodes: result.outer, closed: false },
      { name: 'inner', nodes: result.inner, closed: false },
    ],
    contours: [contourThrough([...result.outer, ...result.inner])],
    limits,
  };
}
