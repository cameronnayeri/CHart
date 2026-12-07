// Phase 7: capitals and figures (PLAN.md: "Cap metrics, cap parts and recipes for A to
// Z, figures 0 to 9, a cap-to-lowercase weight relation, spacing zones for caps").
// Done when: A to Z and 0 to 9 exist in both presets and proof evenly beside the
// lowercase. The spacing half is in tests/spacing-even.test.ts; the lowercase is held
// unchanged by the phase 5 golden files in tests/golden.test.ts.

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'opentype.js';
import { CAPS, FIGURES, LETTERS, buildModel, toFontSource } from '../src/core/assemble.ts';
import { toSvgPath, bounds } from '../src/core/geometry.ts';
import { buildOtf } from '../src/core/otf.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { type Project, defaultProject } from '../src/core/project.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { SCHEMA } from '../src/core/schema.ts';
import { checkLetter, checkPart, rng } from './part-checks.ts';
import { nodeEngine, repoRoot } from './helpers.ts';

const CASES: [string, Project][] = [['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project])];
const NEW: string[] = [...CAPS, ...FIGURES];

/** Problems with the capitals and figures of a model. */
function problems(p: Project): string[] {
  const m = buildModel(p);
  return NEW.flatMap((c) => {
    const l = m.byName[c];
    if (!l) return [`${c} is missing`];
    return [...checkLetter(l), ...l.parts.flatMap((x) => checkPart(x.shape).map((y) => `${c} ${x.key} ${y}`))];
  });
}

describe('the capitals and figures', () => {
  it('are A to Z and 0 to 9, after the lowercase, which is unchanged', () => {
    expect(CAPS.join('')).toHaveLength(26);
    expect([...CAPS].sort().join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect([...FIGURES].sort().join('')).toBe('0123456789');
    const m = buildModel(defaultProject());
    expect(m.letters.map((l) => l.name)).toEqual([...LETTERS]);
    expect(m.caps.map((l) => l.name)).toEqual([...CAPS]);
    expect(m.figures.map((l) => l.name)).toEqual([...FIGURES]);
    // Phase 8 adds punctuation, symbols, marks and accented letters after these.
    expect(m.glyphs.slice(0, 62).map((l) => l.name)).toEqual([...LETTERS, ...CAPS, ...FIGURES]);
  });

  it.each(CASES)('exist and are sound in %s, with nothing held', (_, p) => {
    expect(problems(p)).toEqual([]);
    const m = buildModel(p);
    expect(m.limits.filter((l) => NEW.includes(l.split(' ')[0])), _).toEqual([]);
  });

  it('stand on the cap height and the figure height', () => {
    const m = buildModel(defaultProject());
    const r = createResolver(defaultProject());
    const C = r.get('metrics.capHeight'), F = r.get('metrics.figureHeight'), os = r.get('metrics.overshoot');
    for (const c of 'HEFIKLMNTZ') expect(bounds(m.byName[c].contours).yMax, c).toBeCloseTo(C, 6);
    for (const c of 'OCGQS') expect(bounds(m.byName[c].contours).yMax, c).toBeCloseTo(C + os, 0);
    for (const c of '147') expect(bounds(m.byName[c].contours).yMax, c).toBeCloseTo(F, 6);
    for (const c of 'HEOZ01478') expect(Math.max(bounds(m.byName[c].contours).yMin, -os - 1e-6), c).toBeLessThanOrEqual(0);
    const raised = buildModel(setValue(defaultProject(), 'metrics.capHeight', C + 40));
    expect(bounds(raised.byName.H.contours).yMax).toBeCloseTo(C + 40, 6);
    expect(raised.byName.n.contours).toEqual(m.byName.n.contours);
    // Figures are lining by default: their height is the cap height until set on its own.
    expect(bounds(raised.byName['1'].contours).yMax).toBeCloseTo(C + 40, 6);
    // Set on their own, they stay put when the cap height moves. (A value equal to the
    // default is not stored, so the figures are pinned a little lower here.)
    const own = setValue(defaultProject(), 'metrics.figureHeight', F - 20);
    const pinned = buildModel(setValue(own, 'metrics.capHeight', C + 40));
    expect(pinned.byName['1'].contours).toEqual(buildModel(own).byName['1'].contours);
    expect(bounds(pinned.byName['1'].contours).yMax).toBeCloseTo(F - 20, 6);
    expect(bounds(pinned.byName.H.contours).yMax).toBeCloseTo(C + 40, 6);
  });

  it('take their stems from the lowercase stem by the cap weight ratio', () => {
    const p = setValue(setValue(defaultProject(), 'weight.stem', 90), 'weight.capRatio', 1.1);
    const H = buildModel(p).byName.H.parts.find((x) => x.type === 'stem')!;
    const n = H.shape.edges[0].nodes;
    expect(n[1].at.x - n[0].at.x).toBeCloseTo(99, 6);
  });

  it('widen with the cap counter width, and leave the lowercase alone', () => {
    const base = buildModel(defaultProject());
    const wide = buildModel(setValue(defaultProject(), 'proportion.capWidth', createResolver(defaultProject()).get('proportion.capWidth') + 60));
    for (const c of 'HNOUD') expect(wide.byName[c].width, c).toBeGreaterThan(base.byName[c].width);
    for (const l of LETTERS) expect(wide.byName[l].advance, l).toBe(base.byName[l].advance);
  });

  it('go into the fonts under their production names', async () => {
    const m = buildModel(defaultProject());
    const src = toFontSource(m);
    const names = src.glyphs.map((g) => g.name);
    for (const c of CAPS) expect(names).toContain(c);
    expect(names).toEqual(expect.arrayContaining(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']));
    expect(src.glyphs.find((g) => g.name === 'seven')!.unicodes).toEqual([0x37]);
    expect(src.capHeight).toBe(Math.round(createResolver(defaultProject()).get('metrics.capHeight')));
    const ufo = writeUfo(src);
    expect(ufo['glyphs/A_.glif']).toContain('<unicode hex="0041"/>');
    expect(ufo['glyphs/zero.glif']).toContain('<unicode hex="0030"/>');
    const font = parse(buildOtf(src, await nodeEngine()));
    for (const c of [...CAPS, ...FIGURES]) expect(font.charToGlyph(c).advanceWidth, c).toBe(m.byName[c].advance);
  });
});

describe('capitals and figures across the parameters', () => {
  it.each(SCHEMA.map((d) => [d.id, d] as const))('stay sound as %s runs across its soft range and 50% past each end', (id, def) => {
    const span = def.soft[1] - def.soft[0];
    for (let i = -5; i <= 15; i += 2) {
      const v = def.soft[0] + (span * i) / 10;
      expect(problems(setValue(defaultProject(), id, v)), `${id} = ${v}`).toEqual([]);
    }
  });

  it('stay sound for 400 random projects inside the soft ranges', () => {
    const rand = rng(11);
    for (let i = 0; i < 400; i++) {
      let p = defaultProject();
      for (const def of SCHEMA) if (rand() < 0.6) p = setValue(p, def.id, def.soft[0] + (def.soft[1] - def.soft[0]) * rand());
      expect(problems(p), JSON.stringify(p)).toEqual([]);
    }
  });
});

// Golden outlines of the capitals and figures, beside the phase 5 lowercase ones.
// After an intended change: UPDATE_GOLDEN=1 npx vitest run tests/caps.test.ts
describe('golden capitals and figures', () => {
  const round = (path: string) => path.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, (n) => {
    const v = Math.round(Number(n) * 100) / 100;
    return String(Object.is(v, -0) ? 0 : v);
  });
  it.each(CASES)('%s matches the stored outlines and spacing', (name, p) => {
    const m = buildModel(p);
    const now = Object.fromEntries(NEW.map((c) => [c, { advance: m.byName[c].advance, lsb: m.byName[c].lsb, outline: round(toSvgPath(m.byName[c].contours, false)) }]));
    const file = join(repoRoot, 'tests/golden', `${name}-caps.json`);
    if (process.env.UPDATE_GOLDEN) writeFileSync(file, JSON.stringify(now, null, 1) + '\n');
    expect(existsSync(file), `${file} is missing: run with UPDATE_GOLDEN=1 once`).toBe(true);
    expect(now).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  });
});
