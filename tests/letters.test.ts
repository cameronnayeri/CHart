// Done when: every default-view parameter redraws n and o.
// This is the core half of that check: change the parameter, rebuild, and the letters
// that read it come out different. tests/app.test.ts checks the same thing on screen.

import { describe, expect, it } from 'vitest';
import { buildModel, toFontSource, CAPS, FIGURES, LETTERS, type Model, type PartCache } from '../src/core/assemble.ts';
import { glyphName } from '../src/core/caps.ts';
import { defaultProject, storeLetterOffset } from '../src/core/project.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { SCHEMA } from '../src/core/schema.ts';
import { bounds, toSvgPath, translate } from '../src/core/geometry.ts';
import { checkLetter, checkPart, rng } from './part-checks.ts';
import { buildOtf } from '../src/core/otf.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { parse } from 'opentype.js';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findFontmake, buildWithFontmake } from '../server/fontmake.ts';
import { checkFonts, nodeEngine, repoRoot, venvPython } from './helpers.ts';

// The shape of a letter, wherever its sidebearing puts it. From phase 2 the spacing of
// every letter follows the n counter, so a change to the n arch moves the o sideways
// without changing its shape. Shapes are compared here, spacing in tests/spacing.test.ts.
const outline = (m: Model, letter: string) => toSvgPath(translate(m.byName[letter].contours, -m.byName[letter].lsb, 0));
const base = buildModel(defaultProject());

/** What each parameter must move. `metrics` means the guides and the exported font metrics only. */
const EFFECT: Record<string, ('n' | 'o' | 'metrics')[]> = {
  'metrics.xHeight': ['n', 'o', 'metrics'],
  'metrics.ascender': ['metrics'],
  'metrics.descender': ['metrics'],
  'metrics.overshoot': ['n', 'o', 'metrics'],
  'weight.stem': ['n', 'o'],
  'weight.contrast': ['n', 'o'],
  'weight.curveWeight': ['o'],
  'proportion.counterWidth': ['n', 'o'],
  'proportion.roundRatio': ['o'],
  'traits.tension': ['n', 'o'],
  'traits.agreement': ['n', 'o'],
  'traits.stressAngle': ['n', 'o'],
  'traits.bias': ['o'],
  'traits.joinDepth': ['n'],
  'traits.joinThinning': ['n'],
  'stem.weightOffset': ['n'],
  'stem.topCut': ['n'],
  'arch.width': ['n'],
  'arch.apexShift': ['n'],
  'arch.landingWeight': ['n'],
  'arch.shoulder': ['n'],
  'round.width': ['o'],
  'round.tensionOffset': ['o'],
  // Phase 3: parameters of the letters c, e and r. They do not touch the n or the o.
  'traits.aperture': [],
  'traits.terminalAngle': [],
  'traits.terminalReach': [],
  'crossbar.height': [],
  'crossbar.weight': [],
  // Phase 5: parameters of the parts of the other eighteen letters.
  'crossbar.reach': [],
  'bowl.width': [], 'bowl.topJoin': [], 'bowl.bottomJoin': [], 'bowl.apexShift': [], 'bowl.aHeight': [],
  'hook.reach': [], 'hook.depth': [], 'hook.join': [],
  'diagonal.width': [], 'diagonal.weight': [], 'diagonal.vertexThinning': [], 'diagonal.vertexOvershoot': [],
  'spine.width': [], 'spine.balance': [], 'spine.slope': [],
  'dot.size': [], 'dot.gap': [], 'dot.roundness': [],
  // Phase 2: spacing moves letters, never their shapes.
  'spacing.spaceRatio': [],
  'spacing.depth': [],
  'spacing.zoneOvershoot': [],
  'spacing.wordSpace': [],
  // Phase 7: capitals and figures. The cap and figure heights are font metrics; the rest
  // shape or space only the capitals and figures.
  'metrics.capHeight': ['metrics'],
  'metrics.figureHeight': ['metrics'],
  'weight.capRatio': [],
  'proportion.capWidth': [], 'proportion.figureWidth': [], 'proportion.capBar': [],
  'spacing.capRatio': [],
  // Phase 8: spaces punctuation and symbols only.
  'spacing.symbolRatio': [],
};

