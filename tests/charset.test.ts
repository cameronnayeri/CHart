// Phase 8: punctuation and accents (PLAN.md: "Punctuation from dot, stem and hook parts.
// Accents as components on anchors."). Done when: Basic Latin and Western European
// accents are covered.
//
// Basic Latin is U+0020 to U+007E. Western European is taken as the Windows Western
// code page (1252): ISO Latin-1 (U+00A0 to U+00FF) and the 27 characters 1252 adds
// (Œ œ Š š Ž ž Ÿ ƒ ˆ ˜, quotes, dashes, daggers, bullet, ellipsis, per mille,
// single guillemets, euro, trade mark). Kerning is in tests/kerning.test.ts.

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'opentype.js';
import { buildModel, toFontSource, type Letter, type Model } from '../src/core/assemble.ts';
import { ACCENTED } from '../src/core/accents.ts';
import { BASIC_LATIN, WESTERN, REQUIRED_CHARS, glyphNameOf } from '../src/core/charset.ts';
import { bounds, toSvgPath } from '../src/core/geometry.ts';
import { buildOtf } from '../src/core/otf.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { type Project, defaultProject } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { SCHEMA } from '../src/core/schema.ts';
import { checkLetter, checkPart, rng } from './part-checks.ts';
import { proofText } from '../src/ui/proof.ts';
import { nodeEngine, repoRoot } from './helpers.ts';

