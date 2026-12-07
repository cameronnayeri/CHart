// Clipping: a part cut open for one letter (PLAN.md, "How a letter uses a part").
//
//   c  the round, cut at the aperture above and below on the right, with two terminals
//   e  the round, cut under the crossbar on the right and at the aperture below
//   r  the arch, cut on its way down the shoulder, with one terminal
//
// A cut is a straight line through a point on the outer edge. Its angle is the
// terminal angle: 0 is a level cut (grotesque), and the cut turns toward the stroke's
// perpendicular as the angle rises. On a round, a terminal angle equal to the
// aperture angle is exactly perpendicular to the stroke (humanist).
//
// The part's generator runs first and the cut is applied to its edges, so a clipped
// part has every node of the part it came from that it keeps, plus the terminal nodes.
// Splitting a curve keeps both halves monotone, so nodes stay at extremes. Each variant
// has its own fixed node list.
//
// When a cut cannot be made as asked (a level cut that misses the counter, an aperture
// past the top), it is held at the nearest cut that can, and a limit says so.

import { type Pt, pt, cubicAt } from '../geometry.ts';
import { type PartShape, type PNode, clamp, contourThrough, finite, rad } from './types.ts';
import { round, type RoundInput } from './round.ts';
import { arch, type ArchInput } from './arch.ts';

export const ROUND_C_NODES = [
  'outer.terminalTop', 'outer.top', 'outer.left', 'outer.bottom', 'outer.terminalBottom',
  'inner.terminalBottom', 'inner.bottom', 'inner.left', 'inner.top', 'inner.terminalTop',
] as const;

/**
 * The e. `side` is the bowl's widest point on the right when the cut under the bar falls
 * below it; when the cut is above it, `side` halves the curve from the cut to the top,
 * so the e has the same nodes either way.
 */
export const ROUND_E_NODES = [
  'outer.eye', 'outer.side', 'outer.top', 'outer.left', 'outer.bottom', 'outer.terminal',
  'inner.terminal', 'inner.bottom', 'inner.left', 'inner.top', 'inner.side', 'inner.eye',
] as const;

export const ARCH_R_NODES = [
  'outer.terminal', 'outer.apex', 'outer.join', 'outer.tail',
  'inner.tail', 'inner.join', 'inner.apex', 'inner.terminal',
] as const;


// ---------- curve helpers ----------

type Bez = [Pt, Pt, Pt, Pt];

const bez = (a: PNode, b: PNode): Bez => [a.at, a.out ?? a.at, b.in ?? b.at, b.at];
const isLine = (a: PNode, b: PNode) => !a.out && !b.in;
const lerp = (a: Pt, b: Pt, t: number) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

/** Split the curve between two nodes at t. Returns a (new out), the new node, b (new in). */
function splitNodes(a: PNode, b: PNode, t: number, name: string): [PNode, PNode, PNode] {
  if (isLine(a, b)) return [{ ...a }, { name, at: lerp(a.at, b.at, t) }, { ...b }];
  const [p0, p1, p2, p3] = bez(a, b);
  const q0 = lerp(p0, p1, t), q1 = lerp(p1, p2, t), q2 = lerp(p2, p3, t);
  const r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t);
  const s = lerp(r0, r1, t);
  return [{ ...a, out: q0 }, { name, at: s, in: r0, out: r1 }, { ...b, in: q2 }];
}

/** t in [0, 1] where f(t) = 0 for f monotone on [0, 1], or null if it never crosses. */
function solve(f: (t: number) => number): number | null {
  let lo = 0, hi = 1;
  const flo = f(lo), fhi = f(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi)) return null;
  if (flo === 0) return 0;
  if (fhi === 0) return 1;
  if (Math.sign(flo) === Math.sign(fhi)) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(f(mid)) === Math.sign(flo)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Where a line through p with direction d crosses the curve between a and b, nearest to p. */
