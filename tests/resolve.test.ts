// Inherit-plus-offset resolution: default, then the shared difference, then one letter's offset.

import { describe, expect, it } from 'vitest';
import { defaultProject, storeLetterOffset, countChanges } from '../src/core/project.ts';
import { createResolver, resetValue, resolveAll, setLetterValue, setValue } from '../src/core/resolve.ts';
import { SCHEMA } from '../src/core/schema.ts';

describe('resolver', () => {
  it('gives schema defaults for an empty project', () => {
    const r = createResolver(defaultProject());
    expect(r.get('metrics.xHeight')).toBe(500);
    expect(r.get('weight.stem')).toBe(84);
    expect(r.get('metrics.overshoot')).toBe(10); // 2% of x-height
    expect(r.get('arch.width')).toBe(280); // counter width
    expect(r.get('round.width')).toBeCloseTo(280 * 1.14, 9);
    const all = resolveAll(defaultProject());
    expect(Object.keys(all)).toHaveLength(SCHEMA.length);
    for (const v of Object.values(all)) expect(Number.isFinite(v)).toBe(true);
  });

  it('stores Font and Traits values as the value, and part values as an adjustment', () => {
    let p = setValue(defaultProject(), 'weight.stem', 100);
    expect(p.weight).toEqual({ stem: 100 });
    p = setValue(p, 'arch.width', 300);
    expect(p.parts.arch!.adjust).toEqual({ width: 20 });
    expect(createResolver(p).get('arch.width')).toBe(300);
  });

  it('carries a change down: formulas follow the level above', () => {
    let p = setValue(defaultProject(), 'metrics.xHeight', 600);
    expect(createResolver(p).get('metrics.overshoot')).toBe(12);
    p = setValue(p, 'proportion.counterWidth', 300);
    const r = createResolver(p);
    expect(r.get('arch.width')).toBe(300);
    expect(r.get('round.width')).toBeCloseTo(342, 9);
  });

  it('keeps a part adjustment when the level above moves (the plan\'s worked example)', () => {
    // The n arch is 20 wider than the font's counter. Widen the counter and it stays 20 wider.
    let p = setValue(defaultProject(), 'arch.width', 300);
    p = setValue(p, 'proportion.counterWidth', 320);
    expect(createResolver(p).get('arch.width')).toBe(340);
    // The m carries -70. It follows the n and keeps its offset.
    p = storeLetterOffset(p, 'm', 'arch.width', -70);
    expect(createResolver(p, 'm').get('arch.width')).toBe(270);
    p = setValue(p, 'arch.width', 360);
    expect(createResolver(p, 'm').get('arch.width')).toBe(290);
    expect(createResolver(p, 'n').get('arch.width')).toBe(360);
    // Delete the offset and the m is the n again.
    p = storeLetterOffset(p, 'm', 'arch.width', undefined);
    expect(createResolver(p, 'm').get('arch.width')).toBe(360);
    expect(p.letters).toEqual({});
  });

  it('lets a letter offset a trait, which reaches that letter\'s part defaults only', () => {
    let p = storeLetterOffset(defaultProject(), 'o', 'proportion.counterWidth', 20);
    expect(createResolver(p, 'o').get('round.width')).toBeCloseTo(300 * 1.14, 9);
    expect(createResolver(p, 'n').get('arch.width')).toBe(280);
    expect(createResolver(p).get('round.width')).toBeCloseTo(280 * 1.14, 9);
    p = setLetterValue(p, 'o', 'proportion.counterWidth', 280);
    expect(p.letters).toEqual({});
  });

  it('explains each value: inherited, shared, offset and whether it was changed', () => {
    let p = setValue(defaultProject(), 'arch.apexShift', 0.2);
    p = storeLetterOffset(p, 'h', 'arch.apexShift', -0.05);
    const e = createResolver(p, 'h').explain('arch.apexShift');
    expect(e.inherited).toBe(0.12);
    expect(e.shared).toBeCloseTo(0.2, 9);
    expect(e.offset).toBe(-0.05);
    expect(e.value).toBeCloseTo(0.15, 9);
    expect(e.changed).toBe(true);
    expect(e.offsetChanged).toBe(true);
    expect(createResolver(p).explain('weight.stem').changed).toBe(false);
  });

  it('stores nothing when a value is set back to what it inherits, and reset removes it', () => {
    let p = setValue(defaultProject(), 'traits.tension', 0.5);
    expect(countChanges(p)).toBe(1);
    p = setValue(p, 'traits.tension', 0.15);
    expect(p).toEqual(defaultProject());
    p = resetValue(setValue(p, 'round.width', 400), 'round.width');
    expect(p).toEqual(defaultProject());
  });

  it('ignores values that are not numbers and never changes the project it was given', () => {
    const p = defaultProject();
    const frozen = JSON.stringify(p);
    expect(setValue(p, 'weight.stem', NaN)).toBe(p);
    setValue(p, 'weight.stem', 120);
    setValue(p, 'arch.width', 120);
    expect(JSON.stringify(p)).toBe(frozen);
  });

  it('rounds stored values to the precision shown, so files stay tidy', () => {
    const p = setValue(defaultProject(), 'weight.contrast', 0.1 + 0.2);
    expect(p.weight.contrast).toBe(0.3);
  });
});

