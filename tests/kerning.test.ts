// Phase 8: kerning (PLAN.md: "Kerning with side classes as groups, edited in the word
// strip, exported as a kern feature"). Done when: kerning works in the exported font.
//
// Here: the groups, the order a pair is looked up in, storage, the live font's GPOS
// table, and the release fonts from fontmake shaped with HarfBuzz. Editing in the word
// strip is in tests/app-kerning.test.ts.

import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse } from 'opentype.js';
import { buildModel, toFontSource } from '../src/core/assemble.ts';
import { kernGroupOf, kernGroups, kernBetween, kernKey, storeKern, kernPairs } from '../src/core/kerning.ts';
import { buildOtf, fontFileName } from '../src/core/otf.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { fontInfoOf } from '../src/core/naming.ts';
import { presetProject } from '../src/core/presets.ts';
import { type Project, defaultProject, sanitizeProject, serializeProject, storeFontInfo } from '../src/core/project.ts';
import { findFontmake, buildWithFontmake } from '../server/fontmake.ts';
import { checkFonts, nodeEngine, repoRoot, venvPython } from './helpers.ts';

const outDir = join(repoRoot, 'build/test/kerning');

/** A project with a few pairs at each level of the lookup. */
function kerned(base: Project = defaultProject()): Project {
  let p = base;
  const m = buildModel(p);
  p = storeKern(p, kernKey(m, 'A', 'V', 'group'), -60);
  p = storeKern(p, kernKey(m, 'T', 'o', 'group'), -70);
  p = storeKern(p, kernKey(m, 'T', 'e', 'glyph'), -40); // an exception inside the T|o-group pair
  p = storeKern(p, kernKey(m, 'r', '.', 'group'), -45);
  p = storeKern(p, kernKey(m, 'L', 'T', 'glyph'), -80);
  return p;
}

describe('kerning groups', () => {
  const m = buildModel(defaultProject());

  it('are the side classes, so letters built from the same part kern together', () => {
    // The first glyph of a pair kerns by its right side, the second by its left.
    expect(kernGroupOf(m, 'n', 'right')).toBe(kernGroupOf(m, 'h', 'right'));
    expect(kernGroupOf(m, 'o', 'left')).toBe(kernGroupOf(m, 'c', 'left'));
    expect(kernGroupOf(m, 'o', 'left')).toBe(kernGroupOf(m, 'e', 'left'));
    expect(kernGroupOf(m, 'H', 'left')).toBe(kernGroupOf(m, 'B', 'left'));
    expect(kernGroupOf(m, 'o', 'left')).not.toBe(kernGroupOf(m, 'n', 'left'));
  });

  it('take in the accented forms of their letters', () => {
    expect(kernGroupOf(m, 'é', 'left')).toBe(kernGroupOf(m, 'e', 'left'));
    expect(kernGroupOf(m, 'Á', 'right')).toBe(kernGroupOf(m, 'A', 'right'));
    expect(kernGroupOf(m, 'Å', 'left')).toBe(kernGroupOf(m, 'A', 'left'));
    const groups = kernGroups(m);
    const second = groups.second[kernGroupOf(m, 'o', 'left')];
    // (The d and q kern with their own bowls: their left side is the bowl class, not the o's.)
    for (const c of 'oceòóôõöçè') expect(second, c).toContain(c);
    // Every glyph is in exactly one group on each side.
    for (const side of ['first', 'second'] as const) {
      const all = Object.values(groups[side]).flat();
      expect(new Set(all).size).toBe(all.length);
    }
  });
});

describe('a kerning pair', () => {
  const p = kerned();
  const m = buildModel(p);

  it('applies to every pair of glyphs in its two groups', () => {
    expect(kernBetween(p, m, 'A', 'V')).toBe(-60);
    expect(kernBetween(p, m, 'Á', 'V')).toBe(-60);
    expect(kernBetween(p, m, 'T', 'o')).toBe(-70);
    expect(kernBetween(p, m, 'T', 'c')).toBe(-70);
    expect(kernBetween(p, m, 'T', 'ö')).toBe(-70);
    expect(kernBetween(p, m, 'r', '.')).toBe(-45);
    expect(kernBetween(p, m, 'n', 'o')).toBe(0);
  });

  it('gives way to a pair of the glyphs themselves (an exception)', () => {
    expect(kernBetween(p, m, 'T', 'e')).toBe(-40);
    expect(kernBetween(p, m, 'T', 'é')).toBe(-70);
    expect(kernBetween(p, m, 'L', 'T')).toBe(-80);
  });

  it('is stored by its key, removed by storing nothing, and kept through saving and reading', () => {
    expect(Object.keys(p.kerning!)).toHaveLength(5);
    const back = sanitizeProject(JSON.parse(serializeProject(p)));
    expect(back.kerning).toEqual(p.kerning);
    expect(serializeProject(back)).toBe(serializeProject(p));
    const removed = storeKern(p, kernKey(m, 'A', 'V', 'group'), undefined);
    expect(kernBetween(removed, m, 'A', 'V')).toBe(0);
    expect(storeKern(defaultProject(), kernKey(m, 'A', 'V', 'group'), 0).kerning).toBeUndefined();
    // A key naming no group or glyph is dropped when the file is read.
    expect(sanitizeProject({ kerning: { 'nothing|V': -5, 'A|V': 'x' } }).kerning).toBeUndefined();
  });

  it('expands to the glyph pairs a font needs, exceptions included', () => {
    const pairs = kernPairs(p, m);
    const get = (a: string, b: string) => pairs.find(([x, y]) => x === a && y === b)?.[2];
    expect(get('A', 'V')).toBe(-60);
    expect(get('À', 'V')).toBe(-60);
    expect(get('T', 'e')).toBe(-40);
    expect(get('T', 'o')).toBe(-70);
    expect(pairs.every(([, , v]) => v !== 0)).toBe(true);
  });
});

