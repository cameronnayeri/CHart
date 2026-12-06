// The project file: what is stored, and that anything read from disk becomes a valid project.

import { describe, expect, it } from 'vitest';
import { defaultProject, sanitizeProject, serializeProject, PROJECT_VERSION } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { storeLetterOffset } from '../src/core/project.ts';
import { buildModel } from '../src/core/assemble.ts';

describe('project file', () => {
  it('starts almost empty: only the version, the brief and the units per em', () => {
    expect(defaultProject()).toEqual({
      version: PROJECT_VERSION, brief: { use: '', size: 10 }, metrics: { upm: 1000 },
      weight: {}, proportion: {}, traits: {}, parts: {}, letters: {}, spacing: {},
    });
  });

  it('survives a save and a load unchanged', () => {
    let p = setValue(defaultProject(), 'weight.stem', 96);
    p = setValue(p, 'traits.tension', 0.3);
    p = setValue(p, 'arch.apexShift', 0.04);
    p = storeLetterOffset(p, 'm', 'arch.width', -70);
    p.brief = { use: 'book text', size: 10 };
    const text = serializeProject(p);
    expect(sanitizeProject(JSON.parse(text))).toEqual(p);
    expect(serializeProject(sanitizeProject(JSON.parse(text)))).toBe(text);
  });

  it('reads the example file from PLAN.md, keeping what this phase knows', () => {
    const plan = {
      version: 1,
      brief: { use: 'book text', size: 10 },
      metrics: { upm: 1000, xHeight: 500, ascender: 740, descender: -220 },
      weight: { stem: 84, contrast: 0.86 },
      traits: { tension: 0.58, joinDepth: 0.3, aperture: 0.4 },
      parts: { arch: { adjust: { apexShift: 0.04 }, nodes: { 'inner.apex': { dx: 0.01, dy: -0.02 } } } },
      letters: { m: { recipe: 'default', offsets: { 'arch.width': -70 }, spacing: { right: -4 } } },
      spacing: { spaceRatio: 0.42, depth: 0.15, zoneOvershoot: 0.1 },
    };
    const p = sanitizeProject(plan);
    expect(p.weight).toEqual({ stem: 84, contrast: 0.86 });
    expect(p.traits).toEqual({ tension: 0.58, joinDepth: 0.3, aperture: 0.4 }); // aperture arrived in phase 3, with c and e
    expect(p.parts.arch).toEqual(plan.parts.arch);
    expect(p.letters.m).toEqual(plan.letters.m);
    expect(p.spacing).toEqual(plan.spacing);
  });

  it('opens damaged files instead of failing', () => {
    for (const junk of [null, 42, 'text', [], { metrics: 'no' }, { weight: { stem: 'heavy', contrast: NaN } }, { parts: { arch: { adjust: { width: {} } } } }]) {
      const p = sanitizeProject(junk);
      expect(p).toEqual(defaultProject());
      expect(() => buildModel(p)).not.toThrow();
    }
    expect(sanitizeProject({ weight: { stem: 90, madeUp: 3 } }).weight).toEqual({ stem: 90 });
  });
});