function lineHit(a: PNode, b: PNode, p: Pt, d: Pt): number | null {
  const [p0, p1, p2, p3] = bez(a, b);
  const side = (t: number) => {
    const q = cubicAt(p0, p1, p2, p3, t);
    return d.x * (q.y - p.y) - d.y * (q.x - p.x);
  };
  const N = 48;
  let best: number | null = null, bestDist = Infinity;
  let prevT = 0, prev = side(0);
  for (let i = 1; i <= N; i++) {
    const t = i / N, v = side(t);
    if (prev === 0 || Math.sign(v) !== Math.sign(prev)) {
      const lo = prevT;
      const hit = prev === 0 ? lo : solve((u) => side(lo + (t - lo) * u));
      if (hit !== null) {
        const tt = prev === 0 ? lo : lo + (t - lo) * hit;
        const q = cubicAt(p0, p1, p2, p3, tt);
        const dist = Math.hypot(q.x - p.x, q.y - p.y);
        if (dist < bestDist) {
          best = tt;
          bestDist = dist;
        }
      }
    }
    prevT = t;
    prev = v;
  }
  return best;
}

const at = (a: PNode, b: PNode, t: number) => {
  const [p0, p1, p2, p3] = bez(a, b);
  return cubicAt(p0, p1, p2, p3, t);
};

/** Keep t away from the nodes, so a split never leaves a curve of zero length. */
const inner01 = (t: number) => clamp(t, 0.02, 0.98);

// ---------- arcs: runs of curve between two cut points ----------

interface Piece {
  b: Bez;
  line: boolean;
}

interface Pos {
  seg: number;
  t: number;
}

function piece(nodes: PNode[], k: number): Piece {
  const a = nodes[k], b = nodes[(k + 1) % nodes.length];
  return { b: bez(a, b), line: isLine(a, b) };
}

/** The part of a curve between t0 and t1. */
function sub(p: Piece, t0: number, t1: number): Piece {
  const cut = (b: Bez, t: number): [Bez, Bez] => {
    const [p0, p1, p2, p3] = b;
    const q0 = lerp(p0, p1, t), q1 = lerp(p1, p2, t), q2 = lerp(p2, p3, t);
    const r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t);
    const m = lerp(r0, r1, t);
    return [[p0, q0, r0, m], [m, r1, q2, p3]];
  };
  const left = t1 >= 1 ? p.b : cut(p.b, t1)[0];
  const right = t0 <= 0 ? left : cut(left, t0 / t1)[1];
  return { b: right, line: p.line };
}

/** The curve along a closed run of nodes from one point to another, going forward. */
function arc(nodes: PNode[], from: Pos, to: Pos): Piece[] {
  const n = nodes.length;
  if (from.seg === to.seg && to.t > from.t) return [sub(piece(nodes, from.seg), from.t, to.t)];
  const out = [sub(piece(nodes, from.seg), from.t, 1)];
  for (let k = (from.seg + 1) % n; k !== to.seg; k = (k + 1) % n) out.push(piece(nodes, k));
  out.push(sub(piece(nodes, to.seg), 0, to.t));
  return out;
}

/** Nodes along an arc: one per piece, plus the end. Straight pieces get no handles. */
function nodesOf(pieces: Piece[], names: readonly string[]): PNode[] {
  return names.map((name, i) => {
    const before = pieces[i - 1], after = pieces[i];
    const p = after ? after.b[0] : before.b[3];
    return {
      name,
      at: p,
      in: before && !before.line ? before.b[2] : undefined,
      out: after && !after.line ? after.b[1] : undefined,
    };
  });
}

/** Sample an arc as a polyline. */
function polyline(pieces: Piece[], steps = 16): Pt[] {
  const out: Pt[] = [pieces[0].b[0]];
  for (const p of pieces) for (let i = 1; i <= steps; i++) out.push(cubicAt(p.b[0], p.b[1], p.b[2], p.b[3], i / steps));
  return out;
}

/** True when segment a-b crosses the polyline anywhere away from its own end points. */
function crosses(a: Pt, b: Pt, poly: Pt[]): boolean {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const near = (p: Pt) => Math.hypot(p.x - a.x, p.y - a.y) < 0.5 || Math.hypot(p.x - b.x, p.y - b.y) < 0.5;
  for (let i = 0; i < poly.length - 1; i++) {
    const c = poly[i], d = poly[i + 1];
    if (near(c) || near(d)) continue;
    const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
    if (d1 * d2 < -1e-9 && d3 * d4 < -1e-9) return true;
  }
  return false;
}

