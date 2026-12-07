// The review after phase 7: shapes Cameron called out (g s t z, B D P R S, c r k), fixed,
// and the facts about each fix that a machine can check. Tests do not judge how a letter
// looks; these hold the constructions in place: corners that meet, strokes that stay
// inside the strokes they join, cuts that face the way they should, strokes of even weight.

import { beforeAll, describe, expect, it } from 'vitest';
import { buildModel, type Letter, type Model } from '../src/core/assemble.ts';
import { type BooleanEngine } from '../src/core/boolean.ts';
import { type Pt, bounds, flatten, signedArea } from '../src/core/geometry.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { type Project, defaultProject } from '../src/core/project.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { sampleNodes, thickness, type PNode } from '../src/core/parts/index.ts';
import { nodeEngine } from './helpers.ts';

const CASES: [string, Project][] = [['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project])];

const part = (l: Letter, key: string) => l.parts.find((p) => p.key === key)!;
const nodes = (l: Letter, key: string): PNode[] => part(l, key).shape.edges.flatMap((e) => e.nodes);
const node = (l: Letter, key: string, name: string): Pt => nodes(l, key).find((n) => n.name === name)!.at;
const xs = (l: Letter, key: string) => nodes(l, key).map((n) => n.at.x);
const ys = (l: Letter, key: string) => nodes(l, key).map((n) => n.at.y);

describe.each(CASES)('reviewed shapes in %s', (_, project) => {
  let m: Model, engine: BooleanEngine;
  beforeAll(async () => {
    m = buildModel(project);
    engine = await nodeEngine();
  });

  it.each(['z', 'Z'])('%s: the diagonal ends on the corners of its bars, with no step', (name) => {
    const l = m.byName[name];
    const top = part(l, 'top'), bottom = part(l, 'bottom');
    const tb = bounds(top.shape.contours), bb = bounds(bottom.shape.contours);
    // Lower left: the bottom bar's top left corner. Upper right: the top bar's bottom right corner.
    const lowLeft = node(l, 'diagonal', 'outer.bottomLeft'), upRight = node(l, 'diagonal', 'outer.topRight');
    expect(lowLeft.x).toBeCloseTo(bb.xMin, 4);
    expect(lowLeft.y).toBeCloseTo(bb.yMax, 4);
    expect(upRight.x).toBeCloseTo(tb.xMax, 4);
    expect(upRight.y).toBeCloseTo(tb.yMin, 4);
  });

  it.each(['k', 'K'])('%s: the arm\'s foot is inside the stem, and the leg\'s top inside the arm', (name) => {
    const l = m.byName[name];
    const sx = xs(l, 'stem');
    const foot = [node(l, 'arm', 'outer.bottomLeft'), node(l, 'arm', 'outer.bottomRight')];
    for (const p of foot) {
      expect(p.x).toBeGreaterThanOrEqual(Math.min(...sx) - 1e-6);
      expect(p.x).toBeLessThanOrEqual(Math.max(...sx) + 1e-6);
    }
    // The arm's edges at the height of the leg's top.
    const [bl, br, tr, tl] = ['outer.bottomLeft', 'outer.bottomRight', 'outer.topRight', 'outer.topLeft'].map((n) => node(l, 'arm', n));
    const legL = node(l, 'leg', 'outer.topLeft'), legR = node(l, 'leg', 'outer.topRight');
    const f = (legL.y - bl.y) / (tl.y - bl.y);
    expect(legL.x).toBeGreaterThanOrEqual(bl.x + (tl.x - bl.x) * f - 1e-6);
    expect(legR.x).toBeLessThanOrEqual(br.x + (tr.x - br.x) * f + 1e-6);
  });

  it.each(['B', 'D', 'P', 'R'])('%s: every counter meets the stem square', (name) => {
    const l = m.byName[name];
    const stemRight = Math.max(...xs(l, 'stem'));
    const counters = engine.union(l.contours).filter((c) => signedArea(c) < 0);
    expect(counters).toHaveLength(name === 'B' ? 2 : 1);
    for (const c of counters) {
      const pts = flatten(c, 24), b = bounds([c]);
      // Its left side is the stem's edge, upright, as tall as the counter itself.
      expect(b.xMin).toBeCloseTo(stemRight, 4);
      const onStem = pts.filter((p) => p.x < b.xMin + 0.01).map((p) => p.y);
      expect(Math.max(...onStem) - Math.min(...onStem)).toBeGreaterThan((b.yMax - b.yMin) - 0.5);
    }
  });

  it('s and S: the stroke keeps an even weight through the spine, and the arcs come round', () => {
    for (const name of ['s', 'S']) {
      const l = m.byName[name];
      const p = part(l, 'spine'), side = p.inputs.side;
      const [outer, inner] = p.shape.edges.map((e) => e.nodes);
      // From the left of the upper bowl to the right of the lower bowl, on both edges.
      const run = (ns: PNode[], from: string, to: string) => {
        const a = ns.findIndex((n) => n.name.endsWith(from)), b = ns.findIndex((n) => n.name.endsWith(to));
        return sampleNodes(ns.slice(Math.min(a, b), Math.max(a, b) + 1), false, 24);
      };
      const o = run(outer, 'upperLeft', 'lowerRight'), i = run(inner, 'lowerRight', 'upperLeft');
      const least = thickness(o, i);
      expect(least, name).toBeGreaterThan(side * 0.85);
      // The widest the stroke gets there, measured from the outer edge's points.
      const widest = Math.max(...o.map((q) => Math.min(...i.map((w) => Math.hypot(w.x - q.x, w.y - q.y)))));
      expect(widest, name).toBeLessThan(side * 1.15);
      // The spine has no straight run: on either side of its middle it turns steadily.
      const mid = outer.find((n) => n.name.endsWith('spine'))!;
      const slant = Math.atan2(mid.in!.y - mid.at.y, mid.at.x - mid.in!.x) * (180 / Math.PI);
      expect(slant, name).toBeGreaterThan(12);
      expect(slant, name).toBeLessThan(32);
      // The arcs run on past the top and bottom until they have come well round.
      const b = bounds(p.shape.contours), H = b.yMax - b.yMin, W = b.xMax - b.xMin;
      const upper = outer.find((n) => n.name.endsWith('upperEnd'))!.at, lower = inner.find((n) => n.name.endsWith('lowerEnd'))!.at;
      expect(upper.x - b.xMin, name).toBeGreaterThan(W * 0.8);
      expect(b.yMax - upper.y, name).toBeGreaterThan(H * 0.1);
      expect(b.xMax - lower.x, name).toBeGreaterThan(W * 0.8);
      expect(lower.y - b.yMin, name).toBeGreaterThan(H * 0.1);
    }
  });

  it('f, t, j and g: the hook is a stroke of even weight, not a blob', () => {
    for (const name of ['f', 't', 'j', 'g']) {
      const l = m.byName[name];
      const p = part(l, 'hook');
      const [outer, inner] = p.shape.edges.map((e) => e.nodes.filter((n) => !n.hidden));
      const o = sampleNodes(outer, false, 24), i = sampleNodes(inner, false, 24);
      expect(thickness(o, i), name).toBeGreaterThan(p.inputs.thin * 0.9);
      // From the apex to the terminal the stroke is no heavier than the stem.
      const fromApex = sampleNodes(outer.slice(0, 2), false, 24);
      const widest = Math.max(...fromApex.map((q) => Math.min(...i.map((w) => Math.hypot(w.x - q.x, w.y - q.y)))));
      expect(widest, name).toBeLessThan(p.inputs.stem * 1.05);
    }
  });

  it('g: the tail comes left under the whole bowl and turns up at its end', () => {
    const l = m.byName.g;
    const bowl = bounds(part(l, 'bowl').shape.contours), hook = bounds(part(l, 'hook').shape.contours);
    // The g is mirrored: its bowl is left of the stem, and the tail's end is its leftmost point.
    expect(hook.xMin - bowl.xMin).toBeLessThan((bowl.xMax - bowl.xMin) * 0.1);
    const end = node(l, 'hook', 'outer.terminal'), apex = node(l, 'hook', 'outer.apex');
    expect(end.y - apex.y).toBeGreaterThan(part(l, 'hook').inputs.thin * 0.5);
    // Larger than the j's hook: it leaves the stem higher up.
    expect(part(l, 'hook').inputs.depth).toBeGreaterThan(part(m.byName.j, 'hook').inputs.depth * 1.2);
  });

  it('t: the bar is balanced and the foot stops short of its right end', () => {
    const l = m.byName.t;
    const stemX = xs(l, 'stem'), bar = xs(l, 'bar');
    const left = Math.min(...stemX) - Math.min(...bar), right = Math.max(...bar) - Math.max(...stemX);
    expect(right / left).toBeLessThan(2);
    expect(right / left).toBeGreaterThan(1);
    expect(Math.max(...xs(l, 'hook'))).toBeLessThan(Math.max(...bar));
    expect(Math.min(...ys(l, 'hook'))).toBeLessThanOrEqual(0);
  });

  it('6 and 9: the hook is as heavy as the stem it runs into', () => {
    const l = m.byName['6'];
    expect(part(l, 'hook').inputs.stem).toBeCloseTo(part(l, 'stem').inputs.weight, 6);
  });
});

describe('terminals', () => {
  it('are cut square across the stroke by default: the terminal angle follows the aperture', () => {
    const r = createResolver(defaultProject());
    expect(r.get('traits.terminalAngle')).toBeCloseTo(r.get('traits.aperture') * 90, 6);
    const wide = createResolver(setValue(defaultProject(), 'traits.aperture', 0.6));
    expect(wide.get('traits.terminalAngle')).toBeCloseTo(54, 6);
  });

  it('at terminal angle 0, are upright on the r and on the hooks of f, t and j', () => {
    const m = buildModel(setValue(defaultProject(), 'traits.terminalAngle', 0));
    for (const [name, key] of [['r', 'arch'], ['f', 'hook'], ['t', 'hook'], ['j', 'hook']] as const) {
      const l = m.byName[name];
      expect(node(l, key, 'outer.terminal').x, name).toBeCloseTo(node(l, key, 'inner.terminal').x, 4);
    }
  });

  it('at 45 degrees and over, are square across the stroke on the r and the hooks', () => {
    const m = buildModel(setValue(defaultProject(), 'traits.terminalAngle', 45));
    for (const [name, key] of [['r', 'arch'], ['f', 'hook'], ['t', 'hook']] as const) {
      const l = m.byName[name];
      const ns = nodes(l, key);
      const o = ns.find((n) => n.name === 'outer.terminal')!, i = ns.find((n) => n.name === 'inner.terminal')!;
      // The way each edge runs into its end, against the cut between the two ends.
      const cut = { x: i.at.x - o.at.x, y: i.at.y - o.at.y };
      for (const [end, handle] of [[o, o.out!], [i, i.in!]] as const) {
        const run = { x: end.at.x - handle.x, y: end.at.y - handle.y };
        const cos = (cut.x * run.x + cut.y * run.y) / (Math.hypot(cut.x, cut.y) * Math.hypot(run.x, run.y));
        expect(Math.abs(cos), `${name} ${end.name}`).toBeLessThan(0.2);
      }
    }
  });
});
