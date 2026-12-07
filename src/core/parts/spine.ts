// Spine: the s. Designed on the s and used by it alone; it reads the traits only
// (PLAN.md, "Part library").
//
// The s is one stroke: from the upper terminal over the top, down the left of the upper
// bowl, across the middle as the spine, down the right of the lower bowl and under it to
// the lower terminal. Its two edges are drawn as quarter curves, like the round:
//
//   edge "outer": upper terminal, top, upper left, spine (its lower edge), lower right,
//                 bottom, lower terminal: outside the upper bowl, inside the lower one
//   edge "inner": the same places in the other order, on the other side of the stroke
//
// The second edge is the first one's construction turned 180 degrees, so the s is
// symmetric through its middle when the halves are equal. Balance sets how much taller
// the lower half is, slope pushes the upper half left and the lower half right, which
// tilts the spine. The terminals are cut at the aperture, level at terminal angle 0.
//
// Phase 5 first drew the s as two cut rounds laid over each other; their cut ends
// showed as notches at the spine (DECISIONS.md, phase 5).

import { type PartShape, type PNode, contourThrough, finite, clamp, rad, tensionToKappa } from './types.ts';
import { type Pt, pt } from '../geometry.ts';

export interface SpineInput {
  xHeight: number;
  overshoot: number;
  /** White inside each half at its widest. */
  counter: number;
  side: number;
  thin: number;
  tension: number;
  agreement: number;
  stress: number;
  /** Lower half's height over the upper half's. */
  balance: number;
  /** Units the halves are pushed apart sideways (upper left, lower right). */
  slope: number;
  aperture: number;
  terminalAngle: number;
}

const PLACES = ['upperEnd', 'upperTop', 'upperLeft', 'spine', 'lowerRight', 'lowerBottom', 'lowerEnd'] as const;
export const SPINE_NODES = [...PLACES.map((p) => `outer.${p}`), ...[...PLACES].reverse().map((p) => `inner.${p}`)] as const;

/** A bowl whose outer edge runs over the top and down the left: the upper half. */
interface TopBowl { top: number; cx: number; left: number; right: number; mid: number }
/** A bowl whose inner edge runs down the right and under the bottom: the lower half. */
interface BottomBowl { bottom: number; cx: number; left: number; right: number; mid: number }

/** Gradient of the spine where it crosses the middle: about 30 degrees, as in most sans s. */
const SLANT = 0.58;
/** Thinnest stroke the s is drawn with. */
const MIN = 6;

