// Done when: fontmake builds the same glyph from the UFO.
// The UFO keeps the stem and arch as overlapping contours. fontmake merges them
// and the result has to match the OTF opentype.js built.

import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeUfo, glifFileName } from '../src/core/ufo.ts';
import { buildOtf, fontFileName } from '../src/core/otf.ts';
import { phase0Font } from '../src/core/font.ts';
import { findFontmake, buildWithFontmake } from '../server/fontmake.ts';
import { checkFonts, nodeEngine, repoRoot, venvPython } from './helpers.ts';

const src = phase0Font();
const outDir = join(repoRoot, 'build/test');
const ufoDir = join(outDir, fontFileName(src, 'ufo'));

beforeAll(() => {
  rmSync(ufoDir, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(writeUfo(src))) {
    mkdirSync(dirname(join(ufoDir, rel)), { recursive: true });
    writeFileSync(join(ufoDir, rel), text);
  }
});

describe('UFO export', () => {
  it('names glyph files by the UFO 3 rules', () => {
    expect(glifFileName('n')).toBe('n.glif');
    expect(glifFileName('.notdef')).toBe('_notdef.glif');
    expect(glifFileName('A')).toBe('A_.glif');
  });

  it('keeps the stem and arch as two overlapping contours', () => {
    const glif = readFileSync(join(ufoDir, 'glyphs/n.glif'), 'utf8');
    expect(glif.match(/<contour>/g)).toHaveLength(2);
    expect(glif).toContain('<unicode hex="006E"/>');
    expect(glif).toContain('<advance width="584"/>');
  });

  it.skipIf(!venvPython)('reads with ufoLib2 and matches the source', () => {
    const script = `
import sys, json, ufoLib2
f = ufoLib2.Font.open(sys.argv[1])
g = f["n"]
print(json.dumps({"family": f.info.familyName, "upm": f.info.unitsPerEm, "order": f.glyphOrder,
  "advance": g.width, "unicodes": g.unicodes, "contours": len(g.contours),
  "points": [len(c.points) for c in g.contours]}))`;
    const r = JSON.parse(execFileSync(venvPython!, ['-c', script, ufoDir], { encoding: 'utf8' }));
    expect(r).toEqual({ family: 'Sans Builder Test', upm: 1000, order: ['.notdef', 'space', 'n'], advance: 584, unicodes: [0x6e], contours: 2, points: [4, 16] });
  });
});

describe('fontmake release build', async () => {
  const fm = await findFontmake(repoRoot);
  if (!fm.available) console.warn('fontmake not found: run npm run setup:fontmake to enable these tests');

  it.skipIf(!fm.available)('compiles OTF and TTF from the UFO with the same n as the opentype.js OTF', async () => {
    const releaseDir = join(outDir, 'release');
    rmSync(releaseDir, { recursive: true, force: true });
    const result = await buildWithFontmake(fm.path!, ufoDir, releaseDir);
    expect(result.log).not.toMatch(/error/i);
    expect(result.ok).toBe(true);
    expect(result.outputs.map((p) => p.split(/[\\/]/).pop()).sort()).toEqual(['SansBuilderTest-Regular.otf', 'SansBuilderTest-Regular.ttf']);

    const otfPath = join(outDir, 'opentypejs.otf');
    writeFileSync(otfPath, Buffer.from(buildOtf(src, await nodeEngine())));
    const [live, fmOtf, fmTtf] = checkFonts(otfPath, ...result.outputs.sort());
    for (const r of [fmOtf, fmTtf]) {
      expect(r.problems).toEqual([]);
      expect(r.cmap['U+006E']).toBe('n');
      const n = r.glyphs.n, ref = live.glyphs.n;
      expect(n.contours).toBe(1); // overlaps removed
      expect(n.advance).toBe(ref.advance);
      expect(n.bounds).toEqual(ref.bounds);
    }
    // Same filled area: within 0.05% for cubic OTF, 0.5% for the quadratic TTF.
    const rel = (a: number) => Math.abs(a - live.glyphs.n.area) / live.glyphs.n.area;
    expect(rel(fmOtf.glyphs.n.area)).toBeLessThan(0.0005);
    expect(rel(fmTtf.glyphs.n.area)).toBeLessThan(0.005);
  });
});
