// SVG export (added after phase 10, at the owner's request): the letter in the editor,
// the word strip's text as outlines, or every glyph, as SVG files a drawing program
// opens. The outline is the font's own: whole units, overlaps removed, as the exported
// OTF has it.
//
// Done when: a glyph's SVG holds exactly the outline the OTF holds, upright, in a box
// from the ascender to the descender as wide as its advance; a line of text is set with
// its spacing and kerning; every glyph gets a file, with names that do not collide on a
// file system that ignores case.

import { describe, expect, it } from 'vitest';
import { parse } from 'opentype.js';
import { buildModel, toFontSource, GLYPHS } from '../src/core/assemble.ts';
import { buildOtf } from '../src/core/otf.ts';
import { defaultProject } from '../src/core/project.ts';
import { storeKern } from '../src/core/kerning.ts';
import { allGlyphSvgs, glyphSvg, svgFileName, textSvg } from '../src/core/svg.ts';
import { nodeEngine } from './helpers.ts';

const viewBox = (svg: string) => /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number);
const paths = (svg: string) => [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1]);
/** Every coordinate pair of a path, in order. */
const points = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const subpaths = (d: string) => (d.match(/M/g) ?? []).length;

describe('a glyph as SVG', async () => {
  const engine = await nodeEngine();
  const model = buildModel(defaultProject());
  const n = model.byName.n;
  const svg = glyphSvg(model, 'n', engine.union);

  it('is one SVG file with one black path, in a box as wide as the advance, from the ascender to the descender', () => {
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    expect(paths(svg)).toHaveLength(1);
    expect(svg).toContain('fill="#000"');
    const [x, y, w, h] = viewBox(svg);
    expect([x, w]).toEqual([0, n.advance]);
    expect(y).toBe(-model.metrics.ascender);
    expect(h).toBe(model.metrics.ascender - model.metrics.descender);
    expect(svg).toContain(`width="${n.advance}"`);
  });

  it('holds the outline the exported font holds: whole units, overlaps removed, upright', () => {
    const font = parse(buildOtf(toFontSource(model), engine));
    const glyph = font.charToGlyph('n');
    const inFont = glyph.path.commands.flatMap((c) => [c.x1, c.y1, c.x2, c.y2, c.x, c.y].filter((v): v is number => v !== undefined));
    const d = paths(svg)[0];
    // The same numbers, with y turned over: SVG's y runs down the page.
    expect(points(d)).toEqual(inFont.map((v, i) => (i % 2 ? (v === 0 ? 0 : -v) : v)));
    expect(subpaths(d)).toBe(1); // stem and arch are one shape
    expect(subpaths(paths(glyphSvg(model, 'o', engine.union))[0])).toBe(2); // the round and its counter
    // Upright: the top of the n is above the baseline, which is y = 0.
    const ys = points(d).filter((_, i) => i % 2 === 1);
    expect(Math.min(...ys)).toBe(-510);
    expect(Math.max(...ys)).toBe(0);
  });

  it('grows the box to hold ink outside it, and names the glyph', () => {
    const tall = glyphSvg(model, 'Å', engine.union);
    const [, y, , h] = viewBox(tall);
    const ys = points(paths(tall)[0]).filter((_, i) => i % 2 === 1);
    expect(y).toBeLessThanOrEqual(Math.min(...ys));
    expect(y + h).toBeGreaterThanOrEqual(Math.max(...ys));
    expect(tall).toContain('<title>Å</title>');
    expect(glyphSvg(model, '&', engine.union)).toContain('<title>&amp;</title>');
  });

  it('gives a glyph with no outline an empty box of its width', () => {
    const space = glyphSvg(model, ' ', engine.union);
    expect(paths(space)).toHaveLength(0);
    expect(viewBox(space)[2]).toBe(model.byName[' '].advance);
  });
});

describe('a line of text as SVG', async () => {
  const engine = await nodeEngine();
  const project = storeKern(defaultProject(), 'T|o', -60);
  const model = buildModel(project);

  it('sets each letter at its place: advances, the word space, and kerning', () => {
    const svg = textSvg(project, model, 'To no', engine.union);
    const d = paths(svg);
    expect(d).toHaveLength(4); // the space draws nothing
    const left = (p: string) => Math.min(...points(p).filter((_, i) => i % 2 === 0));
    const T = model.byName.T, o = model.byName.o, n = model.byName.n;
    const inkLeft = (name: string) => Math.min(...model.byName[name].contours.flatMap((c) => [c.start.x, ...c.segs.map((s) => s.to.x)]));
    expect(left(d[0])).toBeCloseTo(inkLeft('T'), 0);
    // The o sits after the T, pulled in by the pair's kerning.
    expect(left(d[1])).toBeCloseTo(T.advance - 60 + inkLeft('o'), 0);
    const afterSpace = T.advance - 60 + o.advance + model.space;
    expect(left(d[2])).toBeCloseTo(afterSpace + inkLeft('n'), 0);
    expect(left(d[3])).toBeCloseTo(afterSpace + n.advance + inkLeft('o'), 0);
    expect(viewBox(svg)[2]).toBe(afterSpace + n.advance + o.advance);
    expect(svg).toContain('<title>To no</title>');
  });

  it('leaves out characters the font does not have, and keeps their place', () => {
    const svg = textSvg(project, model, 'n一n', engine.union);
    expect(paths(svg)).toHaveLength(2);
    expect(viewBox(svg)[2]).toBe(model.byName.n.advance * 2 + model.space);
  });
});

describe('every glyph as SVG', async () => {
  const engine = await nodeEngine();
  const model = buildModel(defaultProject());
  const files = allGlyphSvgs(model, engine.union);

  it('makes one file per glyph', () => {
    expect(Object.keys(files)).toHaveLength(GLYPHS.length);
    for (const svg of Object.values(files)) expect(svg.startsWith('<svg ')).toBe(true);
  });

  it('names files so that none collide where case is ignored, as on a Mac', () => {
    const names = Object.keys(files);
    expect(new Set(names.map((f) => f.toLowerCase())).size).toBe(names.length);
    expect(svgFileName('a')).toBe('a.svg');
    expect(svgFileName('A')).toBe('A_.svg');
    expect(svgFileName('é')).toBe('eacute.svg');
    expect(svgFileName('.')).toBe('period.svg');
    for (const f of names) expect(f).toMatch(/^[\w.-]+\.svg$/);
  });
});
