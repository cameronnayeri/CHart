// Hook: a stroke that leaves the end of a stem and turns sideways to a cut terminal.
// Designed on the j, inherited by f, t, g, the double-storey a and the tailed l.
//
// Drawn in its own frame as it sits on top of a stem, turning right (the f's hook):
//
//                 apex
//            .-------------.__       the outer edge leaves the stem's left edge at the
//          /    .----------.__|      bottom of the frame (y = 0), rounds over the apex
//         |   /                      and runs on, turning a little past level, to the
//         |  |                       terminal. The inner edge leaves the stem's right
//   join  |  |  stem                 edge lower down, at the inner join, so the corner
//   (0,0) |  |                       inside the hook is round too.
//
// The frame's top line (y = depth) is the line the hook sits on (ascender, x-height,
// baseline or descender), and assemble.ts flips it for hooks at the bottom of a stem.
// The stem's own end is placed at the outer join, so the stem's square corner is
// always inside the hook.
//
// The stroke is the stem's weight where it leaves the stem and the thin weight over the
// apex, and stays close to that to the terminal. Terminal reach sets how far past level
// the stroke turns before it ends (0.3 is 27 degrees). The cut is upright at terminal
// angle 0 (level once the stroke has turned more than half way down), and square across
// the stroke from 45 degrees.
//
// Phase 5 drew the hook as a curl that came back down to a level cut. At the reach of an
// f or a t that left a cramped inner curve and a heavy, flat-cut end (DECISIONS.md, the
// review after phase 7).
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
  /** How far past level the stroke turns before it is cut: 0 not at all, 1 a quarter turn, back down to the outer join's height. */
  terminalReach: number;
  /** The cut: 0 upright (level once the stroke has turned more than 45 degrees), 45 and over square across the stroke. */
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

  const Rin = finite(input.reach, 160);
  const R0 = Math.max(Rin, H + MIN * 2);
  note(R0 !== Rin, 'reach held so the terminal clears the stem');
  const kappa = tensionToKappa(clamp(finite(input.tension, 0.15), 0, 1));
  const v = (from: number, to: number) => from + kappa * (to - from);

  // The inner corner sits below the outer join, inside the stem's end.
  const joinIn = clamp(finite(input.join, 0.6), 0.05, 2);
  note(joinIn !== input.join, 'join held between 0.05 and 2 of the depth');
  const yji = Math.min(yAi - Math.max(joinIn * D, MIN), -1);

  // How far past level the stroke turns, and the cut.
  const reachIn = finite(input.terminalReach, 0.3);
  const turn0 = clamp(reachIn, 0.06, 1);
  note(turn0 !== reachIn, 'terminal reach held between 0.06 and 1');
  const angle = clamp(finite(input.terminalAngle, 0), -22, 90);

  const draw = (R: number, turn: number, square: boolean) => {
    const phi = rad(turn * 90);
    const xT = S + R;
    // Apexes: the inner one over the white beside the stem, the outer one about half way
    // along the hook and never right of the inner one. The outer curve must clear the
    // inside of the apex where the inner edge leaves the stem (an ellipse through the
    // outer join and apex is high enough there when ax <= S / (1 - sqrt(1 - q * q))).
    const q = Math.min((yAi + MIN) / yA, 0.999);
    const cap = (S / (1 - Math.sqrt(1 - q * q))) * 0.85;
    const axi = Math.max(S + MIN, Math.min(S + R * 0.32, xT - H * 0.6));
    const ax = Math.max(Math.min(xT * 0.5, axi, cap), MIN);
    // The outer edge after the apex: part of an ellipse as tall as the hook, so a full
    // quarter turn would bring it back to the outer join's height.
    const room = (xT - ax) / Math.max(Math.cos(phi) * Math.tan(phi / 2), 1e-6);
    const b2 = Math.min(yA, room * 0.8);
    const yT = yA - b2 * (1 - Math.cos(phi));
    const To = pt(xT, yT);
    // The stroke at the terminal: the thin weight, heavier the further it has turned down.
    const w = H + (S - H) * Math.sin(phi) ** 2;
    // The cut, as a direction from the outer end to the inner end.
    const across = -Math.PI / 2 - phi;
    const flat = phi <= Math.PI / 4 ? -Math.PI / 2 : -Math.PI;
    // A level cut needs the stroke to have come down well clear of the inside of the
    // apex. Until it has, the cut is square across the stroke: its usual shape there,
    // not a hold.
    const level = phi <= Math.PI / 4 || yA - yT > H * 1.6;
    const share = square || !level ? 1 : clamp(angle / 45, -0.5, 1);
    const cut = flat + share * (across - flat);
    const len = w / Math.max(Math.cos(cut - across), 0.5);
    const Ti = pt(To.x + Math.cos(cut) * len, To.y + Math.sin(cut) * len);
    // Each edge after its apex is one curve: level at the apex, running the way the stroke
    // runs at the terminal. Its handles lie along those two lines, toward where they meet.
    const k2 = clamp(((4 / 3) * Math.tan(phi / 4)) / Math.tan(phi / 2) * (kappa / 0.5523), 0.3, 0.95);
    const dir = pt(Math.cos(phi), -Math.sin(phi));
    const arc = (apexX: number, apexY: number, end: Pt) => {
      // Where the level line through the apex meets the line through the end.
      const meet = clamp(end.x - (apexY - end.y) / Math.tan(phi), apexX + 0.5, Math.max(end.x - 0.5, apexX + 0.5));
      const run = Math.hypot(end.x - meet, apexY - end.y);
      return { out: pt(apexX + k2 * (meet - apexX), apexY), into: pt(end.x - dir.x * k2 * run, Math.min(end.y + -dir.y * k2 * run, apexY)), fits: end.x - (apexY - end.y) / Math.tan(phi) >= apexX };
    };
    const oArc = arc(ax, yA, To), iArc = arc(axi, yAi, Ti);
    // Contour order is the r's: terminal, apex, join on the outer edge, then back along the inner.
    const outer: PNode[] = [
      { name: ARCH_R_NODES[0], at: To, out: oArc.into },
      { name: ARCH_R_NODES[1], at: pt(ax, yA), in: oArc.out, out: pt(v(ax, 0), yA) },
      { name: ARCH_R_NODES[2], at: pt(0, 0), in: pt(0, v(0, yA)) },
      { name: ARCH_R_NODES[3], at: pt(S / 2, 0), hidden: true },
    ];
    const inner: PNode[] = [
      { name: ARCH_R_NODES[4], at: pt(S / 2, yji), hidden: true },
      { name: ARCH_R_NODES[5], at: pt(S, yji), out: pt(S, v(yji, yAi)) },
      { name: ARCH_R_NODES[6], at: pt(axi, yAi), in: pt(v(axi, S), yAi), out: iArc.out },
      { name: ARCH_R_NODES[7], at: Ti, in: iArc.into },
    ];
    const whole = Ti.x > axi + 0.5 && Ti.y < yAi - 0.5 && oArc.fits && iArc.fits;
    return { outer, inner, whole };
  };

  /** The stroke keeps a minimum thickness and the outline does not cross itself. */
  const sound = (d: ReturnType<typeof draw>) => {
    if (!d.whole) return false;
    const o = sampleNodes(d.outer.slice(0, 3), false, 16), i = sampleNodes(d.inner.slice(1), false, 16);
    if (thickness(o, i) < 1.5) return false;
    const ring = [...o, ...i, o[0]];
    return !crossesItself(ring);
  };

  // Far outside any design the asked shape cannot be drawn whole: the cut goes square
  // across the stroke, then the turn is eased toward level and the reach lengthened.
  let R = R0, turn = turn0;
  let d = draw(R, turn, false);
  if (!sound(d)) {
    d = draw(R, turn, true);
    note(true, 'terminal angle held square across the stroke');
  }
  for (let step = 0; step < 60 && !sound(d); step++) {
    if (step % 2 === 0) turn = Math.max(turn * 0.75, 0.04);
    else R = R * 1.15 + MIN;
    d = draw(R, turn, true);
    note(true, 'hook eased to keep the stroke whole');
  }
  const { outer, inner } = d;
  return {
    type: 'hook',
    edges: [{ name: 'outer', nodes: outer, closed: false }, { name: 'inner', nodes: inner, closed: false }],
    contours: [contourThrough([...outer, ...inner])],
    limits,
  };
}
