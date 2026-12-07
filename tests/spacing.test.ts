// The area engine (PLAN.md, "Spacing"): a port of HT Letterspacer tied to the n counter.
// These are the engine's own rules, checked on shapes whose answers are known by hand.
// The phase 2 Done-when check (nnoonoon even from stem 40 to 200) is in
// tests/spacing-even.test.ts.

import { describe, expect, it } from 'vitest';
import { type Shape, pt, line } from '../src/core/geometry.ts';
import {
  SIDE_CLASSES, autoSidebearing, counterArea, measureSide, scanRows, sideClassOf,
} from '../src/core/spacing.ts';
import { buildModel, toFontSource } from '../src/core/assemble.ts';
import { defaultProject, storeSideOffset, countChanges, storeLetterOffset, storeRecipe } from '../src/core/project.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { parse } from 'opentype.js';
import { buildOtf } from '../src/core/otf.ts';
import { nodeEngine, nCounterByBooleans } from './helpers.ts';

/** Counter-clockwise rectangle. */
const rect = (x0: number, y0: number, x1: number, y1: number): Shape[number] => ({
  start: pt(x0, y0), segs: [line(x1, y0), line(x1, y1), line(x0, y1), line(x0, y0)],
});
/** Clockwise rectangle: a hole. */
const hole = (x0: number, y0: number, x1: number, y1: number): Shape[number] => ({
  start: pt(x0, y0), segs: [line(x0, y1), line(x1, y1), line(x1, y0), line(x0, y0)],
});

const zone = { bottom: 0, top: 500 };

describe('scanning a letter', () => {
  it('finds ink under the nonzero rule, so overlapping parts count once', () => {
    const rows = scanRows([rect(0, 0, 100, 500), rect(60, 0, 200, 300)], [100, 400]);
    expect(rows[0]).toEqual([0, 200]);
    expect(rows[1]).toEqual([0, 100]);
  });

  it('keeps a hole white', () => {
    const rows = scanRows([rect(0, 0, 300, 500), hole(50, 50, 250, 450)], [250]);
    expect(rows[0]).toEqual([0, 50, 250, 300]);
  });
});

describe('measuring a side', () => {
  it('finds no white beside a straight stem that fills the zone', () => {
    const m = measureSide([rect(30, 0, 114, 500)], 'left', zone, 75);
    expect(m.extreme).toBeCloseTo(30, 9);
    expect(m.area).toBeCloseTo(0, 6);
    const r = measureSide([rect(30, 0, 114, 500)], 'right', zone, 75);
    expect(r.extreme).toBeCloseTo(114, 9);
    expect(r.area).toBeCloseTo(0, 6);
  });

  it('counts rows with no ink as white down to the depth', () => {
    // The zone runs 10 units past the stem at both ends.
    const m = measureSide([rect(0, 0, 84, 500)], 'left', { bottom: -10, top: 510 }, 75);
    // Rows are bands about 3 units tall, so the edge of the ink is found to within one band.
    expect(Math.abs(m.area - 20 * 75)).toBeLessThanOrEqual((520 / 160) * 75);
  });

  it('ignores white deeper than the depth from the outermost edge', () => {
    // A Γ: a stem with a bar at the top that reaches 220 units further right.
    // Below the bar the white would be 220 deep, the depth stops it at 75.
    const gamma = [rect(0, 0, 80, 500), rect(0, 400, 300, 500)];
    const m = measureSide(gamma, 'right', zone, 75);
    expect(m.extreme).toBeCloseTo(300, 9);
    expect(m.limit).toBeCloseTo(225, 9);
    expect(m.area).toBeCloseTo(400 * 75, -1);
  });

  it('places the sidebearing where the white beside the letter reaches the target area', () => {
    // area already beside the letter + sidebearing × zone height = target
    expect(autoSidebearing({ area: 0 }, 35_000, 500)).toBeCloseTo(70, 9);
    expect(autoSidebearing({ area: 30_000 }, 35_000, 500)).toBeCloseTo(10, 9);
    // An open shape can hold more white than the target: the sidebearing goes negative.
    expect(autoSidebearing({ area: 40_000 }, 35_000, 500)).toBeCloseTo(-10, 9);
  });
});

