// Hook: a stroke that leaves the end of a stem and curls sideways to a cut terminal.
// Designed on the j, inherited by f, t, g, the double-storey a and the tailed l.
//
// Drawn in its own frame as it sits on top of a stem, curling right (the f's hook):
//
//                 apex
//            .-----------.
//          /    .-----.    \        the outer edge leaves the stem's left edge at the
//         |   /         \   |       bottom of the frame (y = 0) and rounds over to the
//         |  |           |__|       terminal; the inner edge leaves the stem's right
//   join  |  |  stem         \      edge lower down, at the inner join, so the corner
//   (0,0) |  |                      inside the hook is round too.
//
// The frame's top line (y = depth) is the line the hook sits on (ascender, x-height,
// baseline or descender), and assemble.ts flips it for hooks at the bottom of a stem.
// The stem's own end is placed at the outer join, so the stem's square corner is
// always inside the hook.
//
// Node names are the r's (an arch cut with a terminal), so editing, frames and the
// overlay treat both alike. The tails are hidden inside the stem.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, contourThrough, finite, clamp, rad, tensionToKappa, sampleNodes, thickness } from './types.ts';
import type { Pt } from '../geometry.ts';
import { ARCH_R_NODES } from './clip.ts';

export interface HookInput {
  /** How far the outer edge runs along the stem from the line before it leaves it. */
  depth: number;
  overshoot: number;
  /** Weight of the stem the hook leaves. */
  stem: number;
  /** How far the terminal's outer edge reaches past the stem's far edge. */
  reach: number;
  /** Stroke thickness at the apex. */
  thin: number;
  tension: number;
  /** The inner corner's height, as a share of the depth. */
  join: number;
  /** Where the terminal is cut: 0 level with the inside of the apex, 1 level with the outer join. */
  terminalReach: number;
  /** Tilt of the cut. 0 is level; positive lowers the inner end, so the cut faces out and away from the line. */
  terminalAngle: number;
}

/** Thinnest stroke a hook is drawn with. */
const MIN = 6;

/** True when a closed polyline crosses itself. Neighbouring segments are skipped. */
function crossesItself(poly: Pt[]): boolean {
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const n = poly.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = poly[i], b = poly[i + 1], c = poly[j], e = poly[j + 1];
      if (cross(a, b, c) * cross(a, b, e) < -1e-9 && cross(c, e, a) * cross(c, e, b) < -1e-9) return true;
    }
  }
  return false;
}

