// Done when (phase 3): widening the n arch updates h, m, r, u in the same frame. The m
// keeps its offset. Removing the offset restores inheritance. Tests cover the
// resolution order (see also tests/resolve.test.ts).
//
// "The same frame" is one call of buildModel here: every letter comes out of the same
// rebuild. tests/app-letters.test.ts checks the same thing on screen.

import { describe, expect, it } from 'vitest';
import { buildModel, LETTERS, type Model, type PartInstance } from '../src/core/assemble.ts';
import { defaultProject, storeLetterOffset } from '../src/core/project.ts';
import { createResolver, setLetterValue, setValue } from '../src/core/resolve.ts';
import { RECIPES } from '../src/core/recipes.ts';
import { bounds, shapeArea, toSvgPath, translate } from '../src/core/geometry.ts';
import { nodeEngine } from './helpers.ts';
import { checkLetter, checkPart } from './part-checks.ts';

const arches = (m: Model, letter: string): PartInstance[] => m.byName[letter].parts.filter((p) => p.type === 'arch');
const counters = (m: Model, letter: string) => arches(m, letter).map((p) => p.inputs.counter);
const shape = (m: Model, letter: string) => toSvgPath(translate(m.byName[letter].contours, -m.byName[letter].lsb, 0));
// The plan's starting offsets (m arches narrower than the n, and so on) are written into
// a new font by the presets of phase 5. Until then every letter takes its parts as they are.

const base = buildModel(defaultProject());

describe('the letters of phase 3', () => {
  it('are built from recipes, in the plan\'s build order', () => {
    // Phase 3 built the first eight; phase 5 adds the rest of a to z, in the same order.
    expect([...LETTERS].slice(0, 8)).toEqual(['n', 'o', 'e', 'h', 'm', 'r', 'u', 'c']);
    expect([...LETTERS].sort().join('')).toBe('abcdefghijklmnopqrstuvwxyz');
    expect(base.letters.map((l) => l.name)).toEqual([...LETTERS]);
    for (const name of LETTERS) expect(RECIPES[name], name).toBeTruthy();
    expect(base.byName.h.parts.map((p) => p.type)).toEqual(['stem', 'arch']);
    expect(base.byName.m.parts.map((p) => p.type)).toEqual(['stem', 'arch', 'arch']);
    expect(base.byName.r.parts.map((p) => `${p.type}${p.shape.variant ? '.' + p.shape.variant : ''}`)).toEqual(['stem', 'arch.r']);
    expect(base.byName.u.parts.map((p) => `${p.type} ${p.transform}`)).toEqual(['stem rotate180', 'arch rotate180']);
    expect(base.byName.c.parts.map((p) => `${p.type}.${p.shape.variant}`)).toEqual(['round.c']);
    expect(base.byName.e.parts.map((p) => p.type)).toEqual(['round', 'crossbar']);
  });

  it('are sound and clamp nothing at the defaults', () => {
    expect(base.limits).toEqual([]);
    for (const l of base.letters) {
      expect(checkLetter(l)).toEqual([]);
      for (const p of l.parts) expect(checkPart(p.shape), `${l.name} ${p.key}`).toEqual([]);
    }
  });

  it('reach the metrics they are drawn to', () => {
    const X = base.metrics.xHeight, os = base.metrics.overshoot;
    expect(bounds(base.byName.h.contours).yMax).toBeCloseTo(base.metrics.ascender, 6);
    expect(bounds(base.byName.u.contours).yMin).toBeCloseTo(-os, 6); // the n's overshoot, turned over
    expect(bounds(base.byName.u.contours).yMax).toBeCloseTo(X, 6);
    for (const l of ['c', 'e']) {
      const b = bounds(base.byName[l].contours);
      expect([b.yMin, b.yMax], l).toEqual([expect.closeTo(-os, 6), expect.closeTo(X + os, 6)]);
    }
  });

  it('share their parts exactly where nothing differs: the h arch is the n arch', () => {
    expect(toSvgPath(arches(base, 'h')[0].shape.contours)).toBe(toSvgPath(translate(arches(base, 'n')[0].shape.contours, base.byName.h.lsb - base.byName.n.lsb, 0)));
  });

  it('turn the n over to make the u: the same black', async () => {
    const engine = await nodeEngine();
    const m = base;
    expect(counters(m, 'u')).toEqual([280]);
    const area = (l: string) => shapeArea(engine.union(m.byName[l].contours));
    expect(area('u')).toBeCloseTo(area('n'), 1); // Skia works in 32-bit floats
    const n = bounds(m.byName.n.contours), u = bounds(m.byName.u.contours);
    expect(u.xMax - u.xMin).toBeCloseTo(n.xMax - n.xMin, 6);
  });
});

describe('widening the n arch', () => {
  const wide = buildModel(setValue(defaultProject(), 'arch.width', 300));

  it('updates h, m, r and u in the same rebuild', () => {
    for (const [letter, count] of [['n', 1], ['h', 1], ['m', 2], ['r', 1], ['u', 1]] as const) {
      expect(counters(base, letter), letter).toEqual(Array(count).fill(280));
      expect(counters(wide, letter), letter).toEqual(Array(count).fill(300));
      expect(shape(wide, letter), letter).not.toBe(shape(base, letter));
    }
  });

  it('leaves the letters without an arch alone', () => {
    for (const letter of ['o', 'c', 'e']) expect(shape(wide, letter), letter).toBe(shape(base, letter));
  });

  it('widens the m by both of its arches', () => {
    const grow = wide.byName.m.width - base.byName.m.width;
    expect(grow).toBeCloseTo(2 * 20, 6);
    expect(wide.byName.h.width - base.byName.h.width).toBeCloseTo(20, 6);
  });
});

describe('a letter offset', () => {
  const withOffset = storeLetterOffset(defaultProject(), 'm', 'arch.width', -70);

  it('stays with its letter: the m keeps -70 when the n arch changes', () => {
    expect(counters(buildModel(withOffset), 'm')).toEqual([210, 210]);
    const wider = buildModel(setValue(withOffset, 'arch.width', 300));
    expect(counters(wider, 'm')).toEqual([230, 230]);
    expect(counters(wider, 'n')).toEqual([300]);
    expect(counters(wider, 'h')).toEqual([300]);
    expect(withOffset.letters.m.offsets).toEqual({ 'arch.width': -70 });
  });

  it('reaches no other letter', () => {
    const m = buildModel(withOffset);
    for (const l of LETTERS) if (l !== 'm') expect(shape(m, l), l).toBe(shape(base, l));
  });

  it('restores inheritance when removed', () => {
    const removed = storeLetterOffset(setValue(withOffset, 'arch.width', 300), 'm', 'arch.width', undefined);
    expect(removed.letters).toEqual({});
    const m = buildModel(removed);
    expect(counters(m, 'm')).toEqual([300, 300]);
    expect(shape(m, 'm')).toBe(shape(buildModel(setValue(defaultProject(), 'arch.width', 300)), 'm'));
  });

  it('is stored as the difference from what the letter inherits', () => {
    const p = setLetterValue(defaultProject(), 'm', 'arch.width', 200);
    expect(createResolver(p, 'm').get('arch.width')).toBeCloseTo(200, 9);
    expect(p.letters.m.offsets!['arch.width']).toBe(-80);
    // Setting it back to what the m inherits removes it.
    expect(setLetterValue(p, 'm', 'arch.width', 280).letters).toEqual({});
  });
});