describe('counter area', () => {
  it('is the white enclosed between runs of ink, followed from half the x-height', () => {
    expect(counterArea([rect(0, 0, 300, 500), hole(50, 50, 250, 450)], 500)).toBeCloseTo(200 * 400, -1);
    // An n-like shape open at the bottom: two stems and a bar.
    const n = [rect(0, 0, 80, 500), rect(280, 0, 360, 500), rect(0, 420, 360, 500)];
    expect(counterArea(n, 500)).toBeCloseTo(200 * 420, -1);
    // A notch beside the stem, cut off from the counter by the bar, is not counter.
    const notched = [rect(0, 0, 80, 500), rect(280, 0, 360, 500), rect(100, 420, 360, 480), rect(80, 420, 100, 440)];
    expect(counterArea(notched, 500)).toBeCloseTo(200 * 420, -1);
  });

  it('matches an independent measurement of the n counter by boolean operations', async () => {
    const engine = await nodeEngine();
    for (const stem of [40, 60, 84, 120, 200]) {
      const m = buildModel(setValue(defaultProject(), 'weight.stem', stem));
      const white = nCounterByBooleans(m.byName.n.contours, m.metrics.xHeight, engine);
      expect(Math.abs(m.spacing.counterArea - white) / white, `stem ${stem}`).toBeLessThan(0.002);
    }
  });
});

