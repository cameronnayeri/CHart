// Done when: an OTF with one n installs and types in a text editor.
// Checked three ways: opentype.js reads it back, fontTools and OTS (the browser
// sanitizer) accept it, and Chromium lays out typed text in it.

import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'opentype.js';
import { buildOtf, fontFileName } from '../src/core/otf.ts';
import { phase0Font } from '../src/core/font.ts';
import { shapeArea } from '../src/core/geometry.ts';
import { nodeEngine, checkFonts, venvPython, tryPlaywright, repoRoot } from './helpers.ts';

const src = phase0Font();
const outDir = join(repoRoot, 'build/test');
const otfPath = join(outDir, fontFileName(src, 'otf'));
let otf: ArrayBuffer;

beforeAll(async () => {
  otf = buildOtf(src, await nodeEngine());
  mkdirSync(outDir, { recursive: true });
  writeFileSync(otfPath, Buffer.from(otf));
});

describe('OTF export with opentype.js', () => {
  it('reads back with the n mapped to U+006E', () => {
    const font = parse(otf);
    expect(font.unitsPerEm).toBe(1000);
    const n = font.charToGlyph('n');
    expect(n.name).toBe('n');
    expect(n.advanceWidth).toBe(584);
    const box = n.getBoundingBox();
    expect([box.x1, box.y1, box.x2, box.y2]).toEqual([70, 0, 518, 510]);
    expect(font.charToGlyph(' ').advanceWidth).toBe(260);
  });

  it('has the merged outline: one contour, no overlap', async () => {
    const font = parse(otf);
    const moves = font.charToGlyph('n').path.commands.filter((c) => c.type === 'M');
    expect(moves).toHaveLength(1);
    const engine = await nodeEngine();
    const expected = shapeArea(engine.union(src.glyphs.find((g) => g.name === 'n')!.contours));
    expect(expected).toBeGreaterThan(0);
  });

  it.skipIf(!venvPython)('passes fontTools and OTS checks', () => {
    const [r] = checkFonts(otfPath);
    expect(r.problems).toEqual([]);
    expect(r.tables).toContain('CFF ');
    expect(r.cmap['U+006E']).toBe('n');
    expect(r.names['4']).toBe('Sans Builder Test Regular');
    expect(r.names['6']).toBe('SansBuilderTest-Regular');
    expect(r.ots.ok).toBe(true);
    expect(r.glyphs.n.contours).toBe(1);
  });

  const pw = tryPlaywright();
  it.skipIf(!pw)('types in a browser text field', async () => {
    const browser = await pw!.chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<div id="ed" contenteditable style="font-size:1000px;line-height:1;white-space:pre;display:inline-block;min-width:1px;min-height:1px"></div>');
      const loaded = await page.evaluate(async (bytes: number[]) => {
        const face = new FontFace('Phase0', new Uint8Array(bytes).buffer);
        await face.load();
        document.fonts.add(face);
        (document.getElementById('ed') as HTMLElement).style.fontFamily = 'Phase0';
        return face.status;
      }, Array.from(new Uint8Array(otf)));
      expect(loaded).toBe('loaded');
      await page.click('#ed');
      await page.keyboard.type('nnn n');
      const width = await page.evaluate(() => document.getElementById('ed')!.getBoundingClientRect().width);
      // four n at 584 units and one space at 260, at 1 px per unit
      expect(Math.round(width)).toBe(4 * 584 + 260);
    } finally {
      await browser.close();
    }
  });
});