// ---------- cuts on a round ----------

export type Cut = { kind: 'angle'; angle: number; terminal: number } | { kind: 'height'; y: number };

interface CutAt {
  o: Pos;
  i: Pos;
}

/**
 * The round's edges as closed runs: outer right, top, left, bottom (counter-clockwise,
 * segment 0 is right to top, 3 is bottom to right); inner right, bottom, left, top
 * (clockwise, segment 0 is right to bottom, 3 is top to right).
 */
interface RoundEdges {
  outer: PNode[];
  inner: PNode[];
  centre: Pt;
}

const polarOf = (c: Pt) => (q: Pt) => (Math.atan2(q.y - c.y, q.x - c.x) * 180) / Math.PI;

/** A cut at a polar angle across the stroke. `perpendicular` ignores the terminal angle and cuts toward the centre. */
function angleCut(e: RoundEdges, top: boolean, angleIn: number, terminal: number, perpendicular: boolean, note: (s: string) => void): CutAt {
  const polar = polarOf(e.centre);
  const oSeg = top ? 0 : 3, iSeg = top ? 3 : 0;
  const oa = e.outer[oSeg], ob = e.outer[(oSeg + 1) % 4], ia = e.inner[iSeg], ib = e.inner[(iSeg + 1) % 4];
  // Both curves have to reach the angle: with a tilted stress the inner extremes move.
  const range = (p: number, q: number) => [Math.min(p, q), Math.max(p, q)];
  const [o0, o1] = range(polar(oa.at), polar(ob.at)), [i0, i1] = range(polar(ia.at), polar(ib.at));
  const lo = Math.max(o0, i0) + 2, hi = Math.min(o1, i1) - 2;
  const asked = (top ? 1 : -1) * angleIn;
  const target = lo <= hi ? clamp(asked, lo, hi) : (o0 + o1) / 2;
  if (Math.abs(target - asked) > 1e-6) note('aperture held to fit the stroke');
  const to = inner01(solve((t) => polar(at(oa, ob, t)) - target) ?? 0.5);
  const radial = () => ({ o: { seg: oSeg, t: to }, i: { seg: iSeg, t: inner01(solve((t) => polar(at(ia, ib, t)) - target) ?? 0.5) } });
  if (perpendicular) return radial();
  const o = at(oa, ob, to);
  const a = rad((top ? 1 : -1) * finite(terminal, 0));
  const hit = lineHit(ia, ib, o, pt(Math.cos(a), Math.sin(a)));
  if (hit !== null && hit > 0.01 && hit < 0.99) return { o: { seg: oSeg, t: to }, i: { seg: iSeg, t: hit } };
  note('terminal angle held perpendicular to the stroke');
  return radial();
}

/** A level cut at height y on the right side, above or below the right extreme. */
function heightCut(e: RoundEdges, yIn: number, below: CutAt, note: (s: string) => void): CutAt {
  const [R, , , B] = e.outer;
  const [iR, iB, , iT] = e.inner;
  const T = e.outer[1];
  const hiTop = Math.max(R.at.y, iR.at.y) + 1;
  const loTop = Math.min(T.at.y, iT.at.y) - 1;
  let y = yIn;
  if (y < hiTop) {
    // Below the right extreme: the cut goes on the lower quarters, above the terminal.
    const termO = at(B, R, below.o.t).y, termI = at(iR, iB, below.i.t).y;
    const lo = Math.max(termO, termI) + 2, hi = Math.min(R.at.y, iR.at.y) - 1;
    if (lo <= hi) {
      const yy = clamp(y, lo, hi);
      if (yy !== y) note('crossbar held above the terminal');
      const to = solve((t) => at(B, R, t).y - yy), ti = solve((t) => at(iR, iB, t).y - yy);
      if (to !== null && ti !== null && to > below.o.t && ti < below.i.t) return { o: { seg: 3, t: to }, i: { seg: 0, t: ti } };
    }
    y = hiTop;
    note('crossbar cut held at the side of the bowl');
  }
  if (y > loTop) {
    y = loTop;
    note('crossbar held inside the counter');
  }
  const to = solve((t) => at(R, T, t).y - y) ?? 0.5;
  const ti = solve((t) => at(iT, iR, t).y - y) ?? 0.5;
  return { o: { seg: 0, t: inner01(to) }, i: { seg: 3, t: inner01(ti) } };
}

