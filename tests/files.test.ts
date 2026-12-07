// Phase 6, in the core: the project file's version and migrations, font naming, and
// "a project reopens identically" (PLAN.md, "Engineering rules": the project file
// carries a version number, and every format change ships with a migration).

import { describe, expect, it } from 'vitest';
import { buildModel, toFontSource } from '../src/core/assemble.ts';
import { toSvgPath } from '../src/core/geometry.ts';
import { createHistory, parseHistory, push, serializeHistory } from '../src/core/history.ts';
import { PROJECT_VERSION, readProject } from '../src/core/migrate.ts';
import { FONT_INFO_DEFAULTS, fontInfoOf, namingProblems, postScriptNameOf, styleMapOf } from '../src/core/naming.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import {
  type Project, countChanges, defaultProject, sanitizeProject, serializeProject, storeFontInfo, storeLetterOffset, storeNodeDelta, storeRecipe, storeSideOffset,
} from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';

const outlines = (p: Project) => buildModel(p).letters.map((l) => `${l.name} ${l.advance} ${toSvgPath(l.contours, false)}`).join('\n');

/** A project with something stored at every level, as a working file would have. */
function busy(): Project {
  let p = presetProject('humanist');
  p = setValue(p, 'weight.stem', 96);
  p = setValue(p, 'hook.reach', 150);
  p = storeLetterOffset(p, 'n', 'arch.apexShift', 0.04);
  p = storeNodeDelta(p, { scope: 'part', part: 'arch', node: 'inner.apex' }, { dx: 0.02, dy: -0.01, w: 300, h: 500 });
  p = storeNodeDelta(p, { scope: 'letter', letter: 'm', key: 'arch2', node: 'outer.apex' }, { dx: -0.03, dy: 0 });
  p = storeSideOffset(p, 'class', 'n', 'left', 3);
  p = storeSideOffset(p, 'letter', 'o', 'right', -2);
  p = storeRecipe(p, 'a', 'double');
  p = storeFontInfo(p, 'family', 'Book Sans');
  p = storeFontInfo(p, 'designer', 'Cameron Nayeri');
  return { ...p, brief: { use: 'book text', size: 10.5 } };
}

describe('font naming', () => {
  it('names a new font Untitled Regular, version 1.000, and stores nothing for it', () => {
    expect(fontInfoOf(defaultProject())).toEqual(FONT_INFO_DEFAULTS);
    expect(FONT_INFO_DEFAULTS).toMatchObject({ family: 'Untitled', style: 'Regular', version: '1.000' });
    expect(defaultProject()).not.toHaveProperty('font');
  });

  it('stores only what differs from the defaults, trimmed', () => {
    let p = storeFontInfo(defaultProject(), 'family', '  Book Sans ');
    expect(p.font).toEqual({ family: 'Book Sans' });
    p = storeFontInfo(p, 'style', 'Regular');
    expect(p.font).toEqual({ family: 'Book Sans' });
    p = storeFontInfo(p, 'family', '');
    expect(p).toEqual(defaultProject());
    // Names are not shape changes: Reset all keeps them, like the brief.
    expect(countChanges(storeFontInfo(defaultProject(), 'family', 'Book Sans'))).toBe(0);
  });

  it('makes a PostScript name from plain ASCII letters, digits and one hyphen, at most 63 long', () => {
    expect(postScriptNameOf({ ...FONT_INFO_DEFAULTS, family: 'Book Sans', style: 'Semi Bold' })).toBe('BookSans-SemiBold');
    expect(postScriptNameOf({ ...FONT_INFO_DEFAULTS, family: 'Café Señor', style: 'Regular' })).toBe('CafeSenor-Regular');
    expect(postScriptNameOf({ ...FONT_INFO_DEFAULTS, family: 'A/B (test) #2', style: 'Regular' })).toBe('ABtest2-Regular');
    const long = postScriptNameOf({ ...FONT_INFO_DEFAULTS, family: 'X'.repeat(80), style: 'Regular' });
    expect(long.length).toBeLessThanOrEqual(63);
    expect(long.endsWith('-Regular')).toBe(true);
    expect(postScriptNameOf({ ...FONT_INFO_DEFAULTS, family: '???', style: '' })).toBe('Untitled-Regular');
  });

  it('maps styles to the four-style menu model, with the weight class', () => {
    expect(styleMapOf({ ...FONT_INFO_DEFAULTS, family: 'Book Sans', style: 'Regular' })).toEqual({ family: 'Book Sans', style: 'regular', weightClass: 400 });
    expect(styleMapOf({ ...FONT_INFO_DEFAULTS, family: 'Book Sans', style: 'Bold' })).toEqual({ family: 'Book Sans', style: 'bold', weightClass: 700 });
    expect(styleMapOf({ ...FONT_INFO_DEFAULTS, family: 'Book Sans', style: 'Light' })).toEqual({ family: 'Book Sans Light', style: 'regular', weightClass: 300 });
    expect(styleMapOf({ ...FONT_INFO_DEFAULTS, family: 'Book Sans', style: 'Text' })).toEqual({ family: 'Book Sans Text', style: 'regular', weightClass: 400 });
  });

  it('says what would trouble an app or an installer', () => {
    expect(namingProblems(FONT_INFO_DEFAULTS)).toEqual([]);
    expect(namingProblems({ ...FONT_INFO_DEFAULTS, family: 'A family name far longer than thirty one' }).join()).toMatch(/31/);
    expect(namingProblems({ ...FONT_INFO_DEFAULTS, version: 'v2' }).join()).toMatch(/version/i);
  });

  it('carries the names into the font source for both exports', () => {
    const src = toFontSource(buildModel(busy()), fontInfoOf(busy()));
    expect(src).toMatchObject({ familyName: 'Book Sans', styleName: 'Regular', version: '1.000', designer: 'Cameron Nayeri' });
  });
});

