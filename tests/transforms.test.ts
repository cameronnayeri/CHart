// Mirror and rotate (PLAN.md, "How a letter uses a part"). The u is the n turned 180
// degrees now; b d p q will be the b bowl mirrored and turned in phase 5.

import { describe, expect, it } from 'vitest';
import { arch, round, stem, type ArchInput } from '../src/core/parts/index.ts';
import { mirrorPart, rotatePart, movePart } from '../src/core/transform.ts';
import { bounds, signedArea, shapeArea, toSvgPath } from '../src/core/geometry.ts';
import { checkPart } from './part-checks.ts';

const ARCH: ArchInput = {
  xHeight: 500, overshoot: 10, stem: 84, stemTop: 500, counter: 280, landing: 84, thin: 74, shoulder: 0.42,
  apexShift: 0.12, tension: 0.15, agreement: 0, stress: 0, joinDepth: 0.24, joinThinning: 0.4,
};
const shapes = {
  stem: stem({ weight: 84, bottom: 0, top: 500, topCut: 12 }),
  arch: arch(ARCH),
  round: round({ xHeight: 500, overshoot: 10, counter: 320, side: 89, thin: 74, tension: 0.15, agreement: 0.3, stress: 12, bias: 0.1 }),
};
const names = (s: typeof shapes.arch) => s.edges.flatMap((e) => e.nodes.map((n) => n.name)).sort();

describe.each(Object.entries(shapes))('%s', (_, s) => {
  it('turned 180 degrees keeps its area, its direction, its nodes and its soundness', () => {
    const b = bounds(s.contours);
    const r = rotatePart(s, (b.xMin + b.xMax) / 2, 250);
    expect(checkPart(r)).toEqual([]);
    expect(shapeArea(r.contours)).toBeCloseTo(shapeArea(s.contours), 6);
    expect(r.contours.map(signedArea).map(Math.sign)).toEqual(s.contours.map(signedArea).map(Math.sign));
    expect(names(r)).toEqual(names(s));
    const rb = bounds(r.contours);
    expect(rb.yMin).toBeCloseTo(500 - b.yMax, 6);
    expect(rb.yMax).toBeCloseTo(500 - b.yMin, 6);
  });

  it('turned twice is itself', () => {
    const b = bounds(s.contours);
    const twice = rotatePart(rotatePart(s, (b.xMin + b.xMax) / 2, 250), (b.xMin + b.xMax) / 2, 250);
    expect(toSvgPath(twice.contours)).toBe(toSvgPath(s.contours));
  });

  it('mirrored keeps its area and its nodes, and stays counter-clockwise outside', () => {
    const b = bounds(s.contours);
    const m = mirrorPart(s, (b.xMin + b.xMax) / 2);
    expect(checkPart(m)).toEqual([]);
    expect(shapeArea(m.contours)).toBeCloseTo(shapeArea(s.contours), 6);
    expect(m.contours.map(signedArea).map(Math.sign)).toEqual(s.contours.map(signedArea).map(Math.sign));
    expect(names(m)).toEqual(names(s));
    const mb = bounds(m.contours);
    expect([mb.xMin, mb.xMax]).toEqual([expect.closeTo(b.xMin, 6), expect.closeTo(b.xMax, 6)]);
  });

  it('mirrored twice is itself', () => {
    const b = bounds(s.contours);
    const ax = (b.xMin + b.xMax) / 2;
    expect(toSvgPath(mirrorPart(mirrorPart(s, ax), ax).contours)).toBe(toSvgPath(s.contours));
  });

  it('moved is the same shape somewhere else', () => {
    const moved = movePart(s, 37);
    expect(bounds(moved.contours).xMin).toBeCloseTo(bounds(s.contours).xMin + 37, 9);
    expect(checkPart(moved)).toEqual([]);
  });
});