function clipRound(shape: PartShape, upper: Cut, lower: Cut & { kind: 'angle' }, variant: 'c' | 'e'): PartShape {
  const limits = [...shape.limits];
  const note = (s: string) => {
    if (!limits.includes(s)) limits.push(s);
  };
  const outer = shape.edges[0].nodes, inner = shape.edges[1].nodes;
  const e: RoundEdges = { outer, inner, centre: pt((outer[0].at.x + outer[2].at.x) / 2, (outer[1].at.y + outer[3].at.y) / 2) };

  const attempt = (perpendicular: boolean, quiet: string[], fixed?: { top: CutAt; bottom: CutAt }) => {
    const local = (s: string) => quiet.push(s);
    const bottom = fixed?.bottom ?? angleCut(e, false, lower.angle, lower.terminal, perpendicular, local);
    const top = fixed?.top ?? (upper.kind === 'angle'
      ? angleCut(e, true, upper.angle, upper.terminal, perpendicular, local)
      : heightCut(e, upper.y, bottom, local));
    const oArc = arc(outer, top.o, bottom.o), iArc = arc(inner, bottom.i, top.i);
    const oPoly = polyline(oArc), iPoly = polyline(iArc);
    const oT = oArc[0].b[0], oB = oArc[oArc.length - 1].b[3], iB = iArc[0].b[0], iT = iArc[iArc.length - 1].b[3];
    const sound = !crosses(oT, iT, oPoly) && !crosses(oT, iT, iPoly) && !crosses(oB, iB, oPoly) && !crosses(oB, iB, iPoly) && !crosses(oT, iT, [oB, iB]);
    return { oArc, iArc, low: top.o.seg === 3, sound };
  };
  let quiet: string[] = [];
  let r = attempt(false, quiet);
  if (!r.sound) {
    quiet = [];
    r = attempt(true, quiet);
    quiet.push('terminal angle held perpendicular to the stroke');
  }
  if (!r.sound) {
    // Far outside any design: cut square at 45 degrees, the middle of the quarter.
    quiet = [];
    lower = { ...lower, angle: 45 };
    if (upper.kind === 'angle') upper = { ...upper, angle: 45 };
    r = attempt(true, quiet);
    quiet.push('aperture held at 45 degrees to keep the shape whole');
  }
  if (!r.sound) {
    // Last resort, for shapes far outside any design: a narrow opening at the right
    // extremes, where the stroke is always crossed cleanly.
    quiet = ['aperture closed to keep the shape whole'];
    r = attempt(true, quiet, { top: { o: { seg: 0, t: 0.08 }, i: { seg: 3, t: 0.92 } }, bottom: { o: { seg: 3, t: 0.92 }, i: { seg: 0, t: 0.08 } } });
  }
  for (const q of quiet) note(q);

  let { oArc, iArc } = r;
  if (variant === 'e' && !r.low) {
    // Keep the e's node list fixed: halve the curve from the cut to the top.
    oArc = [sub(oArc[0], 0, 0.5), sub(oArc[0], 0.5, 1), ...oArc.slice(1)];
    const last = iArc[iArc.length - 1];
    iArc = [...iArc.slice(0, -1), sub(last, 0, 0.5), sub(last, 0.5, 1)];
  }
  const names = variant === 'c' ? ROUND_C_NODES : ROUND_E_NODES;
  const nOuter = oArc.length + 1;
  const o = nodesOf(oArc, names.slice(0, nOuter));
  const i = nodesOf(iArc, names.slice(nOuter));
  return {
    type: 'round',
    variant,
    edges: [{ name: 'outer', nodes: o, closed: false }, { name: 'inner', nodes: i, closed: false }],
    contours: [contourThrough([...o, ...i])],
    limits,
  };
}

// ---------- the clipped parts as generators ----------

