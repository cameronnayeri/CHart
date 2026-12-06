// The schema is the single list the interface, the resolver and the tests are built from.

import { describe, expect, it } from 'vitest';
import { SCHEMA, PART_TYPES, FONT_SECTIONS, decimals, paramDef, splitId } from '../src/core/schema.ts';
import { defaultProject } from '../src/core/project.ts';
import { createResolver } from '../src/core/resolve.ts';

describe('parameter schema', () => {
  it('has unique ids, each in a known section', () => {
    const ids = SCHEMA.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of SCHEMA) {
      const [section, key] = splitId(d.id);
      expect(key.length).toBeGreaterThan(0);
      if (d.group === 'Part') {
        expect(d.part).toBe(section);
        expect(PART_TYPES).toContain(d.part);
      } else {
        expect(FONT_SECTIONS as readonly string[]).toContain(section);
        expect(d.part).toBeUndefined();
      }
    }
  });

  it('names every parameter, says what it does and gives a usable range', () => {
    const r = createResolver(defaultProject());
    for (const d of SCHEMA) {
      expect(d.label.length, d.id).toBeGreaterThan(0);
      expect(d.help.length, d.id).toBeGreaterThan(10);
      expect(d.soft[0], d.id).toBeLessThan(d.soft[1]);
      expect(d.step, d.id).toBeGreaterThan(0);
      const v = r.get(d.id);
      expect(v, `${d.id} default inside its soft range`).toBeGreaterThanOrEqual(d.soft[0]);
      expect(v, `${d.id} default inside its soft range`).toBeLessThanOrEqual(d.soft[1]);
      if (typeof d.default === 'function') expect(d.formula, `${d.id} formula in words`).toBeTruthy();
    }
  });

  it('lists levels in resolution order: Font, then Traits, then Part, then Spacing', () => {
    // Spacing was added in phase 2. It is read after the letters are drawn.
    const order = { Font: 0, Traits: 1, Part: 2, Spacing: 3 };
    const levels = SCHEMA.map((d) => order[d.group]);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('shows the plan\'s thirteen parameters by default from phase 3', () => {
    // Phase 1 showed ten, all Font or Traits. Phase 2 added the space ratio, phase 3
    // aperture and terminal angle, once c, e and r gave them something to move.
    const shown = SCHEMA.filter((d) => d.defaultView);
    expect(shown.map((d) => d.id)).toEqual([
      'metrics.xHeight', 'metrics.ascender', 'metrics.descender', 'weight.stem', 'weight.contrast',
      'proportion.counterWidth', 'traits.tension', 'traits.agreement', 'traits.joinDepth', 'traits.joinThinning',
      'traits.aperture', 'traits.terminalAngle',
      'spacing.spaceRatio',
    ]);
  });

  it('shows whole units for unit parameters and two decimals for ratios', () => {
    expect(decimals(paramDef('weight.stem'))).toBe(0);
    expect(decimals(paramDef('weight.contrast'))).toBe(2);
    expect(() => paramDef('nope.nothing')).toThrow();
  });
});
