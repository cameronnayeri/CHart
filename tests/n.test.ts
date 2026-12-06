// The hardcoded n has to meet the same rules every generated letter will:
// closed contours, PostScript direction, nodes at extremes.

import { describe, expect, it } from 'vitest';
import { isClosed, signedArea, segments, interiorExtremes, sampledArea, shapeArea, bounds } from '../src/core/geometry.ts';
import { nGlyph } from '../src/core/font.ts';
import { nodeEngine } from './helpers.ts';

describe('hardcoded n', () => {
  it('has closed, counter-clockwise contours', () => {
    for (const c of nGlyph.contours) {
      expect(isClosed(c)).toBe(true);
      expect(signedArea(c)).toBeGreaterThan(0);
    }
  });

  it('has nodes at every extreme', () => {
    for (const c of nGlyph.contours) for (const { from, seg } of segments(c)) expect(interiorExtremes(from, seg)).toEqual([]);
  });

  it('sits on the baseline and overshoots the x-height by 10 units', () => {
    const b = bounds(nGlyph.contours);
    expect(b.yMin).toBe(0);
    expect(b.yMax).toBeCloseTo(510, 6);
    expect(b.xMin).toBe(70);
    expect(b.xMax).toBe(518);
  });

  it('merges into one outline with the same filled area', async () => {
    const engine = await nodeEngine();
    const merged = engine.union(nGlyph.contours);
    expect(merged).toHaveLength(1);
    const expected = sampledArea(nGlyph.contours, 0.5);
    expect(Math.abs(shapeArea(merged) - expected) / expected).toBeLessThan(0.002);
    // The merged outline lost the hidden overlap, so it is smaller than the parts added up.
    expect(shapeArea(merged)).toBeLessThan(shapeArea(nGlyph.contours));
  });
});
