// Done when: golden tests are stored (PLAN.md, phase 5, and "Testing": "Golden tests
// store the full lowercase outlines of both presets and fail on any unintended change").
//
// Every preset, and the blank font, is built and each letter's outline, advance and
// left sidebearing compared with tests/golden/<name>.json. Coordinates are rounded to
// a hundredth of a unit, so the files only change when a shape does.
//
// After an intended change, look at the letters, then rewrite the files with
//   UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts
// and say in DECISIONS.md what changed and why.

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel } from '../src/core/assemble.ts';
import { toSvgPath } from '../src/core/geometry.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { defaultProject, type Project } from '../src/core/project.ts';
import { repoRoot } from './helpers.ts';

interface Golden { [letter: string]: { advance: number; lsb: number; outline: string } }

const round = (path: string) => path.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, (n) => {
  const v = Math.round(Number(n) * 100) / 100;
  return String(Object.is(v, -0) ? 0 : v);
});

function golden(p: Project): Golden {
  const m = buildModel(p);
  const out: Golden = {};
  for (const l of m.letters) out[l.name] = { advance: l.advance, lsb: l.lsb, outline: round(toSvgPath(l.contours, false)) };
  return out;
}

const cases: [string, Project][] = [['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project])];

describe('golden outlines', () => {
  it.each(cases)('%s: a to z exists and matches the stored outlines and spacing', (name, project) => {
    const now = golden(project);
    expect(Object.keys(now).sort().join('')).toBe('abcdefghijklmnopqrstuvwxyz');
    const file = join(repoRoot, 'tests/golden', `${name}.json`);
    if (process.env.UPDATE_GOLDEN) writeFileSync(file, JSON.stringify(now, null, 1) + '\n');
    expect(existsSync(file), `${file} is missing: run with UPDATE_GOLDEN=1 once`).toBe(true);
    const stored: Golden = JSON.parse(readFileSync(file, 'utf8'));
    for (const letter of Object.keys(stored)) {
      expect(now[letter]?.advance, `${name} ${letter} advance`).toBe(stored[letter].advance);
      expect(now[letter]?.lsb, `${name} ${letter} lsb`).toBe(stored[letter].lsb);
      expect(now[letter]?.outline, `${name} ${letter} outline`).toBe(stored[letter].outline);
    }
    expect(Object.keys(now).sort()).toEqual(Object.keys(stored).sort());
  });

  it('builds every preset without a hold', () => {
    for (const [name, p] of cases) expect(buildModel(p).limits, name).toEqual([]);
  });

  it('keeps the blank font free of starting offsets, and gives every preset the same set', () => {
    expect(defaultProject().letters).toEqual({});
    for (const p of PRESETS) {
      const letters = presetProject(p.id).letters;
      // The g's longer tail was a starting offset until the review after phase 7; its recipe draws it now.
      expect(Object.keys(letters).sort(), p.id).toEqual(['c', 'm', 'r', 't', 'u']);
      expect(letters.m.offsets!['arch.width'], p.id).toBeLessThan(0);
      expect(letters.r.offsets!['arch.width'], p.id).toBeLessThan(letters.m.offsets!['arch.width']);
      expect(letters.t.offsets!['metrics.ascender'], p.id).toBeLessThan(0);
    }
  });
});
