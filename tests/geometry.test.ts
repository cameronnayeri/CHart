import { describe, expect, it } from 'vitest';
import { pt, line, signedArea, bounds, sampledArea, reverse, cleanup, orient, interiorExtremes, cubic, type Contour } from '../src/core/geometry.ts';
import { ellipse, rect } from '../spikes/boolean/cases.ts';

describe('geometry', () => {
  it('measures a rectangle exactly, positive when counter-clockwise', () => {
    expect(signedArea(rect(0, 0, 100, 50))).toBe(5000);
    expect(signedArea(reverse(rect(0, 0, 100, 50)))).toBe(-5000);
  });

  it('measures cubic curves exactly', () => {
    // The 4-cubic circle is 0.027% larger in radius than a true circle at most.
    const a = signedArea(ellipse(0, 0, 100, 100));
    expect(a / (Math.PI * 100 * 100)).toBeCloseTo(1.0003, 3);
    // Agrees with grid sampling, which shares no code with the exact formula.
    expect(Math.abs(a - sampledArea([ellipse(0, 0, 100, 100)], 0.5)) / a).toBeLessThan(0.001);
  });

  it('finds bounds at curve extremes, not at handles', () => {
    const b = bounds([ellipse(10, 20, 100, 50)]);
    expect(b.xMin).toBeCloseTo(-90, 6);
    expect(b.xMax).toBeCloseTo(110, 6);
    expect(b.yMin).toBeCloseTo(-30, 6);
    expect(b.yMax).toBeCloseTo(70, 6);
  });

  it('flags a curve whose extreme sits between its nodes', () => {
    const bulge = cubic(0, 100, 100, 100, 100, 0);
    expect(interiorExtremes(pt(0, 0), bulge)).toHaveLength(1);
    expect(interiorExtremes(pt(0, 0), cubic(0, 50, 50, 100, 100, 100))).toHaveLength(0);
  });

  it('merges collinear points and drops zero-length segments', () => {
    const messy: Contour = { start: pt(50, 0), segs: [line(100, 0), line(100, 100), line(100, 100), line(0, 100), line(0, 0), line(50, 0)] };
    const clean = cleanup(messy)!;
    expect(clean.segs).toHaveLength(4);
    expect(signedArea(clean)).toBe(10000);
  });

  it('orients outer contours counter-clockwise and holes clockwise', () => {
    const o = orient([reverse(ellipse(0, 0, 100, 100)), ellipse(0, 0, 50, 50)]);
    expect(signedArea(o[0])).toBeGreaterThan(0);
    expect(signedArea(o[1])).toBeLessThan(0);
  });
});