describe('n and o from parameters', () => {
  it('builds the letters of this phase from an empty project, with nothing clamped', () => {
    expect(base.letters.map((l) => l.name)).toEqual([...LETTERS]);
    expect(base.limits).toEqual([]);
    for (const l of base.letters) {
      expect(checkLetter(l)).toEqual([]);
      for (const p of l.parts) expect(checkPart(p.shape), `${l.name} ${p.key}`).toEqual([]);
    }
    expect(base.byName.n.parts.map((p) => p.type)).toEqual(['stem', 'arch']);
    expect(base.byName.o.parts.map((p) => p.type)).toEqual(['round']);
  });

  it('draws the default n and o to the default metrics', () => {
    const n = bounds(base.byName.n.contours), o = bounds(base.byName.o.contours);
    expect(n.yMin).toBe(0);
    expect(n.yMax).toBeCloseTo(510, 6); // x-height plus overshoot
    expect(n.xMax - n.xMin).toBeCloseTo(84 + 280 + 84, 6); // stem, counter, stem
    expect(o.yMin).toBeCloseTo(-10, 6);
    expect(o.yMax).toBeCloseTo(510, 6);
    expect(o.xMax - o.xMin).toBeCloseTo(280 * 1.14 + 2 * 84 * 1.06, 6);
    expect(n.xMin).toBeCloseTo(base.byName.n.lsb, 6);
  });

  it('has an expected effect listed for every parameter in the schema', () => {
    expect(Object.keys(EFFECT).sort()).toEqual(SCHEMA.map((d) => d.id).sort());
  });

  describe.each(SCHEMA.map((d) => [d.id, d] as const))('%s', (id, def) => {
    const from = createResolver(defaultProject()).get(id);
    // Two steps up and two steps down, kept inside the soft range.
    const values = [from + def.step * 2, from - def.step * 2].filter((v) => v >= def.soft[0] && v <= def.soft[1]);

    it(`${def.defaultView ? 'default view: ' : ''}redraws ${EFFECT[id].join(', ')} and nothing else`, () => {
      expect(values.length).toBeGreaterThan(0);
      for (const v of values) {
        const m = buildModel(setValue(defaultProject(), id, v));
        expect(m.limits, `${id} = ${v}`).toEqual([]);
        for (const letter of ['n', 'o'] as const) {
          const changed = outline(m, letter) !== outline(base, letter);
          expect(changed, `${letter} at ${id} = ${v}`).toBe(EFFECT[id].includes(letter));
        }
        const metricsChanged = JSON.stringify(m.metrics) !== JSON.stringify(base.metrics);
        expect(metricsChanged, `metrics at ${id} = ${v}`).toBe(EFFECT[id].includes('metrics'));
      }
    });

    it('keeps both letters sound across its soft range and 50% past each end', () => {
      const span = def.soft[1] - def.soft[0];
      for (let i = -5; i <= 15; i++) {
        const v = def.soft[0] + (span * i) / 10;
        const m = buildModel(setValue(defaultProject(), id, v));
        for (const l of m.letters) {
          expect(checkLetter(l), `${id} = ${v}`).toEqual([]);
          for (const p of l.parts) expect(checkPart(p.shape), `${l.name} ${p.key} at ${id} = ${v}`).toEqual([]);
        }
      }
    });
  });

  it('keeps both letters sound for 1500 random projects inside the soft ranges', () => {
    const rand = rng(5);
    for (let i = 0; i < 1500; i++) {
      let p = defaultProject();
      for (const def of SCHEMA) if (rand() < 0.6) p = setValue(p, def.id, def.soft[0] + (def.soft[1] - def.soft[0]) * rand());
      const m = buildModel(p);
      for (const l of m.letters) {
        expect(checkLetter(l), JSON.stringify(p)).toEqual([]);
        for (const part of l.parts) expect(checkPart(part.shape), `${l.name} ${part.key} ${JSON.stringify(p)}`).toEqual([]);
      }
    }
  });

  it('follows the counter: letter width and spacing open and close with it', () => {
    const wide = buildModel(setValue(defaultProject(), 'proportion.counterWidth', 340));
    for (const l of ['n', 'o']) {
      expect(wide.byName[l].width).toBeGreaterThan(base.byName[l].width);
      expect(wide.byName[l].lsb).toBeGreaterThan(base.byName[l].lsb);
    }
    expect(wide.space).toBeGreaterThan(base.space);
  });

  it('applies a letter offset to that letter only', () => {
    const m = buildModel(storeLetterOffset(defaultProject(), 'o', 'traits.tension', 0.4));
    expect(outline(m, 'o')).not.toBe(outline(base, 'o'));
    expect(outline(m, 'n')).toBe(outline(base, 'n'));
  });

  it('rebuilds only the parts whose inputs changed when given a cache', () => {
    // Phase 1 counted three cached parts (stem, arch, round). Phase 3 has more letters,
    // so the check is by kind: a change to the round rebuilds the rounds (o, and the cut
    // ones of c and e) and the bar across the e, and nothing else.
    const cache: PartCache = new Map();
    const a = buildModel(defaultProject(), cache);
    const before = new Set(cache.keys());
    const b = buildModel(setValue(defaultProject(), 'round.width', 400), cache);
    const added = [...cache.keys()].filter((k) => !before.has(k)).map((k) => k.split('|')[0]).sort();
    expect(added).toEqual(['crossbar', 'round', 'round.c', 'round.e']);
    expect(b.byName.n.parts[1].shape.contours).toEqual(a.byName.n.parts[1].shape.contours);
    const size = cache.size;
    buildModel(defaultProject(), cache);
    expect(cache.size).toBe(size); // nothing new
    expect(outline(buildModel(defaultProject(), cache), 'o')).toBe(outline(base, 'o'));
  });
});

