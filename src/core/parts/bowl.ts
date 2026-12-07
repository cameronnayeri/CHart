// Bowl: a half round joined to a stem at the top and the bottom. Designed on the b,
// inherited by d, p, q and the a and g.
//
// Built from two arches, the shoulder of the n: the upper half is an arch whose
// landing side is the bowl's widest point, the lower half is a second arch turned
// upside down. Each has its own join, so the top and bottom joins can differ (PLAN.md,
// "Part: bowl"). Both halves meet at the middle of the bowl's height, where both edges
// are vertical, so the bowl is smooth there. The side weight is the curve weight of the
// o, so b and o carry the same black on their round sides.

import { pt } from '../geometry.ts';
import { type PartShape, type PNode, contourThrough, finite, clamp, sampleNodes, thickness } from './types.ts';
import { arch } from './arch.ts';

export interface BowlInput {
  /** Height of the bowl from the baseline: the x-height, or less for the a's small bowl. */
  xHeight: number;
  overshoot: number;
  /** Weight of the stem the bowl joins. */
  stem: number;
  /** White inside at its widest. */
  counter: number;
  /** Stroke on the round side. */
  side: number;
  thin: number;
  apexShift: number;
  tension: number;
  agreement: number;
  stress: number;
  /** Share of the bowl's height, as join depth is. */
  topJoin: number;
  bottomJoin: number;
  joinThinning: number;
}

export const BOWL_NODES = [
  'outer.tailBottom', 'outer.joinBottom', 'outer.bottom', 'outer.right', 'outer.top', 'outer.joinTop', 'outer.tailTop',
  'inner.tailTop', 'inner.joinTop', 'inner.top', 'inner.right', 'inner.bottom', 'inner.joinBottom', 'inner.tailBottom',
] as const;

const MIN_SIDE = 6;
/** The last resort presses the counter in when the stroke is thinner than this anywhere. */
const PRESS_BELOW = 1.25;

