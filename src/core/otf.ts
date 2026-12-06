// Builds an installable OTF (CFF outlines) in memory with opentype.js.
// Used for the live proof and for quick test installs. Release builds go through
// the UFO and fontmake instead (see ufo.ts and server/fontmake.ts).

import { Font, Glyph, Path } from 'opentype.js';
import type { Shape } from './geometry.ts';
import type { BooleanEngine } from './boolean.ts';
import { type FontSource, postScriptName } from './font.ts';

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

/**
 * Build the font. Overlapping parts are merged with the boolean engine first, so the
 * OTF has clean outlines like a release build would.
 */
export function buildOtf(src: FontSource, engine: BooleanEngine): ArrayBuffer {
  const glyphs = src.glyphs.map(
    (g) =>
      new Glyph({
        name: g.name,
        unicodes: g.unicodes,
        unicode: g.unicodes[0],
        advanceWidth: g.advance,
        path: shapeToPath(engine.union(g.contours)),
      }),
  );
  const font = new Font({
    familyName: src.familyName,
    styleName: src.styleName,
    unitsPerEm: src.upm,
    ascender: src.ascender,
    descender: src.descender,
    postScriptName: postScriptName(src),
    designer: src.designer,
    version: `Version ${src.version}`,
    weightClass: 400,
    glyphs,
    tables: {
      os2: {
        sxHeight: src.xHeight,
        sCapHeight: src.capHeight,
        // Clipping bounds on Windows: cover the full ascender and descender, not just the glyphs drawn so far.
        usWinAscent: src.ascender,
        usWinDescent: -src.descender,
      },
    },
  });
  return font.toArrayBuffer();
}

/** File name for an exported font, e.g. SansBuilderTest-Regular.otf */
export function fontFileName(src: FontSource, ext: 'otf' | 'ttf' | 'ufo'): string {
  return `${postScriptName(src)}.${ext}`;
}
