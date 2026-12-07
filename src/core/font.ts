// Font source types, and the phase 0 font: one hardcoded n, plus the space and .notdef
// every font needs. From phase 1 on the app's glyphs come from parts and parameters
// (see assemble.ts). The hardcoded n stays as a fixed reference for the export tests
// and the boolean spike.

import { type Contour, type Shape, bounds, pt, line, cubic } from './geometry.ts';
import { type FontInfo, postScriptNameOf } from './naming.ts';

export interface GlyphSource {
  name: string;
  unicodes: number[];
  advance: number;
  /** The whole outline. Contours may overlap. Overlaps are removed by the boolean engine or by fontmake. */
  contours: Shape;
  /**
   * Phase 8: other glyphs it is made of, by production name, and the contours of its own.
   * The UFO keeps these as components; the in-browser OTF uses the whole outline.
   */
  components?: { base: string; dx: number; dy: number }[];
  ownContours?: Shape;
}

export interface FontSource {
  familyName: string;
  styleName: string;
  version: string;
  designer: string;
  copyright?: string;
  upm: number;
  xHeight: number;
  capHeight: number;
  ascender: number;
  descender: number;
  glyphs: GlyphSource[];
  /** Phase 8: kerning groups and pairs, as the UFO stores them, and the glyph pairs a GPOS table needs. */
  kerning?: { groups: Record<string, string[]>; kerning: Record<string, Record<string, number>>; pairs: [string, string, number][] };
}

/** Left stem of the n: a plain rectangle from the baseline to the x-height. */
export const nStem: Contour = {
  start: pt(70, 0),
  segs: [line(154, 0), line(154, 500), line(70, 500), line(70, 0)],
};

/**
 * Arch and right stem of the n, drawn as one shape that runs into the left stem,
 * the way parts will overlap once letters are assembled from parts.
 * Counter-clockwise, nodes at extremes, horizontal and vertical handles.
 */
export const nArch: Contour = {
  start: pt(434, 0),
  segs: [
    line(518, 0),
    line(518, 330),
    cubic(518, 445, 450, 510, 330, 510), // outer apex, 10 units of overshoot
    cubic(240, 510, 175, 470, 125, 420), // outer edge enters the stem
    line(125, 360),
    cubic(170, 410, 230, 432, 300, 432), // inner apex
    cubic(395, 432, 434, 390, 434, 310),
    line(434, 0),
  ],
};

export const nGlyph: GlyphSource = {
  name: 'n',
  unicodes: [0x6e],
  advance: 584,
  contours: [nStem, nArch],
};

export const notdef: GlyphSource = {
  name: '.notdef',
  unicodes: [],
  advance: 500,
  contours: [
    { start: pt(50, 0), segs: [line(450, 0), line(450, 700), line(50, 700), line(50, 0)] },
    // hole, clockwise
    { start: pt(100, 50), segs: [line(100, 650), line(400, 650), line(400, 50), line(100, 50)] },
  ],
};

const space: GlyphSource = { name: 'space', unicodes: [0x20], advance: 260, contours: [] };

/** PostScript name, e.g. SansBuilderTest-Regular. Also the base of exported file names (naming.ts). */
export function postScriptName(src: FontSource): string {
  return postScriptNameOf(infoOfSource(src));
}

/** The naming fields of a font source. */
export function infoOfSource(src: FontSource): FontInfo {
  return { family: src.familyName, style: src.styleName, version: src.version, designer: src.designer, copyright: src.copyright ?? '' };
}

export function phase0Font(): FontSource {
  return {
    familyName: 'Sans Builder Test',
    styleName: 'Regular',
    version: '0.001',
    designer: 'Cameron Nayeri',
    upm: 1000,
    xHeight: 500,
    capHeight: 700,
    ascender: 740,
    descender: -220,
    glyphs: [notdef, space, nGlyph],
  };
}

/**
 * Vertical extent for the clipping metrics (OS/2 usWinAscent and usWinDescent): the
 * ascender and descender, or further where a letter reaches past them, so Windows
 * never clips a glyph.
 */
export function clipBounds(src: FontSource): { ascent: number; descent: number } {
  let yMax = src.ascender, yMin = src.descender;
  for (const g of src.glyphs) {
    if (!g.contours.length) continue;
    const b = bounds(g.contours);
    yMax = Math.max(yMax, b.yMax);
    yMin = Math.min(yMin, b.yMin);
  }
  return { ascent: Math.ceil(yMax), descent: Math.ceil(-yMin) };
}
