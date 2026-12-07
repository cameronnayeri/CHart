// Phase 6 Done when, as far as a machine can check it:
//   "Exported fonts install on macOS and Windows and pass fontTools checks."
//   "The UFO opens in Glyphs or Fontra with matching outlines and spacing."
// Each preset is written as a UFO, read back with ufoLib2 (the library Fontra and
// fontmake read UFOs with) and compared point for point with the letters; then compiled
// with fontmake to OTF and TTF and checked with fontTools and OTS for what an installer
// and a layout app look at. Installing on a Mac and on Windows is your review.

import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildModel, toFontSource } from '../src/core/assemble.ts';
import { buildOtf, fontFileName } from '../src/core/otf.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { fontInfoOf } from '../src/core/naming.ts';
import { presetProject } from '../src/core/presets.ts';
import { storeFontInfo, type Project } from '../src/core/project.ts';
import { findFontmake, buildWithFontmake } from '../server/fontmake.ts';
import { checkFonts, nodeEngine, repoRoot, venvPython } from './helpers.ts';

const outDir = join(repoRoot, 'build/test/release');

function named(id: string, family: string, style: string): Project {
  let p = presetProject(id);
  p = storeFontInfo(p, 'family', family);
  p = storeFontInfo(p, 'style', style);
  p = storeFontInfo(p, 'designer', 'Cameron Nayeri');
  p = storeFontInfo(p, 'copyright', 'Copyright 2026 Cameron Nayeri');
  return storeFontInfo(p, 'version', '1.002');
}

const CASES: [string, Project][] = [
  ['grotesque', named('grotesque', 'Test Grotesque', 'Regular')],
  ['humanist', named('humanist', 'Test Humanist', 'Bold')],
  ['geometric', named('geometric', 'Test Geometric', 'Light')],
];