describe('kerning in the live font', () => {
  it('is a GPOS kern feature that opentype.js and fontTools read, and OTS accepts', async () => {
    const p = kerned();
    const m = buildModel(p);
    const src = toFontSource(m, { family: 'Kern Test', style: 'Regular' }, p);
    const buf = buildOtf(src, await nodeEngine());
    const font = parse(buf);
    // opentype.js has getKerningValue, but its type declarations leave it out.
    const kerning = font as unknown as { getKerningValue(a: unknown, b: unknown): number };
    const k = (a: string, b: string) => kerning.getKerningValue(font.charToGlyph(a), font.charToGlyph(b));
    expect(k('A', 'V')).toBe(-60);
    expect(k('T', 'e')).toBe(-40);
    expect(k('T', 'ö')).toBe(-70);
    expect(k('n', 'o')).toBe(0);
    if (!venvPython) return;
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, 'live.otf');
    writeFileSync(file, Buffer.from(buf));
    const [report] = checkFonts(file);
    expect(report.problems).toEqual([]);
    expect(report.ots.ok).toBe(true);
    expect(report.tables).toContain('GPOS');
    const shaped = shape(file, ['AV', 'Te', 'To', 'no']);
    expect(shaped.AV).toBe(m.byName.A.advance + m.byName.V.advance - 60);
    expect(shaped.Te).toBe(m.byName.T.advance + m.byName.e.advance - 40);
    expect(shaped.no).toBe(m.byName.n.advance + m.byName.o.advance);
  });
});

/** Total advance of each string as HarfBuzz sets it with the font's kern feature. */
function shape(file: string, texts: string[]): Record<string, number> {
  const script = `
import sys, json, uharfbuzz as hb
blob = hb.Blob.from_file_path(sys.argv[1])
font = hb.Font(hb.Face(blob))
out = {}
for t in sys.argv[2:]:
    buf = hb.Buffer(); buf.add_str(t); buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True})
    out[t] = sum(p.x_advance for p in buf.glyph_positions)
print(json.dumps(out))`;
  return JSON.parse(execFileSync(venvPython!, ['-c', script, file, ...texts], { encoding: 'utf8' }));
}

describe('kerning in the UFO and the release fonts', async () => {
  const fm = await findFontmake(repoRoot);
  let project: Project;
  let dir: string;
  beforeAll(() => {
    rmSync(outDir, { recursive: true, force: true });
    project = storeFontInfo(kerned(presetProject('grotesque')), 'family', 'Kern Release');
    const src = toFontSource(buildModel(project), fontInfoOf(project), project);
    dir = join(outDir, fontFileName(src, 'ufo'));
    for (const [rel, text] of Object.entries(writeUfo(src))) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), text);
    }
  });

  it.skipIf(!venvPython)('writes groups and kerning that the UFO reader validates', () => {
    const script = `
import sys, json
from fontTools.ufoLib import UFOReader
r = UFOReader(sys.argv[1], validate=True)
print(json.dumps({"groups": r.readGroups(), "kerning": {f"{a}|{b}": v for (a, b), v in r.readKerning().items()}}))`;
    const r = JSON.parse(execFileSync(venvPython!, ['-c', script, dir], { encoding: 'utf8' }));
    const m = buildModel(project);
    const g = (side: 'first' | 'second', c: string) => `public.kern${side === 'first' ? 1 : 2}.${kernGroupOf(m, c, side === 'first' ? 'right' : 'left')}`;
    expect(r.groups[g('second', 'o')]).toEqual(expect.arrayContaining(['o', 'c', 'e', 'odieresis']));
    expect(r.kerning[`${g('first', 'A')}|${g('second', 'V')}`]).toBe(-60);
    expect(r.kerning[`T|e`]).toBe(-40);
    expect(r.kerning[`L|T`]).toBe(-80);
  });

  it.skipIf(!fm.available)('compiles to OTF and TTF whose kern feature HarfBuzz applies', async () => {
    const out = join(outDir, 'release');
    const result = await buildWithFontmake(fm.path!, dir, out);
    expect(result.ok, result.log).toBe(true);
    const m = buildModel(project);
    for (const file of result.outputs) {
      const s = shape(file, ['AV', 'ÁV', 'Te', 'Té', 'r.', 'LT', 'no']);
      const adv = (t: string) => [...t].reduce((a, c) => a + m.byName[c].advance, 0);
      expect(s.AV, file).toBe(adv('AV') - 60);
      expect(s['ÁV'], file).toBe(adv('ÁV') - 60);
      expect(s.Te, file).toBe(adv('Te') - 40);
      expect(s['Té'], file).toBe(adv('Té') - 70);
      expect(s['r.'], file).toBe(adv('r.') - 45);
      expect(s.LT, file).toBe(adv('LT') - 80);
      expect(s.no, file).toBe(adv('no'));
    }
    for (const r of checkFonts(...result.outputs)) {
      expect(r.problems, r.path).toEqual([]);
      expect(r.ots.ok, r.path).toBe(true);
    }
  });
});
