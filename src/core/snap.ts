// Snapping (phase 10): while something is dragged in the editor, it lines up with what
// is already there. A moving point within a few pixels of a line worth meeting (a metric
// line, another node's x or y, the middle of another part) lands on it exactly, and the
// editor draws a guide through the two.
//
// The engine is plain numbers: points being moved, a movement, lines to meet, a
// tolerance. Each axis is settled on its own, so a point can meet the x-height and
// another node's x in the same drag.

import type { Pt } from './geometry.ts';
import type { Letter, PartInstance } from './assemble.ts';
import { boxOf } from './editing.ts';

export interface SnapTarget {
  /** `x`: a vertical line at x = value. `y`: a horizontal line at y = value. */
  axis: 'x' | 'y';
  value: number;
  /** A metric line runs the whole way across; the others belong to a point. */
  kind: 'metric' | 'node' | 'centre' | 'own';
  /** What the guide is called: `x-height`, `stem.outer.topLeft`. */
  label: string;
  /** The point the line comes from, for the guide's extent. Absent for a metric line. */
  at?: Pt;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  value: number;
  /** Extent along the other axis: from the target's point to the moved point. Infinite for a metric line. */
  from: number;
  to: number;
  label: string;
}

export interface SnapResult {
  /** The movement, adjusted so the nearest line is met exactly. */
  d: Pt;
  guides: SnapGuide[];
}

/** Metric lines win a tie, then the point's own node (a handle straight above its node), then other nodes. */
const RANK: Record<SnapTarget['kind'], number> = { metric: 0, own: 1, node: 2, centre: 3 };

/**
 * Adjust a movement so a moving point meets the nearest target, on each axis where one
 * is within `tolerance` font units. `moving` holds the points where they were when the
 * movement began.
 */
export function snapMove(moving: Pt[], d: Pt, targets: SnapTarget[], tolerance: number): SnapResult {
  const out: Pt = { x: d.x, y: d.y };
  const guides: SnapGuide[] = [];
  const met: ('x' | 'y')[] = [];
  for (const axis of ['x', 'y'] as const) {
    let best: { adjust: number; rank: number } | null = null;
    for (const t of targets) {
      if (t.axis !== axis) continue;
      for (const p of moving) {
        const adjust = t.value - (p[axis] + d[axis]);
        const dist = Math.abs(adjust);
        if (dist > tolerance) continue;
        const rank = RANK[t.kind];
        if (!best || dist < Math.abs(best.adjust) - 1e-9 || (Math.abs(dist - Math.abs(best.adjust)) <= 1e-9 && rank < best.rank)) best = { adjust, rank };
      }
    }
    if (best) {
      out[axis] = d[axis] + best.adjust;
      met.push(axis);
    }
  }
  // Every line met where the movement ends, each drawn from its own point to the points that meet it.
  for (const axis of met) {
    const other = axis === 'x' ? 'y' : 'x';
    const seen = new Set<string>();
    for (const t of targets) {
      if (t.axis !== axis) continue;
      const on = moving.filter((p) => Math.abs(p[axis] + out[axis] - t.value) < 1e-6);
      if (!on.length) continue;
      const key = t.value.toFixed(4);
      if (seen.has(key)) continue;
      seen.add(key);
      const along = on.map((p) => p[other] + out[other]);
      // Every target on the same line stretches the guide to its point.
      let metric = false;
      for (const u of targets) {
        if (u.axis !== axis || Math.abs(u.value - t.value) >= 1e-6) continue;
        if (u.kind === 'metric') metric = true;
        if (u.at) along.push(u.at[other]);
      }
      guides.push({ axis, value: t.value, label: t.label, from: metric ? -Infinity : Math.min(...along), to: metric ? Infinity : Math.max(...along) });
    }
  }
  return { d: out, guides };
}

export interface Metrics {
  xHeight: number;
  ascender: number;
  descender: number;
  overshoot: number;
  capHeight: number;
  figureHeight: number;
}

/** The horizontal lines a font is drawn between, with the overshoot lines beside them. */
export function metricTargets(m: Metrics): SnapTarget[] {
  const lines: [string, number][] = [
    ['baseline', 0], ['x-height', m.xHeight], ['cap height', m.capHeight], ['ascender', m.ascender], ['descender', m.descender],
    ['overshoot below', -m.overshoot], ['overshoot above x-height', m.xHeight + m.overshoot], ['overshoot above cap height', m.capHeight + m.overshoot],
  ];
  if (Math.abs(m.figureHeight - m.capHeight) > 1e-6) lines.push(['figure height', m.figureHeight]);
  const seen = new Set<number>();
  const out: SnapTarget[] = [];
  for (const [label, value] of lines) {
    if (seen.has(value)) continue;
    seen.add(value);
    out.push({ axis: 'y', value, kind: 'metric', label });
  }
  return out;
}

/**
 * Everything in a letter a moving point can line up with: the metric lines, every node
 * that stays where it is (its x and its y), and the middle of every part that stays.
 * In the letter's own frame (assemble.ts, Letter.shift), which a drag does not move.
 */
export function letterTargets(letter: Letter, metrics: Metrics, o: { movingNode?: (part: PartInstance, node: string) => boolean; movingPart?: (part: PartInstance) => boolean; skip?: (part: PartInstance) => boolean } = {}): SnapTarget[] {
  const out = metricTargets(metrics);
  for (const part of letter.parts) {
    if (o.skip?.(part) || o.movingPart?.(part)) continue;
    let still = 0;
    for (const n of part.shape.edges.flatMap((e) => e.nodes)) {
      if (n.hidden || o.movingNode?.(part, n.name)) continue;
      still++;
      const at = { x: n.at.x - letter.shift, y: n.at.y };
      const label = `${part.key}.${n.name}`;
      out.push({ axis: 'x', value: at.x, kind: 'node', label, at }, { axis: 'y', value: at.y, kind: 'node', label, at });
    }
    // The middle of a part means something only while the whole part stays.
    if (still === part.shape.edges.flatMap((e) => e.nodes).filter((n) => !n.hidden).length && still > 0) {
      const b = boxOf(part);
      const at = { x: (b.x0 + b.x1) / 2 - letter.shift, y: (b.y0 + b.y1) / 2 };
      out.push({ axis: 'x', value: at.x, kind: 'centre', label: `middle of ${part.key}`, at }, { axis: 'y', value: at.y, kind: 'centre', label: `middle of ${part.key}`, at });
    }
  }
  return out;
}

/** A handle lines up with its own node: straight above or below it, or level with it. */
export function ownNodeTargets(at: Pt, label: string): SnapTarget[] {
  return [{ axis: 'x', value: at.x, kind: 'own', label, at }, { axis: 'y', value: at.y, kind: 'own', label, at }];
}