export function bowl(input: BowlInput): PartShape {
  const X = Math.max(finite(input.xHeight, 500), 100);
  const os = clamp(finite(input.overshoot, 0), 0, X * 0.25);
  // Shoulder at the middle of the whole height, overshoots included, so the halves meet.
  const shoulder = 0.5 + os / X;
  // The round side has a floor above the arch's 2 units: where the two halves meet, their
  // inner curves can come closer to the outer than either half does alone.
  const side = Math.max(finite(input.side, 89), MIN_SIDE);
  const common = {
    xHeight: X, overshoot: os, stem: input.stem, stemTop: X, counter: input.counter, landing: side, thin: input.thin,
    shoulder, apexShift: input.apexShift, tension: input.tension, agreement: input.agreement, stress: input.stress, joinThinning: input.joinThinning,
  };
  // The two joins must not pass each other on the stem: held to 85% of the height together.
  let top = clamp(finite(input.topJoin, 0.24), 0.02, 0.8), bottom = clamp(finite(input.bottomJoin, 0.24), 0.02, 0.8);
  const held = top + bottom > 0.85 || top !== input.topJoin || bottom !== input.bottomJoin;
  if (top + bottom > 0.85) {
    const k = 0.85 / (top + bottom);
    top *= k;
    bottom *= k;
  }
  const upper = arch({ ...common, joinDepth: top });
  const lower = arch({ ...common, joinDepth: bottom });
  const limits = [...new Set([...upper.limits, ...lower.limits])];
  if (held) limits.push('joins held apart on the stem');
  if (side !== input.side) limits.push(`round side raised to ${MIN_SIDE} units`);

  const flip = (p: { x: number; y: number }) => pt(p.x, X - p.y);
  const turn = (n: PNode): PNode => ({ ...n, at: flip(n.at), in: n.out && flip(n.out), out: n.in && flip(n.in) }); // flipped and run backwards
  const [, aSh, aApex, aJoin, aTail] = upper.edges[0].nodes;
  const [aiTail, aiJoin0, aiApex0, aiSh0] = upper.edges[1].nodes;
  const [, bSh, bApex, bJoin, bTail] = lower.edges[0].nodes.map(turn);
  const [biTail, biJoin0, biApex0, biSh0] = lower.edges[1].nodes.map(turn);
  // Far past the heavy end the counter closes: the inner joins, each held under its own
  // half's counter, pass each other, or the two halves' counters pass each other. The
  // counter is then laid flat as a sliver one unit tall across the middle of what is left.
  let aiJoin = aiJoin0, aiApex = aiApex0, aiSh = aiSh0, biJoin = biJoin0, biApex = biApex0, biSh = biSh0;
  if (aiJoin0.at.y < biJoin0.at.y + 1 || aiApex0.at.y < biApex0.at.y + 1) {
    const c = (aiApex0.at.y + biApex0.at.y) / 2;
    const flat = (n: PNode, y: number): PNode => ({ ...n, at: pt(n.at.x, y), in: n.in && pt(n.in.x, y), out: n.out && pt(n.out.x, y) });
    [aiJoin, aiApex, aiSh] = [aiJoin0, aiApex0, aiSh0].map((n) => flat(n, c + 0.5));
    [biJoin, biApex, biSh] = [biJoin0, biApex0, biSh0].map((n) => flat(n, c - 0.5));
    limits.push('counter closed to a sliver');
  }

  /**
   * One node where the two halves meet: halfway between their shoulders. Each handle is
   * carried along and scaled with the distance to the apex it points to, so each curve
   * keeps its shape when its end moves.
   */
  const meet = (name: string, top: PNode, bottom: PNode, inFrom: 'top' | 'bottom', apexTop: number, apexBottom: number): PNode => {
    const y = (top.at.y + bottom.at.y) / 2;
    const carry = (p: { x: number; y: number } | undefined, from: PNode, apex: number) => {
      if (!p) return p;
      const was = apex - from.at.y, now = apex - y;
      const k = Math.abs(was) > 1e-9 && was * now > 0 ? now / was : 1;
      return pt(p.x, y + (p.y - from.at.y) * k);
    };
    const a = inFrom === 'bottom' ? bottom : top, b = inFrom === 'bottom' ? top : bottom;
    const aApex = inFrom === 'bottom' ? apexBottom : apexTop, bApex = inFrom === 'bottom' ? apexTop : apexBottom;
    return { name, at: pt(top.at.x, y), in: carry(a.in, a, aApex), out: carry(b.out, b, bApex) };
  };

  // The hidden tails inside the stem: with a tiny counter the arches' tails reach past the
  // middle and the two halves' tails would cross. Each stays on its own side of the middle.
  const mid = (aiJoin.at.y + biJoin.at.y) / 2;
  const hold = (n: PNode, y: number): PNode => {
    const dy = y - n.at.y;
    if (Math.abs(dy) < 1e-9) return n;
    const move = (p: { x: number; y: number } | undefined) => (p ? pt(p.x, p.y + dy) : p);
    return { ...n, at: pt(n.at.x, y), in: move(n.in), out: move(n.out) };
  };
  const gap = Math.min(1, (aiJoin.at.y - biJoin.at.y) / 4);
  const tiTop = hold(aiTail, Math.max(aiTail.at.y, mid + gap));
  const tiBottom = hold(biTail, Math.min(biTail.at.y, mid - gap));
  // And the outer tails stay outside the inner ones, so the four run in order up the stem.
  const toTop = hold(aTail, Math.max(aTail.at.y, tiTop.at.y + gap));
  const toBottom = hold(bTail, Math.min(bTail.at.y, tiBottom.at.y - gap));

  // The outer joins stay outside the inner ones: a closed counter can leave an outer join
  // under the inner one when the joins are deep and the stroke heavy.
  // Its handles are kept on the apex side of it, so the curve does not dip past the join.
  const above = (n: PNode, y: number): PNode => {
    if (n.at.y >= y) return n;
    const up = (h: { x: number; y: number } | undefined) => h && pt(h.x, Math.max(h.y, y));
    return { ...n, at: pt(n.at.x, y), in: up(n.in), out: up(n.out) };
  };
  const below = (n: PNode, y: number): PNode => {
    if (n.at.y <= y) return n;
    const down = (h: { x: number; y: number } | undefined) => h && pt(h.x, Math.min(h.y, y));
    return { ...n, at: pt(n.at.x, y), in: down(n.in), out: down(n.out) };
  };
  const oJoinTop = above(aJoin, aiJoin.at.y + 1), oJoinBottom = below(bJoin, biJoin.at.y - 1);

  const outer: PNode[] = [
    { ...toBottom, name: BOWL_NODES[0], hidden: true },
    { ...oJoinBottom, name: BOWL_NODES[1] },
    { ...bApex, name: BOWL_NODES[2] },
    meet(BOWL_NODES[3], aSh, bSh, 'bottom', aApex.at.y, bApex.at.y),
    { ...aApex, name: BOWL_NODES[4] },
    { ...oJoinTop, name: BOWL_NODES[5] },
    { ...toTop, name: BOWL_NODES[6], hidden: true },
  ];
  const inner: PNode[] = [
    { ...tiTop, name: BOWL_NODES[7], hidden: true },
    { ...aiJoin, name: BOWL_NODES[8] },
    { ...aiApex, name: BOWL_NODES[9] },
    meet(BOWL_NODES[10], aiSh, biSh, 'top', aiApex.at.y, biApex.at.y),
    { ...biApex, name: BOWL_NODES[11] },
    { ...biJoin, name: BOWL_NODES[12] },
    { ...tiBottom, name: BOWL_NODES[13], hidden: true },
  ];
  // With a very heavy stroke the two halves' shoulders are held apart, and the meeting
  // node's handles, carried from them, can reach past the apexes. Each vertical handle stays
  // between the meeting node and the apex it points to, so no curve bulges past its nodes.
  for (const edge of [outer, inner]) {
    const i = 3, n = edge[i];
    const within = (h: { x: number; y: number } | undefined, to: PNode) =>
      h && pt(h.x, clamp(h.y, Math.min(n.at.y, to.at.y), Math.max(n.at.y, to.at.y)));
    edge[i] = { ...n, in: within(n.in, edge[i - 1]), out: within(n.out, edge[i + 1]) };
  }

  // Last resort, for inputs far outside any design (a bowl many times wider than it is
  // tall with hairline strokes): where the two halves meet, the inner edge can come within
  // a unit of the outer. The inner edge is then narrowed toward the stem until the stroke
  // is whole. Narrowing about the joins keeps every curve's shape and the joins in place;
  // the counter gets narrower, the outer shape is untouched.
  // Measured from apex to apex round the right side: near the joins the arches keep their own minimum.
  const whole = (inn: PNode[]) => thickness(sampleNodes(inn.slice(2, 5), false, 24), sampleNodes(outer.slice(2, 5), false, 24)) >= PRESS_BELOW;
  if (!whole(inner)) {
    limits.push('counter narrowed to keep the stroke whole');
    const cx = inner[1].at.x;
    const press = (p: { x: number; y: number } | undefined) => p && pt(cx + (p.x - cx) * 0.95, p.y);
    for (let k = 0; k < 80 && !whole(inner); k++) {
      for (let j = 1; j < 6; j++) inner[j] = { ...inner[j], at: press(inner[j].at)!, in: press(inner[j].in), out: press(inner[j].out) };
    }
  }

  return {
    type: 'bowl',
    edges: [{ name: 'outer', nodes: outer, closed: false }, { name: 'inner', nodes: inner, closed: false }],
    contours: [contourThrough([...outer, ...inner])],
    limits,
  };
}