describe('side classes', () => {
  it('give every side of every lowercase letter exactly one class', () => {
    for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
      for (const side of ['left', 'right'] as const) {
        const c = sideClassOf(letter, side);
        expect(c.side).toBe(side);
        expect(c.members).toContain(letter);
        const listed = SIDE_CLASSES.filter((k) => k.side === side && k.members.includes(letter));
        expect(listed.length, `${letter} ${side}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('follow the plan: sides built from the same part share one class', () => {
    // Phase 3: u left the x-height stem class. It is the n turned over, so its left side is
    // the n's landing curve and holds more white than a stem (DECISIONS.md, phase 3).
    // Phase 8 adds the dotless i, which is the i's stem without its dot.
    expect(sideClassOf('n', 'left').members).toEqual(['n', 'm', 'r', 'i', 'j', 'p', 'ı']);
    expect(sideClassOf('u', 'left').members).toEqual(['u']);
    expect(sideClassOf('h', 'left').members).toEqual(['h', 'b', 'k', 'l']);
    expect(sideClassOf('n', 'right').members).toEqual(['n', 'm', 'h']);
    expect(sideClassOf('u', 'right').members).toEqual(['i', 'l', 'd', 'q', 'u', 'ı']);
    // Phase 5: the bowls of b d p q are built from arches, not from the o, so they share
    // among themselves (DECISIONS.md, phase 5).
    expect(sideClassOf('o', 'left').members).toEqual(['o', 'c', 'e']);
    expect(sideClassOf('o', 'right').members).toEqual(['o']);
    expect(sideClassOf('d', 'left').members).toEqual(['d', 'q']);
    expect(sideClassOf('b', 'right').members).toEqual(['b', 'p']);
    for (const unique of ['a', 's', 'f', 't', 'g', 'v', 'w', 'x', 'y', 'z']) {
      expect(sideClassOf(unique, 'left').members).toEqual([unique]);
      expect(sideClassOf(unique, 'right').members).toEqual([unique]);
    }
    for (const unique of ['c', 'e', 'r', 'k']) expect(sideClassOf(unique, 'right').members).toEqual([unique]);
  });
});

describe('spacing in the model', () => {
  const base = buildModel(defaultProject());

  it('spaces every letter with whole-unit left sidebearings and advances, as a font stores them', async () => {
    for (const l of base.letters) {
      for (const v of [l.lsb, l.advance]) expect(Number.isInteger(v), `${l.name} ${v}`).toBe(true);
    }
    const font = parse(buildOtf(toFontSource(base), await nodeEngine()));
    for (const l of base.letters) expect(font.charToGlyph(l.name).advanceWidth).toBe(l.advance);
    expect(font.charToGlyph(' ').advanceWidth).toBe(base.space);
  });

  it('ties the target area to the n counter by the space ratio', () => {
    const r = createResolver(defaultProject());
    expect(base.spacing.target).toBeCloseTo(r.get('spacing.spaceRatio') * base.spacing.counterArea, 6);
    expect(base.spacing.depth).toBeCloseTo(r.get('spacing.depth') * r.get('metrics.xHeight'), 9);
    expect(base.spacing.zone).toEqual({ bottom: -r.get('spacing.zoneOvershoot'), top: 500 + r.get('spacing.zoneOvershoot') });
  });

  it('keeps the phase 1 spacing of the n at the defaults, to within a unit', () => {
    // The space ratio default was chosen so the n keeps the left sidebearing phase 1
    // gave it: a quarter of the counter width, 70 units.
    expect(Math.abs(base.byName.n.lsb - 70)).toBeLessThanOrEqual(1);
  });

  it('opens with the counters: a wider counter loosens every side', () => {
    const wide = buildModel(setValue(defaultProject(), 'proportion.counterWidth', 340));
    expect(wide.spacing.counterArea).toBeGreaterThan(base.spacing.counterArea);
    for (const name of ['n', 'o']) {
      for (const side of ['left', 'right'] as const) {
        expect(wide.byName[name].sides[side].auto, `${name} ${side}`).toBeGreaterThan(base.byName[name].sides[side].auto);
      }
    }
  });

  it('follows the n counter: a change to the n arch moves the spacing of the o', () => {
    const deep = buildModel(setValue(defaultProject(), 'traits.joinDepth', 0.4));
    expect(deep.spacing.counterArea).not.toBeCloseTo(base.spacing.counterArea, 0);
    expect(deep.byName.o.sides.left.auto).not.toBeCloseTo(base.byName.o.sides.left.auto, 3);
  });

  it('tightens or loosens the whole font evenly with the space ratio', () => {
    const loose = buildModel(setValue(defaultProject(), 'spacing.spaceRatio', createResolver(defaultProject()).get('spacing.spaceRatio') * 1.2));
    const H = base.spacing.zone.top - base.spacing.zone.bottom;
    for (const name of ['n', 'o']) {
      for (const side of ['left', 'right'] as const) {
        // Every side gains the same white: 20% of the target.
        const gained = (loose.byName[name].sides[side].auto - base.byName[name].sides[side].auto) * H;
        expect(gained / (base.spacing.target * 0.2), `${name} ${side}`).toBeCloseTo(1, 6);
      }
    }
  });

  it('sets the word space from its own parameter, which starts from the n counter width', () => {
    expect(base.space).toBe(Math.round(280 * 0.93));
    expect(buildModel(setValue(defaultProject(), 'spacing.wordSpace', 300)).space).toBe(300);
  });

  it('moves every letter of a side class with a class offset, and one letter with a letter offset', () => {
    let p = storeSideOffset(defaultProject(), 'class', 'n', 'left', 6);
    expect(p.sideClasses).toEqual({ 'xstem-left': 6 });
    let m = buildModel(p);
    expect(m.byName.n.lsb).toBe(base.byName.n.lsb + 6);
    expect(m.byName.n.sides.left.classOffset).toBe(6);
    expect(m.byName.o.lsb).toBe(base.byName.o.lsb);
    p = storeSideOffset(p, 'letter', 'n', 'left', -2);
    expect(p.letters.n.spacing).toEqual({ left: -2 });
    m = buildModel(p);
    expect(m.byName.n.lsb).toBe(base.byName.n.lsb + 4);
    expect(countChanges(p)).toBe(2);
    p = storeSideOffset(storeSideOffset(p, 'class', 'n', 'left', undefined), 'letter', 'n', 'left', undefined);
    expect(p).toEqual(defaultProject());
  });

  it('measures a letter that carries its own shape on itself, and still applies its class offset (phase 5)', () => {
    expect(base.byName.m.sides.right.measuredOn).toBe('n');
    let p = storeLetterOffset(defaultProject(), 'm', 'arch.width', -60);
    p = storeSideOffset(p, 'class', 'n', 'right', 4);
    const m = buildModel(p);
    expect(m.byName.m.sides.right.measuredOn).toBe('m');
    expect(m.byName.m.sides.right.classOffset).toBe(4);
    expect(m.byName.h.sides.right.measuredOn).toBe('n');
    // Another construction: the tailed l's right side is a hook, not a stem.
    const l = buildModel(storeRecipe(defaultProject(), 'l', 'tailed'));
    expect(l.byName.l.sides.right.measuredOn).toBe('l');
    expect(l.byName.l.sides.right.auto).not.toBeCloseTo(base.byName.l.sides.right.auto, 0);
  });

  it('stores a unique side\'s offset on the letter, since its class has one member', () => {
    const p = storeSideOffset(defaultProject(), 'class', 's', 'right', 5);
    expect(p.sideClasses).toBeUndefined();
    expect(p.letters.s.spacing).toEqual({ right: 5 });
  });
});
