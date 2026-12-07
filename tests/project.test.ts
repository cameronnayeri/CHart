// The project file: what is stored, and that anything read from disk becomes a valid project.

import { describe, expect, it } from 'vitest';
import { defaultProject, sanitizeProject, serializeProject, PROJECT_VERSION } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { storeLetterOffset, storeRecipe, resetLetter, countChanges } from '../src/core/project.ts';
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

// Phase 5: a letter's construction (PLAN.md, "Alternates").
describe('alternates in the project', () => {
  it('stores a chosen construction on the letter, and the default as nothing', () => {
    const p = storeRecipe(defaultProject(), 'a', 'double');
    expect(p.letters.a).toEqual({ recipe: 'double' });
    expect(countChanges(p)).toBe(1);
    expect(sanitizeProject(JSON.parse(serializeProject(p)))).toEqual(p);
    expect(storeRecipe(p, 'a', 'single')).toEqual(defaultProject());
    expect(storeRecipe(p, 'a', undefined)).toEqual(defaultProject());
    expect(() => storeRecipe(defaultProject(), 'a', 'triple')).toThrow();
    expect(() => storeRecipe(defaultProject(), 'n', 'double')).toThrow();
  });

  it('keeps the construction when the letter is reset: it is a choice, not an edit', () => {
    let p = storeRecipe(defaultProject(), 'l', 'tailed');
    p = storeLetterOffset(p, 'l', 'hook.reach', 20);
    expect(resetLetter(p, 'l').letters.l).toEqual({ recipe: 'tailed' });
  });

  it('builds each construction with its own parts', () => {
    const parts = (p: ReturnType<typeof defaultProject>, l: string) => buildModel(p).byName[l].parts.map((x) => x.type);
    expect(parts(defaultProject(), 'a')).toEqual(['stem', 'bowl']);
    expect(parts(storeRecipe(defaultProject(), 'a', 'double'), 'a')).toEqual(['hook', 'stem', 'bowl']);
    expect(parts(storeRecipe(defaultProject(), 'l', 'tailed'), 'l')).toEqual(['hook', 'stem']);
    expect(parts(storeRecipe(defaultProject(), 't', 'straight'), 't')).toEqual(['stem', 'crossbar']);
  });
});