export interface RoundCInput extends RoundInput {
  /** 0 to 1: how far round from the right the terminals sit. 1 is straight up and down. */
  aperture: number;
  /** Degrees. 0 is a level cut. */
  terminalAngle: number;
}

export interface RoundEInput extends RoundCInput {
  /** Height of the underside of the crossbar, where the eye is cut. */
  barBottom: number;
}

const apertureAngle = (a: number) => finite(a, 0.4) * 90;

/** A round cut at two angles of its own: `upper` round from the right going up, `lower` going down. */
export function cutRoundAt(shape: PartShape, upper: number, upperTerminal: number, lower: number, lowerTerminal: number): PartShape {
  return clipRound(shape, { kind: 'angle', angle: upper, terminal: finite(upperTerminal, 0) }, { kind: 'angle', angle: lower, terminal: finite(lowerTerminal, 0) }, 'c');
}

/** Cut a round (generated, perhaps hand-edited) into the c. */
export function cutC(shape: PartShape, aperture: number, terminalAngle: number): PartShape {
  const angle = apertureAngle(aperture);
  const terminal = finite(terminalAngle, 0);
  return clipRound(shape, { kind: 'angle', angle, terminal }, { kind: 'angle', angle, terminal }, 'c');
}

/** Cut a round into the e's bowl: level under the crossbar, open below at the aperture. */
export function cutE(shape: PartShape, aperture: number, terminalAngle: number, barBottom: number, keep?: 'above' | 'below'): PartShape {
  const angle = apertureAngle(aperture);
  const terminal = finite(terminalAngle, 0);
  // Phase 9: a Light or Bold master keeps the cut on the same side of the round's widest
  // point on the right as the Regular has it, so the e has the same nodes at every weight
  // and the masters interpolate. A light e's thinner bar would otherwise put the cut above
  // that point where the Regular's is below it: the point would be cut away in one master
  // and not the other. Where it is held, the right side runs a hair past the bar.
  const right = shape.edges.flatMap((e) => e.nodes).find((n) => n.name === 'outer.right');
  const y = !right || !keep ? barBottom : keep === 'below' ? Math.min(barBottom, right.at.y - 0.5) : Math.max(barBottom, right.at.y + 0.5);
  return clipRound(shape, { kind: 'height', y }, { kind: 'angle', angle, terminal }, 'e');
}

/** Which side of the round's widest point on the right the e's cut falls, for these values. */
export function eCutSide(shape: PartShape, barBottom: number): 'above' | 'below' {
  const right = shape.edges.flatMap((e) => e.nodes).find((n) => n.name === 'outer.right');
  return right && barBottom > right.at.y ? 'above' : 'below';
}

/** The c: the round, open on the right at the aperture. */
export function roundC(input: RoundCInput): PartShape {
  return cutC(round(input), input.aperture, input.terminalAngle);
}

/** The e's bowl: the round, cut under the crossbar and open below at the aperture. */
export function roundE(input: RoundEInput): PartShape {
  return cutE(round(input), input.aperture, input.terminalAngle, finite(input.barBottom, finite(input.xHeight, 500) / 2));
}

export interface ArchRInput extends ArchInput {
  /** 0 to 1: how far along the arm runs before it is cut, from above the counter's top to the shoulder. */
  reach: number;
  terminalAngle: number;
}

/** The r's arm: the arch, cut on its way to the shoulder. */
export function archR(input: ArchRInput): PartShape {
  return cutR(arch(input), input.reach, input.terminalAngle);
}