// Phase 3: the order every value resolves in, from the schema to one letter.
//
//   default (number or formula of the levels above)
//   + part adjustment          every letter using the part
//   + letter offset            one letter
//
// The plan's starting offsets (m narrower than n, ...) are ordinary letter offsets that
// the presets of phase 5 will write into a new font, so they need no level of their own.
describe('resolution order', () => {
  it('applies the levels in order, each on top of the one before', () => {
    let p = setValue(defaultProject(), 'proportion.counterWidth', 300); // level 1
    p = setValue(p, 'arch.width', 320); // level 3: +20 on the part
    p = storeLetterOffset(p, 'm', 'arch.width', -50); // level 4
    const e = createResolver(p, 'm').explain('arch.width');
    expect(e.inherited).toBe(300); // the formula: counter width
    expect(e.shared).toBe(320); // plus the part adjustment
    expect(e.offset).toBe(-50);
    expect(e.value).toBe(270);
    // A later change at level 1 passes through the part adjustment and the letter offset.
    const q = setValue(p, 'proportion.counterWidth', 340);
    expect(createResolver(q, 'm').get('arch.width')).toBe(310);
    expect(createResolver(q).get('arch.width')).toBe(360);
  });

  it('gives the font-wide value to the font and every other letter, and the letter value only to the letter', () => {
    const p = storeLetterOffset(defaultProject(), 'm', 'arch.width', -50);
    expect(createResolver(p).get('arch.width')).toBe(280);
    for (const l of ['n', 'h', 'r', 'u']) expect(createResolver(p, l).get('arch.width'), l).toBe(280);
    expect(createResolver(p, 'm').get('arch.width')).toBe(230);
  });

  it('lets a letter offset on a level above reach the part formulas of that letter only', () => {
    const p = storeLetterOffset(defaultProject(), 'm', 'proportion.counterWidth', 30);
    expect(createResolver(p, 'm').get('arch.width')).toBe(310);
    expect(createResolver(p, 'h').get('arch.width')).toBe(280);
    // An offset on the part value itself comes after the formula, so both add up.
    const q = storeLetterOffset(p, 'm', 'arch.width', -10);
    expect(createResolver(q, 'm').get('arch.width')).toBe(300);
  });

  it('removes nothing but the offset when reset, so the letter takes the shared value again', () => {
    let p = setValue(defaultProject(), 'arch.width', 300);
    p = storeLetterOffset(p, 'm', 'arch.width', -70);
    p = storeLetterOffset(p, 'm', 'arch.width', undefined);
    expect(p.parts.arch!.adjust).toEqual({ width: 20 });
    expect(createResolver(p, 'm').get('arch.width')).toBe(300);
  });

  it('counts a letter offset as a change', () => {
    expect(countChanges(defaultProject())).toBe(0);
    expect(countChanges(storeLetterOffset(defaultProject(), 'm', 'arch.width', -50))).toBe(1);
  });
});