const lerp = (a: Pt, b: Pt, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
/** de Casteljau: the two halves of a cubic split at t. */
function split(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number) {
  const a = lerp(p0, p1, t), b = lerp(p1, p2, t), c = lerp(p2, p3, t);
  const d = lerp(a, b, t), e = lerp(b, c, t), f = lerp(d, e, t);
  return { first: [p0, a, d, f], second: [f, e, c, p3] };
}
const yAt = (p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number) => split(p0, p1, p2, p3, t).first[3].y;
/** Parameter where a cubic rising in y reaches y. */
function solveY(p0: Pt, p1: Pt, p2: Pt, p3: Pt, y: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (yAt(p0, p1, p2, p3, m) < y) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** The outer top-right quarter of a top bowl, from its right extreme to its top. */
const outerQuarter = (b: TopBowl, k: number): [Pt, Pt, Pt, Pt] => [
  pt(b.right, b.mid), pt(b.right, b.mid + k * (b.top - b.mid)), pt(b.cx + k * (b.right - b.cx), b.top), pt(b.cx, b.top),
];

export function spine(input: SpineInput): PartShape {
  const limits: string[] = [];
  const note = (held: boolean, text: string) => {
    if (held && !limits.includes(text)) limits.push(text);
  };
  const X = Math.max(finite(input.xHeight, 500), 100);
  const os = clamp(finite(input.overshoot, 0), 0, X * 0.25);
  const top = X + os, bottom = -os, H = top - bottom;
  const side = clamp(finite(input.side, 90), MIN, X * 0.3);
  note(side !== input.side, `side weight held between ${MIN} units and 30% of the height`);
  const thin = clamp(finite(input.thin, 70), MIN, X * 0.2);
  note(thin !== input.thin, `thin strokes held between ${MIN} units and 20% of the height`);
  const counter = Math.max(finite(input.counter, 230), 8);
  note(counter !== input.counter, 'counter raised to 8 units');
  const balance = clamp(finite(input.balance, 1.06), 0.7, 1.4);
  note(balance !== input.balance, 'balance held between 0.7 and 1.4');
  const W = counter + 2 * side;
  const slope = clamp(finite(input.slope, 0), -counter * 0.8, W * 0.5);
  note(slope !== input.slope, 'slope held so the halves still overlap');
  const k = tensionToKappa(clamp(finite(input.tension, 0.15), 0, 1));
  const t0 = clamp(finite(input.aperture, 0.4), 0.08, 0.92);
  note(t0 !== input.aperture, 'aperture held between 0.08 and 0.92');
  const tilt = Math.tan(rad(clamp(finite(input.terminalAngle, 0), -60, 60))) * Math.min(side, thin);

  // The spine's centre splits the height by the balance. Its thickness up and down is a
  // little more than the side weight, since it runs at a slant; held so both counters stay open.
  const yM = top - H / (1 + balance);
  // The spine crosses the middle at a shallow slant (SLANT, as a gradient): its thickness
  // up and down is the side weight across that slant.
  const want = side * Math.hypot(1, SLANT);
  const room = Math.min(top - thin - yM, yM - bottom - thin) - 4;
  const v = clamp(want, 2, Math.max(2, 2 * room));
  note(v < want - 1e-9, 'spine thinned so the counters stay open');

  const U: TopBowl = { top, cx: W / 2 - slope / 2, left: -slope / 2, right: W - slope / 2, mid: (top + yM) / 2 };
  const L: BottomBowl = { bottom, cx: W / 2 + slope / 2, left: slope / 2, right: W + slope / 2, mid: (yM + bottom) / 2 };

  /** One edge: outside of the top bowl, the spine, inside of the bottom bowl. */
  const chain = (T: TopBowl, B: BottomBowl, s: Pt, names: string[]): PNode[] => {
    const xRi = B.right - side, yBi = B.bottom + thin;
    // Upper terminal: the outer quarter cut at the aperture.
    const q = outerQuarter(T, k);
    const cut = split(q[0], q[1], q[2], q[3], t0).second;
    // The spine's slant, held so its handles stay between the curves on either side.
    const tl = Math.max(s.x - T.left, 1), tr = Math.max(xRi - s.x, 1);
    const slant = clamp(Math.min((T.mid - s.y) / (k * tl), (s.y - B.mid) / (k * tr)) * 0.95, 0, SLANT);
    // Lower terminal, on the inside: level with the other edge's terminal (the same cut on
    // the bottom bowl turned over), tilted by the terminal angle.
    const turned: TopBowl = { top: -B.bottom, cx: -B.cx, left: -B.right, right: -B.left, mid: -B.mid };
    const tq = outerQuarter(turned, k);
    const outerEndT = split(tq[0], tq[1], tq[2], tq[3], t0).second[0];
    const outerEnd = pt(-outerEndT.x, -outerEndT.y), yOuterEnd = outerEnd.y;
    const Bi = pt(B.cx, yBi), Li = pt(B.left + side, B.mid);
    const iq: [Pt, Pt, Pt, Pt] = [Bi, pt(B.cx - k * (B.cx - Li.x), yBi), pt(Li.x, B.mid - k * (B.mid - yBi)), Li];
    // When the outer end is still beside the thick side, no level cut reaches the inner
    // edge: the cut is then made square across the stroke, at the same place round the
    // curve. That is the s's usual shape at a closed aperture, not a hold.
    const want = yOuterEnd + tilt;
    // A level or tilted cut is used only near the square one, so the cut never runs back
    // along the stroke.
    const level = want > yBi + 1 && want < B.mid - 1;
    const tLevel = level ? solveY(iq[0], iq[1], iq[2], iq[3], want) : 1 - t0;
    // ...and no more than 1.4 times as long as the square cut, about 45 degrees off it.
    const length = (t: number) => {
      const p = split(iq[0], iq[1], iq[2], iq[3], t).first[3];
      return Math.hypot(p.x - outerEnd.x, p.y - outerEnd.y);
    };
    const near = (t: number) => length(t) <= 1.4 * length(1 - t0);
    const tEnd = Math.abs(tLevel - (1 - t0)) <= 0.35 && near(tLevel) ? tLevel : 1 - t0;
    const end = split(iq[0], iq[1], iq[2], iq[3], tEnd).first;
    return [
      { name: names[0], at: cut[0], out: cut[1] },
      { name: names[1], at: pt(T.cx, T.top), in: cut[2], out: pt(T.cx - k * (T.cx - T.left), T.top) },
      { name: names[2], at: pt(T.left, T.mid), in: pt(T.left, T.mid + k * (T.top - T.mid)), out: pt(T.left, T.mid - k * (T.mid - s.y)) },
      { name: names[3], at: s, in: pt(s.x - k * tl, s.y + k * tl * slant), out: pt(s.x + k * tr, s.y - k * tr * slant) },
      { name: names[4], at: pt(xRi, B.mid), in: pt(xRi, B.mid + k * (s.y - B.mid)), out: pt(xRi, B.mid - k * (B.mid - yBi)) },
      { name: names[5], at: Bi, in: pt(B.cx + k * (xRi - B.cx), yBi), out: end[1] },
      { name: names[6], at: end[3], in: end[2] },
    ];
  };

  // The second edge: the same construction turned 180 degrees about the middle.
  const cx0 = W / 2, cy0 = (top + bottom) / 2;
  const turn = (p: Pt) => pt(2 * cx0 - p.x, 2 * cy0 - p.y);
  const turnNode = (n: PNode): PNode => ({ ...n, at: turn(n.at), in: n.in && turn(n.in), out: n.out && turn(n.out) });
  const Ut: BottomBowl = { bottom: 2 * cy0 - U.top, cx: 2 * cx0 - U.cx, left: 2 * cx0 - U.right, right: 2 * cx0 - U.left, mid: 2 * cy0 - U.mid };
  const Lt: TopBowl = { top: 2 * cy0 - L.bottom, cx: 2 * cx0 - L.cx, left: 2 * cx0 - L.right, right: 2 * cx0 - L.left, mid: 2 * cy0 - L.mid };

  const outer = chain(U, L, pt(W / 2, yM - v / 2), SPINE_NODES.slice(0, 7));
  const inner = chain(Lt, Ut, turn(pt(W / 2, yM + v / 2)), SPINE_NODES.slice(7)).map(turnNode);
  // Everything from x = 0: a negative slope pushes the lower half left of the upper.
  const dx = -Math.min(U.left, L.left);
  const shift = (n: PNode): PNode => ({ ...n, at: pt(n.at.x + dx, n.at.y), in: n.in && pt(n.in.x + dx, n.in.y), out: n.out && pt(n.out.x + dx, n.out.y) });
  const o = outer.map(shift), i = inner.map(shift);
  return {
    type: 'spine',
    edges: [{ name: 'outer', nodes: o, closed: false }, { name: 'inner', nodes: i, closed: false }],
    contours: [contourThrough([...o, ...i])],
    limits,
  };
}
