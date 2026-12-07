// SVG export (added after phase 10): a glyph, a line of text, or every glyph, as SVG
// files for a drawing program. The outline is the font's own, as the exported OTF has
// it: every point at a whole unit, overlapping parts merged into one shape.
//
// One font unit is one SVG unit. The baseline is y = 0 and y runs down the page, so the
// box of a glyph runs from minus the ascender to minus the descender, and is as wide as
// the advance: placed side by side, the files space as the font does.

import { type Shape, bounds, toSvgPath, translate } from './geometry.ts';
import type { Model } from './assemble.ts';
import type { Project } from './project.ts';
import { glyphNameOf } from './charset.ts';
import { kernBetween } from './kerning.ts';
import { wholeUnits } from './otf.ts';
import { glifFileName } from './ufo.ts';

/** Merges overlapping contours into one outline: the boolean engine's union. */
export type Merge = (s: Shape) => Shape;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const num = (n: number) => String(Math.round(n * 100) / 100);

/** The outline as the font has it. */
const outlineOf = (contours: Shape, merge: Merge): Shape => (contours.length ? merge(wholeUnits(contours)) : []);

/** The box a drawing sits in: the advance wide, ascender to descender, grown to hold any ink outside it. */
function boxFor(model: Model, width: number, ink: Shape): { x: number; y: number; w: number; h: number } {
  let top = model.metrics.ascender, bottom = model.metrics.descender, left = 0, right = width;
  if (ink.length) {
    const b = bounds(ink);
    top = Math.max(top, Math.ceil(b.yMax));
    bottom = Math.min(bottom, Math.floor(b.yMin));
    left = Math.min(left, Math.floor(b.xMin));
    right = Math.max(right, Math.ceil(b.xMax));
  }
  return { x: left, y: -top, w: right - left, h: top - bottom };
}

function svgDocument(title: string, box: { x: number; y: number; w: number; h: number }, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)}" width="${num(box.w)}" height="${num(box.h)}">\n`
    + `  <title>${esc(title)}</title>\n${body}</svg>\n`;
}

const pathOf = (id: string, outline: Shape) => `  <path id="${esc(id)}" fill="#000" d="${toSvgPath(outline)}"/>\n`;

/** One glyph as an SVG file. */
export function glyphSvg(model: Model, name: string, merge: Merge): string {
  const g = model.byName[name];
  const outline = outlineOf(g.contours, merge);
  return svgDocument(name, boxFor(model, g.advance, outline), outline.length ? pathOf(glyphNameOf(name), outline) : '');
}

/**
 * A line of text as outlines, one path per letter, set as the word strip sets it: each
 * letter at its advance, pairs moved by their kerning. A character the font does not
 * have draws nothing and keeps a word space, as in the strip.
 */
export function textSvg(project: Project, model: Model, text: string, merge: Merge): string {
  let x = 0, body = '';
  let prev: string | null = null;
  const all: Shape = [];
  const names = new Set(model.names);
  let i = 0;
  for (const char of text) {
    const has = names.has(char);
    if (has && prev) x += kernBetween(project, model, prev, char);
    if (has) {
      const g = model.byName[char];
      const outline = outlineOf(g.contours, merge);
      if (outline.length) {
        const placed = translate(outline, x, 0);
        all.push(...placed);
        body += pathOf(`${glyphNameOf(char)}-${++i}`, placed);
      }
      x += g.advance;
    } else x += model.space;
    prev = has ? char : null;
  }
  return svgDocument(text, boxFor(model, x, all), body);
}

/** A file name for a glyph that is safe where case is ignored: capitals get an underscore, as in a UFO. */
export function svgFileName(name: string): string {
  return glifFileName(glyphNameOf(name)).replace(/\.glif$/, '.svg');
}

/** Every glyph as its own SVG file, by file name. */
export function allGlyphSvgs(model: Model, merge: Merge): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of model.names) out[svgFileName(name)] = glyphSvg(model, name, merge);
  return out;
}

/** A file name for a line of text: its letters and figures, shortened. */
export function textFileName(text: string): string {
  const clean = text.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `text-${clean || 'line'}.svg`;
}