describe('project file version and migration', () => {
  // Phase 8 moved the file to version 3 (kerning pairs), phase 9 to version 4 (masters,
  // trait rules, optical size); the tests below that read older files expect the current
  // version, whichever it is.
  it('is at version 4', () => {
    expect(PROJECT_VERSION).toBe(4);
    expect(defaultProject().version).toBe(4);
  });

  it('opens a version 1 file from every earlier phase and draws the same letters', () => {
    // Version 1 files as phases 1 to 5 wrote them. None touches the hook, so the
    // letters must come out exactly as they do from the same values today.
    const files = [
      { version: 1, brief: { use: '', size: 10 }, metrics: { upm: 1000 }, weight: {}, proportion: {}, traits: { joinDepth: 0.06, tension: 1.14 }, parts: { round: { adjust: { width: 294 }, nodes: {} } }, letters: {}, spacing: {} },
      { version: 1, brief: { use: '', size: 10 }, metrics: { upm: 1000 }, weight: { stem: 143, contrast: 0.7 }, proportion: { counterWidth: 308 }, traits: { aperture: 0.44 }, parts: { stem: { adjust: {}, nodes: { 'outer.topRight': { dx: -0.05, dy: 0.02, w: 143, h: 500 } } } }, letters: {}, spacing: {} },
      { version: 1, brief: { use: '', size: 10 }, metrics: { upm: 1000 }, weight: {}, proportion: {}, traits: {}, parts: {}, letters: { m: { offsets: { 'arch.width': -40 }, spacing: { right: 2 } }, a: { recipe: 'double' } }, spacing: { spaceRatio: 0.34 }, sideClasses: { 'xstem-left': 4 } },
    ];
    for (const raw of files) {
      const read = readProject(JSON.stringify(raw));
      expect(read.from).toBe(1);
      expect(read.newer).toBe(false);
      expect(read.project.version).toBe(PROJECT_VERSION);
      expect(outlines(read.project)).toBe(outlines(sanitizeProject({ ...raw, version: PROJECT_VERSION })));
    }
  });

  it('converts hook values to the phase 5 hook, so a stored change keeps its size', () => {
    // Version 1 measured hook depth on a frame twice as tall (x-height × 0.5, now × 0.24)
    // and reach a little further (counter width × 0.6, now × 0.5). Stored values are
    // additions to those defaults, so they scale by the same factors.
    const raw = {
      version: 1, brief: { use: '', size: 10 }, metrics: { upm: 1000 }, weight: {}, proportion: {}, traits: {},
      parts: { hook: { adjust: { depth: 20, reach: 12, join: 0.1 }, nodes: {} } },
      letters: { j: { offsets: { 'hook.depth': -10, 'hook.reach': 30, 'arch.width': 5 } } }, spacing: {},
    };
    const { project, notes } = readProject(JSON.stringify(raw));
    expect(project.parts.hook!.adjust.depth).toBeCloseTo(9.6, 9);
    expect(project.parts.hook!.adjust.reach).toBeCloseTo(10, 9);
    expect(project.parts.hook!.adjust.join).toBe(0.1);
    expect(project.letters.j.offsets!['hook.depth']).toBeCloseTo(-4.8, 9);
    expect(project.letters.j.offsets!['hook.reach']).toBeCloseTo(25, 9);
    expect(project.letters.j.offsets!['arch.width']).toBe(5);
    expect(notes.join(' ')).toMatch(/hook/);
  });

  it('opens a file from a newer version as far as it can, and says so', () => {
    const raw = { ...JSON.parse(serializeProject(busy())), version: PROJECT_VERSION + 1, somethingNew: { x: 1 } };
    const read = readProject(JSON.stringify(raw));
    expect(read.newer).toBe(true);
    expect(read.from).toBe(PROJECT_VERSION + 1);
    expect(read.project.weight.stem).toBe(96);
    expect(read.project).not.toHaveProperty('somethingNew');
  });

  it('opens damaged text as a blank project instead of failing', () => {
    const read = readProject('{ not json');
    expect(read.project).toEqual(defaultProject());
    expect(read.notes.join(' ')).toMatch(/could not be read/i);
  });

  it('migrates every step of a saved history', () => {
    const v1 = (stem: number) => ({ ...JSON.parse(serializeProject(setValue(defaultProject(), 'weight.stem', stem))), version: 1, parts: { hook: { adjust: { depth: 10 }, nodes: {} } } });
    const text = JSON.stringify({ version: 1, past: [v1(80), v1(90)], present: v1(100), future: [v1(110)] });
    const h = parseHistory(text)!;
    for (const p of [...h.past, h.present, ...h.future]) {
      expect(p.version).toBe(PROJECT_VERSION);
      expect(p.parts.hook!.adjust.depth).toBeCloseTo(4.8, 9);
    }
  });
});

describe('a project reopens identically', () => {
  it.each([['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project]), ['a busy file', busy()]])('%s: saved and read back, it writes the same bytes and draws the same letters', (_, p) => {
    const text = serializeProject(p);
    const read = readProject(text);
    expect(read.from).toBe(PROJECT_VERSION);
    expect(read.notes).toEqual([]);
    expect(serializeProject(read.project)).toBe(text);
    expect(outlines(read.project)).toBe(outlines(p));
  });

  it('reads its history back byte for byte', () => {
    let h = createHistory(defaultProject());
    h = push(h, presetProject('grotesque'));
    h = push(h, busy());
    const text = serializeHistory(h);
    expect(serializeHistory(parseHistory(text)!)).toBe(text);
  });
});