describe('export of the generated letters', () => {
  it('compiles n and o into an OTF that reads back with the same metrics', async () => {
    const src = toFontSource(base);
    // Every letter of the phase, n and o first; from phase 7 the capitals and the figures
    // follow, the figures under their production names (zero to nine).
    // Phase 8 adds punctuation, symbols, marks and accented letters after them.
    expect(src.glyphs.slice(0, 64).map((g) => g.name)).toEqual(['.notdef', 'space', ...LETTERS, ...CAPS, ...FIGURES.map(glyphName)]);
    const font = parse(buildOtf(src, await nodeEngine()));
    const n = font.charToGlyph('n'), o = font.charToGlyph('o');
    expect(n.advanceWidth).toBe(Math.round(base.byName.n.advance));
    expect(o.advanceWidth).toBe(Math.round(base.byName.o.advance));
    expect(n.path.commands.filter((c) => c.type === 'M')).toHaveLength(1); // stem and arch merged
    expect(o.path.commands.filter((c) => c.type === 'M')).toHaveLength(2); // outer edge and counter
    const box = o.getBoundingBox();
    expect([box.y1, box.y2]).toEqual([-10, 510]);
  });

  it('writes n and o into the UFO, parts kept separate', () => {
    const ufo = writeUfo(toFontSource(base));
    expect(ufo['glyphs/n.glif'].match(/<contour>/g)).toHaveLength(2);
    expect(ufo['glyphs/o.glif'].match(/<contour>/g)).toHaveLength(2);
    expect(ufo['glyphs/o.glif']).toContain('<unicode hex="006F"/>');
  });

  it.skipIf(!venvPython)('passes fontTools and OTS, and fontmake builds the same n and o from the UFO', async () => {
    const fm = await findFontmake(repoRoot);
    expect(fm.available).toBe(true);
    const src = toFontSource(base, { familyName: 'Sans Builder Phase One', styleName: 'Regular' });
    const dir = join(repoRoot, 'build/test/phase1');
    rmSync(dir, { recursive: true, force: true });
    const ufoDir = join(dir, 'SansBuilderPhaseOne-Regular.ufo');
    for (const [rel, text] of Object.entries(writeUfo(src))) {
      mkdirSync(dirname(join(ufoDir, rel)), { recursive: true });
      writeFileSync(join(ufoDir, rel), text);
    }
    const livePath = join(dir, 'live.otf');
    writeFileSync(livePath, Buffer.from(buildOtf(src, await nodeEngine())));
    const built = await buildWithFontmake(fm.path!, ufoDir, join(dir, 'release'));
    expect(built.ok, built.log).toBe(true);
    const [live, ...release] = checkFonts(livePath, ...built.outputs.sort());
    expect(live.problems).toEqual([]);
    expect(live.ots.ok).toBe(true);
    for (const r of release) {
      expect(r.problems).toEqual([]);
      for (const g of ['n', 'o']) {
        expect(r.glyphs[g].advance, g).toBe(live.glyphs[g].advance);
        expect(r.glyphs[g].contours, g).toBe(live.glyphs[g].contours);
        expect(r.glyphs[g].bounds, g).toEqual(live.glyphs[g].bounds);
        expect(Math.abs(r.glyphs[g].area - live.glyphs[g].area) / live.glyphs[g].area, g).toBeLessThan(0.005);
      }
    }
  });
});
