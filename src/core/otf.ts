// Builds an installable OTF (CFF outlines) in memory with opentype.js.
// Used for the live proof and for quick test installs. Release builds go through
// the UFO and fontmake instead (see ufo.ts and server/fontmake.ts).

import { Font, Glyph, Path } from 'opentype.js';
import type { Shape } from './geometry.ts';
import type { BooleanEngine } from './boolean.ts';
import { type FontSource, clipBounds, infoOfSource, postScriptName } from './font.ts';
import { styleMapOf } from './naming.ts';
import { addTable, kernGpos } from './gpos.ts';

/** Round to whole font units, as both CFF and UFO output expect. */
const r = (n: number) => Math.round(n);

export function shapeToPath(s: Shape): Path {
  const p = new Path();
  for (const c of s) {
    p.moveTo(r(c.start.x), r(c.start.y));
    for (const seg of c.segs) {
      if (seg.kind === 'line') p.lineTo(r(seg.to.x), r(seg.to.y));
      else p.curveTo(r(seg.c1.x), r(seg.c1.y), r(seg.c2.x), r(seg.c2.y), r(seg.to.x), r(seg.to.y));
    }
    p.close();
  }
  return p;
}

/** The outline with every point at a whole unit, as a UFO stores it. */
export function wholeUnits(contours: Shape): Shape {
  const q = (p: { x: number; y: number }) => ({ x: r(p.x), y: r(p.y) });
  return contours.map((c) => ({
    start: q(c.start),
    segs: c.segs.map((g) => (g.kind === 'line' ? { kind: 'line' as const, to: q(g.to) } : { kind: 'cubic' as const, c1: q(g.c1), c2: q(g.c2), to: q(g.to) })),
  }));
}

/**
 * Build the font. Overlapping parts are merged with the boolean engine first, so the
 * OTF has clean outlines like a release build would. From phase 8 the points are rounded
 * to whole units before the merge, as fontmake does (the UFO stores whole units and its
 * overlaps are removed after): where strokes cross at a shallow angle (a comma's tail on
 * its dot) the two orders put a corner a unit apart, which in a glyph that small is more
 * than half a percent of its area.
 */
export function buildOtf(src: FontSource, engine: BooleanEngine): ArrayBuffer {
  const glyphs = src.glyphs.map(
    (g) =>
      new Glyph({
        name: g.name,
        unicodes: g.unicodes,
        unicode: g.unicodes[0],
        advanceWidth: g.advance,
        path: shapeToPath(engine.union(wholeUnits(g.contours))),
      }),
  );
  const info = infoOfSource(src);
  const menu = styleMapOf(info);
  const clip = clipBounds(src);
  const menuStyle = menu.style === 'bold' ? 'Bold' : 'Regular';
  const font = new Font({
    // Names follow the four-style menu model, as the UFO's do (naming.ts).
    familyName: menu.family,
    styleName: menuStyle,
    fullName: `${src.familyName} ${src.styleName}`,
    unitsPerEm: src.upm,
    ascender: src.ascender,
    descender: src.descender,
    postScriptName: postScriptName(src),
    designer: src.designer || undefined,
    copyright: src.copyright || undefined,
    version: `Version ${src.version}`,
    weightClass: menu.weightClass,
    // Bold or regular by the menu model, not by weight: a Semibold is its own family's Regular.
    fsSelection: menu.style === 'bold' ? 32 : 64,
    glyphs,
    tables: {
      os2: {
        sxHeight: src.xHeight,
        sCapHeight: src.capHeight,
        // Clipping bounds on Windows: cover the ascender and descender and every glyph.
        usWinAscent: clip.ascent,
        usWinDescent: clip.descent,
        fsType: 0,
      },
    },
  });
  // The typographic family and style: the real family, whatever the menu model says.
  for (const platform of ['unicode', 'macintosh', 'windows'] as const) {
    const names = (font.names as unknown as Record<string, Record<string, { en: string }>>)[platform];
    names.preferredFamily = { en: src.familyName };
    names.preferredSubfamily = { en: src.styleName };
  }
  // opentype.js sets head.macStyle bold from the weight when it writes; it must agree
  // with the menu model instead (OS/2 keeps the real weight class).
  (font as unknown as { weightClass: number }).weightClass = menu.style === 'bold' ? 700 : 400;
  const buffer = font.toArrayBuffer();
  // Phase 8: kerning, as a GPOS kern feature (gpos.ts). Glyph indices follow src.glyphs.
  const pairs = src.kerning?.pairs ?? [];
  if (!pairs.length) return buffer;
  const index = new Map(src.glyphs.map((g, i) => [g.name, i]));
  const indexed = pairs.filter(([a, b]) => index.has(a) && index.has(b)).map(([a, b, v]) => [index.get(a)!, index.get(b)!, v] as [number, number, number]);
  return addTable(buffer, 'GPOS', kernGpos(indexed));
}

/** File name for an exported font, e.g. SansBuilderTest-Regular.otf */
export function fontFileName(src: FontSource, ext: 'otf' | 'ttf' | 'ufo'): string {
  return `${postScriptName(src)}.${ext}`;
}