export function hook(input: HookInput): PartShape {
  const limits: string[] = [];
  const note = (held: boolean, text: string) => {
    if (held && !limits.includes(text)) limits.push(text);
  };
  const S = Math.max(finite(input.stem, 84), MIN);
  note(S !== input.stem, `stem raised to ${MIN} units`);
  const D = Math.max(finite(input.depth, 110), 3 * MIN);
  note(D !== input.depth, `depth raised to ${3 * MIN} units`);
  const os = clamp(finite(input.overshoot, 0), 0, D * 0.5);
  const yA = D + os;
  // The stroke at the apex, held so the inside of the apex stays above the outer join.
  const Hin = Math.max(finite(input.thin, 70), MIN);
  const H = Math.min(Hin, yA - MIN * 2);
  note(Hin !== input.thin || H !== Hin, 'stroke at the apex held inside the depth');
  const yAi = yA - H;

  // The terminal: its width across is between the apex stroke and the stem.
  const w = Math.max((S + H) / 2, MIN);
  const Rin = finite(input.reach, 160);
  const R0 = Math.max(Rin, w + MIN * 2);
  note(R0 !== Rin, 'reach held so the terminal clears the stem');
  const kappa = tensionToKappa(clamp(finite(input.tension, 0.15), 0, 1));
  const v = (from: number, to: number) => from + kappa * (to - from);

  // The inner corner sits below the outer join, inside the stem's end.
  const joinIn = clamp(finite(input.join, 0.6), 0.05, 2);
  note(joinIn !== input.join, 'join held between 0.05 and 2 of the depth');
  const yji = Math.min(yAi - Math.max(joinIn * D, MIN), -1);

  // The cut: level with the inside of the apex at 0, with the outer join at 1.
  const reachIn = finite(input.terminalReach, 0.3);
  const yTop = yAi - MIN;
  const yT0 = clamp(yAi - reachIn * yAi, Math.min(1, yAi / 2), yTop);
  note(Math.abs(yT0 - (yAi - reachIn * yAi)) > 1e-9, 'terminal held between the outer join and the inside of the apex');
  const angle = clamp(finite(input.terminalAngle, 0), -45, 45);
  const tilt = -Math.tan(rad(angle)) * w;

  const draw = (R: number, yT: number) => {
    const xT = S + R, xTi = xT - w;
    // Apexes a little before the middle of each curve, so the curl turns over the stem.
    // Held so the outer curve stays above the inner one: it must clear the inside of the
    // apex where the inner edge leaves the stem (an ellipse through the outer join and
    // apex is high enough there when ax ≤ S / (1 - sqrt(1 - q²))), and the outer apex is
    // never further left of the inner one than the stroke is thick.
    const q = Math.min((yAi + MIN) / yA, 0.999);
    const cap = (S / (1 - Math.sqrt(1 - q * q))) * 0.85;
    const axi = Math.max(S + MIN, Math.min(S + (xTi - S) * 0.45, cap));
    const ax = clamp(xT * 0.45, axi - H, Math.max(axi, cap));
    const yTi = clamp(yT + tilt, Math.max(yji + MIN, yT - w), yTop);
    // Contour order is the r's: terminal, apex, join on the outer edge, then back along the inner.
    const outer: PNode[] = [
      { name: ARCH_R_NODES[0], at: pt(xT, yT), out: pt(xT, v(yT, yA)) },
      { name: ARCH_R_NODES[1], at: pt(ax, yA), in: pt(v(ax, xT), yA), out: pt(v(ax, 0), yA) },
      { name: ARCH_R_NODES[2], at: pt(0, 0), in: pt(0, v(0, yA)) },
      { name: ARCH_R_NODES[3], at: pt(S / 2, 0), hidden: true },
    ];
    const inner: PNode[] = [
      { name: ARCH_R_NODES[4], at: pt(S / 2, yji), hidden: true },
      { name: ARCH_R_NODES[5], at: pt(S, yji), out: pt(S, v(yji, yAi)) },
      { name: ARCH_R_NODES[6], at: pt(axi, yAi), in: pt(v(axi, S), yAi), out: pt(v(axi, xTi), yAi) },
      { name: ARCH_R_NODES[7], at: pt(xTi, yTi), in: pt(xTi, v(yTi, yAi)) },
    ];
    const held = axi < S + (xTi - S) * 0.45 - 1e-9 || ax !== xT * 0.45;
    return { outer, inner, held, tiltHeld: Math.abs(yTi - (yT + tilt)) > 1e-9 };
  };

  /** The stroke keeps a minimum thickness and the outline does not cross itself. */
  const sound = (d: ReturnType<typeof draw>) => {
    const o = sampleNodes(d.outer.slice(0, 3), false, 16), i = sampleNodes(d.inner.slice(1), false, 16);
    if (thickness(o, i) < 1.5) return false;
    const ring = [...o, ...i, o[0]];
    return !crossesItself(ring);
  };

  // Far outside any design a flat curl can pinch: the terminal is raised, then the reach
  // shortened, until the stroke is whole.
  let R = R0, yT = yT0;
  let d = draw(R, yT);
  for (let step = 0; step < 40 && !sound(d); step++) {
    if (step % 2 === 0) yT = yT + (yTop - yT) * 0.5;
    else R = Math.max(w + MIN * 2, R * 0.85);
    d = draw(R, yT);
    note(true, 'curl shortened to keep the stroke whole');
  }
  note(d.held, 'apex held so the curl stays whole');
  note(d.tiltHeld, 'terminal angle held inside the stroke');
  const { outer, inner } = d;
  return {
    type: 'hook',
    edges: [{ name: 'outer', nodes: outer, closed: false }, { name: 'inner', nodes: inner, closed: false }],
    contours: [contourThrough([...outer, ...inner])],
    limits,
  };
}