function writeUfoDir(p: Project): string {
  const src = toFontSource(buildModel(p), fontInfoOf(p));
  const dir = join(outDir, fontFileName(src, 'ufo'));
  rmSync(dir, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(writeUfo(src))) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

beforeAll(() => rmSync(outDir, { recursive: true, force: true }));

describe.skipIf(!venvPython).each(CASES)('the %s preset as a UFO', (_, project) => {
  it('validates, and reads back with the same names, outlines and spacing as the letters', () => {
    const dir = writeUfoDir(project);
    const src = toFontSource(buildModel(project), fontInfoOf(project));
    const script = `
import sys, json, ufoLib2
from fontTools.ufoLib import UFOReader
reader = UFOReader(sys.argv[1], validate=True)
reader.readInfo(type("I", (), {})())
for name in reader.getGlyphSet().keys(): reader.getGlyphSet()[name]
f = ufoLib2.Font.open(sys.argv[1], validate=True)
out = {"info": {k: getattr(f.info, k) for k in ["familyName", "styleName", "styleMapFamilyName", "styleMapStyleName", "versionMajor", "versionMinor", "copyright", "openTypeNameDesigner", "postscriptFontName", "unitsPerEm", "openTypeOS2WeightClass"]},
  "order": f.glyphOrder, "glyphs": {}}
for g in f:
  out["glyphs"][g.name] = {"advance": g.width, "unicodes": g.unicodes,
    "contours": [[[p.x, p.y, p.type] for p in c.points] for c in g.contours],
    "components": [[c.baseGlyph, c.transformation[4], c.transformation[5]] for c in g.components]}
print(json.dumps(out))`;
    const r = JSON.parse(execFileSync(venvPython!, ['-c', script, dir], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
    expect(r.info.familyName).toBe(src.familyName);
    expect(r.info.styleName).toBe(src.styleName);
    expect(r.info.postscriptFontName).toBe(fontFileName(src, 'otf').replace(/\.otf$/, ''));
    expect(r.info.copyright).toBe('Copyright 2026 Cameron Nayeri');
    expect([r.info.versionMajor, r.info.versionMinor]).toEqual([1, 2]);
    expect(r.order).toEqual(src.glyphs.map((g) => g.name));
    for (const g of src.glyphs) {
      const u = r.glyphs[g.name];
      expect(u.advance, g.name).toBe(g.advance);
      expect(u.unicodes, g.name).toEqual(g.unicodes);
      // Every point where the letter has it, rounded to whole units as the UFO stores them.
      // (A coordinate just under zero rounds to -0 in JavaScript; a font has only 0.)
      const R = (n: number) => Math.round(n) + 0;
      // Phase 8: a glyph made of other glyphs (an accented letter, a spacing accent) is
      // stored as components at whole-unit offsets, plus any outline of its own.
      expect(u.components, g.name).toEqual((g.components ?? []).map((c) => [c.base, c.dx, c.dy]));
      const want = (g.components ? g.ownContours ?? [] : g.contours).map((c) => c.segs.flatMap((s) => s.kind === 'line'
        ? [[R(s.to.x), R(s.to.y), 'line']]
        : [[R(s.c1.x), R(s.c1.y), null], [R(s.c2.x), R(s.c2.y), null], [R(s.to.x), R(s.to.y), 'curve']]));
      expect(u.contours, g.name).toEqual(want);
    }
  });
});

describe('release fonts from fontmake', async () => {
  const fm = await findFontmake(repoRoot);

  it.skipIf(!fm.available).each(CASES)('%s: OTF and TTF pass the install checks and match the live font', async (_, project) => {
    const dir = writeUfoDir(project);
    const release = join(outDir, `${_}-out`);
    const result = await buildWithFontmake(fm.path!, dir, release);
    expect(result.ok, result.log).toBe(true);
    const src = toFontSource(buildModel(project), fontInfoOf(project));
    const ps = fontFileName(src, 'otf').replace(/\.otf$/, '');
    expect(result.outputs.map((p) => p.split(/[\\/]/).pop()).sort()).toEqual([`${ps}.otf`, `${ps}.ttf`]);

    const live = join(outDir, `${ps}-live.otf`);
    writeFileSync(live, Buffer.from(buildOtf(src, await nodeEngine())));
    const [liveReport, ...reports] = checkFonts(live, ...result.outputs.sort());
    for (const r of [liveReport, ...reports]) {
      expect(r.problems, r.path).toEqual([]);
      expect(r.ots.ok, r.path).toBe(true);
      expect(r.names['1'], r.path).toBe(src.styleName === 'Regular' || src.styleName === 'Bold' ? src.familyName : `${src.familyName} ${src.styleName}`);
      expect(r.names['6'], r.path).toBe(ps);
    }
    for (const r of reports) {
      // Names an installer and a font menu read.
      expect(r.names['4']).toBe(`${src.familyName} ${src.styleName}`);
      expect(r.names['5']).toMatch(/^Version 1\.002/);
      expect(r.names['16'] ?? r.names['1']).toBe(src.familyName);
      expect(r.install.fsType).toBe(0);
      // Every letter, with overlaps removed, at the same advance and within a unit of the live font's bounds.
      for (const g of src.glyphs) {
        const a = r.glyphs[g.name], b = liveReport.glyphs[g.name];
        expect(a.advance, g.name).toBe(b.advance);
        if (b.bounds) for (let i = 0; i < 4; i++) expect(Math.abs(a.bounds![i] - b.bounds[i]), `${r.path} ${g.name}`).toBeLessThanOrEqual(1);
        // The live font merges overlaps before rounding to whole units, fontmake after, so
        // where strokes cross at a shallow angle (v, x) the corners land a little apart.
        if (b.area > 0) expect(Math.abs(a.area - b.area) / b.area, `${r.path} ${g.name}`).toBeLessThan(r.path.endsWith('.ttf') ? 0.01 : 0.005);
      }
    }
  });
});

describe('Build release in the app', async () => {
  const fm = await findFontmake(repoRoot);

  it.skipIf(!fm.available)('writes the UFO, compiles OTF and TTF, and reports the install checks', async () => {
    const { createApi } = await import('../server/api.ts');
    const { createServer } = await import('node:http');
    const { mkdtempSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const projectDir = mkdtempSync(join(tmpdir(), 'stb-build-'));
    const api = createApi({ projectDir, repoRoot });
    const server = createServer((req, res) => void api(req, res));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const addr = server.address();
    try {
      const project = CASES[2][1];
      const src = toFontSource(buildModel(project), fontInfoOf(project));
      const name = fontFileName(src, 'otf').replace(/\.otf$/, '');
      const r = await fetch(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api/build`, { method: 'POST', body: JSON.stringify({ name, ufo: writeUfo(src) }) });
      const body = await r.json();
      expect(body.ok, body.log).toBe(true);
      expect(existsSync(join(projectDir, 'exports', `${name}.ufo`, 'fontinfo.plist'))).toBe(true);
      expect(body.checks.map((c: { path: string }) => c.path.split(/[\\/]/).pop()).sort()).toEqual([`${name}.otf`, `${name}.ttf`]);
      for (const c of body.checks) expect(c.problems, c.path).toEqual([]);
    } finally {
      server.close();
      rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