const CASES: [string, Project][] = [['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project])];
const SPACES = new Set([' ', '\u00a0']);
const OLD = new Set([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789']);

/** Glyphs added in phase 8: everything the model draws that phases 1 to 7 did not. */
const added = (m: Model) => m.glyphs.filter((l) => !OLD.has(l.name));

/** Problems with the glyphs phase 8 adds. */
function problems(p: Project): string[] {
  const m = buildModel(p);
  return added(m).flatMap((l) => [
    // A mark has no advance by design (it sits on another glyph), and the spaces no ink.
    ...(l.group === 'mark'
      ? l.advance === 0 && l.contours.length ? [] : [`${l.name}: a mark needs ink and no advance`]
      : SPACES.has(l.name)
        ? l.advance === m.space && !l.contours.length ? [] : [`${l.name}: a space needs the word space's width and no ink`]
        : l.contours.length ? checkLetter(l) : [`${l.name} has no outline`]),
    ...l.parts.flatMap((x) => checkPart(x.shape).map((y) => `${l.name} ${x.key} ${y}`)),
  ]);
}

describe('the character set', () => {
  it('is Basic Latin and the Windows Western code page', () => {
    expect(BASIC_LATIN).toHaveLength(95);
    expect(BASIC_LATIN[0]).toBe(' ');
    expect(BASIC_LATIN.at(-1)).toBe('~');
    // Latin-1's 96, and the 27 that 1252 adds over them.
    expect(WESTERN).toHaveLength(96 + 27);
    for (const c of 'ÀÅÆÇÐÑØÞßàåæçðñøþÿŒœŠšŽžŸƒˆ˜–—‘’‚“”„†‡•…‰‹›€™') expect(WESTERN, c).toContain(c);
    expect(new Set(REQUIRED_CHARS).size).toBe(REQUIRED_CHARS.length);
  });

  it.each(CASES)('is drawn in %s: every character has a glyph, and every glyph but the spaces has ink', (_, p) => {
    const m = buildModel(p);
    for (const c of REQUIRED_CHARS) {
      if (c === ' ') continue; // the word space is the model's own `space` advance, not a glyph in it
      const l = m.byName[c];
      expect(l, `U+${c.codePointAt(0)!.toString(16).toUpperCase()} ${c}`).toBeDefined();
      expect(l.unicode, c).toBe(c.codePointAt(0));
      if (!SPACES.has(c)) expect(l.contours.length, c).toBeGreaterThan(0);
    }
  });

  it.each(CASES)('is sound in %s, with nothing held', (_, p) => {
    expect(problems(p)).toEqual([]);
    const m = buildModel(p);
    const names = new Set(added(m).map((l) => l.name));
    expect(m.limits.filter((l) => names.has(l.split(' ')[0]))).toEqual([]);
  });

  it('has production names an installer and fontmake accept, all different', () => {
    const m = buildModel(defaultProject());
    const names = m.glyphs.map((l) => glyphNameOf(l.name));
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n, n).toMatch(/^[A-Za-z_][A-Za-z0-9_.]*$/);
    expect(glyphNameOf('é')).toBe('eacute');
    expect(glyphNameOf('€')).toBe('Euro');
    expect(glyphNameOf('́')).toBe('acutecomb');
    expect(glyphNameOf('ı')).toBe('dotlessi');
  });

  it('goes into the live font and the UFO under those names, with its code points', async () => {
    const m = buildModel(defaultProject());
    const src = toFontSource(m);
    const font = parse(buildOtf(src, await nodeEngine()));
    for (const c of REQUIRED_CHARS) {
      const g = font.charToGlyph(c);
      expect(g.name, `U+${c.codePointAt(0)!.toString(16)}`).not.toBe('.notdef');
      if (c !== ' ' && c !== ' ') expect(g.advanceWidth, c).toBe(m.byName[c].advance);
    }
    const ufo = writeUfo(src);
    expect(ufo['glyphs/eacute.glif']).toContain('<unicode hex="00E9"/>');
    // The UFO's file name rule marks a capital with an underscore: Euro is E_uro.glif.
    expect(ufo['glyphs/E_uro.glif']).toContain('<unicode hex="20AC"/>');
  });
});

describe('punctuation and symbols', () => {
  it('build from the parts the letters use: dots, stems, bars, hooks, rounds, diagonals', () => {
    const m = buildModel(defaultProject());
    const types = (c: string) => new Set(m.byName[c].parts.map((p) => p.type));
    expect(types('.')).toEqual(new Set(['dot']));
    expect(types('!')).toContain('dot');
    expect(types('?')).toContain('hook');
    expect(types('(')).toEqual(new Set(['round']));
    expect(types('[')).toEqual(new Set(['stem', 'crossbar']));
    expect(types('/')).toEqual(new Set(['diagonal']));
    // A period is the i's dot, sitting on the baseline.
    const i = m.byName.i.parts.find((p) => p.type === 'dot')!, period = m.byName['.'].parts[0];
    const bi = bounds(i.shape.contours), bp = bounds(period.shape.contours);
    expect(bp.xMax - bp.xMin).toBeCloseTo(bi.xMax - bi.xMin, 6);
    expect(bp.yMin).toBeCloseTo(0, 6);
  });

  it('follow the stem weight and the dot size', () => {
    const base = buildModel(defaultProject());
    const heavy = buildModel(setValue(defaultProject(), 'weight.stem', 120));
    const big = buildModel(setValue(defaultProject(), 'dot.size', 1.4));
    const w = (m: Model, c: string) => { const b = bounds(m.byName[c].contours); return b.xMax - b.xMin; };
    for (const c of '.,:;!|[') expect(w(heavy, c), c).toBeGreaterThan(w(base, c));
    for (const c of '.:!') expect(w(big, c), c).toBeGreaterThan(w(base, c));
  });

  it('are spaced: neither side below zero and no glyph overlapping its neighbour, in every preset', () => {
    for (const [, p] of CASES) {
      const m = buildModel(p);
      for (const l of added(m).filter((x) => x.group === 'symbol')) {
        if (!l.contours.length) continue;
        expect(l.lsb, `${l.name} left`).toBeGreaterThanOrEqual(0);
        expect(l.rsb, `${l.name} right`).toBeGreaterThanOrEqual(-1);
      }
    }
  });

  it('give the dashes the en and em widths', () => {
    const m = buildModel(defaultProject());
    const upm = m.metrics.upm;
    expect(Math.abs(m.byName['–'].advance - upm / 2)).toBeLessThanOrEqual(upm * 0.06);
    expect(Math.abs(m.byName['—'].advance - upm)).toBeLessThanOrEqual(upm * 0.06);
  });
});

describe('the proof text', () => {
  it('runs in sentences with punctuation and accented words once they exist, and uses only glyphs that exist', () => {
    const names = [...buildModel(defaultProject()).names];
    const text = proofText(names);
    const have = new Set([...names, ' ']);
    for (const c of text) expect(have.has(c), c).toBe(true);
    expect(text).toMatch(/[a-z]\. [A-Z0-9“]/);
    expect(text).toMatch(/, /);
    expect(text).toMatch(/[“”]/);
    expect([...text].some((c) => c.normalize('NFD').length > 1)).toBe(true);
    // With the letters only (phase 5), plain words as before.
    const plain = proofText([...'abcdefghijklmnopqrstuvwxyz']);
    expect(plain).toMatch(/^[a-z ]+$/);
  });
});

describe('glyphs built when asked for', () => {
  // Phase 8 builds the lowercase, capitals and figures with the model and the rest on
  // first use (assemble.ts). A glyph must be the same whichever order things are asked in.
  const look = (l: Letter) => JSON.stringify({ c: toSvgPath(l.contours), a: l.advance, s: l.lsb, k: l.components ?? [], an: l.anchors ?? {} });

  it.each(CASES)('are the same built alone as built with all the others, in %s', (_, p) => {
    const all = buildModel(p);
    const whole = Object.fromEntries(all.glyphs.map((l) => [l.name, look(l)]));
    for (const name of ['¿', 'é', 'Å', '€', 'ß', '½', '\u0301', 'acutecomb.case', '«', 'ı', 'ø']) {
      const alone = buildModel(p);
      expect(alone.isBuilt(name), name).toBe(false);
      expect(look(alone.byName[name]), name).toBe(whole[name]);
    }
    // Asking for the lists, the limits or a glyph builds it; asking for the names does not.
    const m = buildModel(p);
    expect(m.names).toHaveLength(all.glyphs.length);
    expect(m.isBuilt('n') && !m.isBuilt('€')).toBe(true);
    void m.limits;
    expect(m.isBuilt('€')).toBe(true);
    expect(m.limits).toEqual(all.limits);
  });
});

describe('accented letters', () => {
  const m = buildModel(defaultProject());
  const accented = Object.keys(ACCENTED);

  it('cover every accented letter of the set, built from a base and marks', () => {
    for (const c of REQUIRED_CHARS) if (c.normalize('NFD').length > 1) expect(accented, c).toContain(c);
    for (const c of accented) {
      const l = m.byName[c];
      expect(l.components!.map((x) => x.name), c).toEqual([ACCENTED[c].base, ...ACCENTED[c].marks]);
    }
    // The i takes its accents on the dotless i, so the dot does not clash with them.
    expect(ACCENTED['é'].base).toBe('e');
    expect(ACCENTED['í'].base).toBe('ı');
    expect(ACCENTED['ï'].base).toBe('ı');
  });

  it('keep the spacing of their base', () => {
    for (const c of accented) {
      const l = m.byName[c], base = m.byName[ACCENTED[c].base];
      expect(l.advance, c).toBe(base.advance);
      expect(l.lsb, c).toBeCloseTo(base.lsb, 6);
    }
  });

  it('sit each mark on its anchor: centred on the base, clear of it, and smaller on capitals', () => {
    const gap = (c: string) => {
      const l = m.byName[c], base = m.byName[ACCENTED[c].base];
      const bb = bounds(base.contours), all = bounds(l.contours);
      return { bb, all, l, base };
    };
    for (const c of accented) {
      const { l, base } = gap(c);
      for (const [i, markName] of ACCENTED[c].marks.entries()) {
        const comp = l.components![i + 1];
        const mark = m.byName[markName];
        const mb = bounds(mark.contours.map((x) => x)), placed = { xMin: mb.xMin + comp.dx, xMax: mb.xMax + comp.dx, yMin: mb.yMin + comp.dy, yMax: mb.yMax + comp.dy };
        const anchorName = mark.anchors!._bottom ? 'bottom' : 'top';
        const a = base.anchors![anchorName];
        // Centred on the base's anchor within a unit.
        expect(Math.abs((placed.xMin + placed.xMax) / 2 - a.x), `${c} ${markName}`).toBeLessThanOrEqual(1);
        const bb = bounds(base.contours);
        if (anchorName === 'top') expect(placed.yMin - bb.yMax, `${c} ${markName} clears the base`).toBeGreaterThan(m.byName.i.parts[0].inputs.weight * 0.3);
        else expect(placed.yMin, `${c} ${markName} below`).toBeLessThan(0);
      }
    }
    const height = (n: string) => { const b = bounds(m.byName[n].contours); return b.yMax - b.yMin; };
    expect(height('acutecomb.case')).toBeLessThan(height('́'));
    expect(ACCENTED['É'].marks).toEqual(['acutecomb.case']);
    expect(ACCENTED['é'].marks).toEqual(['́']);
  });

  it('go into the UFO as components, which fontmake can read', () => {
    const ufo = writeUfo(toFontSource(m));
    expect(ufo['glyphs/eacute.glif']).toContain('<component base="e"');
    expect(ufo['glyphs/eacute.glif']).toContain('<component base="acutecomb"');
    expect(ufo['glyphs/eacute.glif']).not.toContain('<contour>');
    expect(ufo['glyphs/E_acute.glif']).toContain('<component base="acutecomb.case"');
  });
});

describe('phase 8 glyphs across the parameters', () => {
  it.each(SCHEMA.map((d) => [d.id, d] as const))('stay sound as %s runs across its soft range and 50% past each end', (id, def) => {
    const span = def.soft[1] - def.soft[0];
    for (let i = -5; i <= 15; i += 4) {
      const v = def.soft[0] + (span * i) / 10;
      expect(problems(setValue(defaultProject(), id, v)), `${id} = ${v}`).toEqual([]);
    }
  });

  it('stay sound for 120 random projects inside the soft ranges', () => {
    const rand = rng(23);
    for (let i = 0; i < 120; i++) {
      let p = defaultProject();
      for (const def of SCHEMA) if (rand() < 0.6) p = setValue(p, def.id, def.soft[0] + (def.soft[1] - def.soft[0]) * rand());
      expect(problems(p), JSON.stringify(p)).toEqual([]);
    }
  });
});

// Golden outlines of the phase 8 glyphs, beside the phase 5 and 7 ones.
// After an intended change: UPDATE_GOLDEN=1 npx vitest run tests/charset.test.ts
describe('golden punctuation, symbols and accents', () => {
  const round = (path: string) => path.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, (n) => {
    const v = Math.round(Number(n) * 100) / 100;
    return String(Object.is(v, -0) ? 0 : v);
  });
  it.each(CASES)('%s matches the stored outlines and spacing', (name, p) => {
    const m = buildModel(p);
    const now = Object.fromEntries(added(m).map((l: Letter) => [glyphNameOf(l.name), { advance: l.advance, lsb: Math.round(l.lsb * 100) / 100, outline: round(toSvgPath(l.contours, false)) }]));
    const file = join(repoRoot, 'tests/golden', `${name}-phase8.json`);
    if (process.env.UPDATE_GOLDEN) writeFileSync(file, JSON.stringify(now, null, 1) + '\n');
    expect(existsSync(file), `${file} is missing: run with UPDATE_GOLDEN=1 once`).toBe(true);
    expect(now).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  });
});