/** Cut an arch (generated, perhaps hand-edited) into the r's arm. */
export function cutR(shape: PartShape, reachIn0: number, terminalAngle: number): PartShape {
  const input = { reach: reachIn0, terminalAngle };
  const limits = [...shape.limits];
  const note = (s: string) => {
    if (!limits.includes(s)) limits.push(s);
  };
  const [, oShoulder, oApex, oJoin, oTail] = shape.edges[0].nodes;
  const [iTail, iJoin, iApex, iShoulder] = shape.edges[1].nodes;
  const reachIn = finite(input.reach, 0.3);
  const reach = clamp(reachIn, 0.02, 0.98);
  if (reach !== reachIn) note(`terminal reach held at ${reach === 0.02 ? 'the apex' : 'the shoulder'}`);
  // Reach runs along the arm, from above the top of the counter (0) to where the shoulder
  // turns down (1). The cut goes straight down at terminal angle 0, the level-or-upright
  // cut of a grotesque on a stroke that runs sideways, and turns square across the stroke
  // as the angle rises to 45 degrees.
  const xLo = Math.max(iApex.at.x, oApex.at.x), xHi = Math.min(iShoulder.at.x, oShoulder.at.x);
  const x = xLo + reach * Math.max(xHi - xLo, 0);
  const to = inner01(solve((t) => at(oShoulder, oApex, t).x - x) ?? 1 - reach);
  const o = at(oShoulder, oApex, to);
  // The way the stroke runs at the cut, as an angle below level.
  const ahead = at(oShoulder, oApex, Math.max(to - 0.01, 0)), behind = at(oShoulder, oApex, Math.min(to + 0.01, 1));
  const run = Math.atan2(Math.max(behind.y - ahead.y, 0), Math.max(ahead.x - behind.x, 1e-9));
  const turn = clamp(finite(input.terminalAngle, 0) / 45, -0.5, 1) * run;
  const a = -Math.PI / 2 - turn;
  let ti = lineHit(iApex, iShoulder, o, pt(Math.cos(a), Math.sin(a)));
  if (ti === null || ti <= 0.01 || ti >= 0.99) {
    // Held: end the inner edge at the matching point of its own curve.
    note('terminal angle held to meet the inner edge');
    ti = 1 - to;
  }
  // The cut must not run through the arm it ends. If it does, cut across at the same
  // point of both curves; if even that fails (far outside any design), cut at the apex.
  const build = (tOuter: number, tInner: number) => {
    const [, oEnd, oApex2] = splitNodes(oShoulder, oApex, tOuter, ARCH_R_NODES[0]);
    const [iApex2, iEnd] = splitNodes(iApex, iShoulder, tInner, ARCH_R_NODES[7]);
    const outerArc = polyline([{ b: bez(oEnd, oApex2), line: false }, { b: bez(oApex2, oJoin), line: isLine(oApex2, oJoin) }]);
    const innerArc = polyline([{ b: bez(iJoin, iApex2), line: isLine(iJoin, iApex2) }, { b: bez(iApex2, iEnd), line: false }]);
    const sound = !crosses(oEnd.at, iEnd.at, outerArc) && !crosses(oEnd.at, iEnd.at, innerArc);
    return { oEnd, oApex2, iApex2, iEnd, sound };
  };
  let cut = build(to, inner01(ti));
  if (!cut.sound) {
    note('terminal angle held to meet the inner edge');
    cut = build(to, inner01(1 - to));
  }
  // Far outside any design: the first clean cut, searching from the asked reach outward.
  for (let k = 1; k < 12 && !cut.sound; k++) {
    for (const tOuter of [to - k / 12, to + k / 12]) {
      if (cut.sound || tOuter <= 0.02 || tOuter >= 0.98) continue;
      for (let j = 1; j < 12 && !cut.sound; j++) {
        const c = build(tOuter, j / 12);
        if (c.sound) cut = c;
      }
    }
    if (cut.sound) note('terminal reach held to keep the shape whole');
  }
  const { oEnd, oApex2, iApex2, iEnd } = cut;
  const outer: PNode[] = [
    { ...oEnd, in: undefined },
    { ...oApex2, name: ARCH_R_NODES[1] },
    { ...oJoin, name: ARCH_R_NODES[2] },
    { ...oTail, name: ARCH_R_NODES[3] },
  ];
  const inner: PNode[] = [
    { ...iTail, name: ARCH_R_NODES[4] },
    { ...iJoin, name: ARCH_R_NODES[5] },
    { ...iApex2, name: ARCH_R_NODES[6] },
    { ...iEnd, out: undefined },
  ];
  return {
    type: 'arch',
    variant: 'r',
    edges: [{ name: 'outer', nodes: outer, closed: false }, { name: 'inner', nodes: inner, closed: false }],
    contours: [contourThrough([...outer, ...inner])],
    limits,
  };
}
