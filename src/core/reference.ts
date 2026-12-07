// A reference font behind the letter in the editor (phase 10; PLAN.md, "Open
// questions"). Any OTF, TTF or WOFF is read with opentype.js, and the glyph for the
// selected letter is drawn behind it, fitted so the two can be compared: by x-height
// (the default), by cap height, or unit for unit.
//
// It is a drawing aid. Nothing here reaches the font that is being drawn.

import { type Font, type Path, parse } from 'opentype.js';
import { type Contour, type Seg, type Shape, bounds, pt } from './geometry.ts';
import type { ReferenceFit } from './aids.ts';

export interface ReferenceFont {
  /** Family and style, as the font names itself. */
  name: string;
  upm: number;
  /** Heights measured on the font's own x and H, falling back to what its tables say. */
  xHeight: number;
  capHeight: number;
  /** The outline of a character in the font's own units, y up. Null when the font has no such glyph. */
  glyph(char: string): { contours: Shape; advance: number } | null;
}

/** An opentype.js path as contours: quadratic curves are raised to cubics, which lose nothing. */
function contoursOf(commands: Path['commands']): Shape {
  const out: Shape = [];
  let cur: Contour | null = null;
  let last = pt(0, 0);
  const close = () => {
    if (cur && cur.segs.length) {
      // A contour ends where it began.
      if (Math.abs(last.x - cur.start.x) > 1e-9 || Math.abs(last.y - cur.start.y) > 1e-9) cur.segs.push({ kind: 'line', to: cur.start });
      out.push(cur);
    }
    cur = null;
  };
  for (const c of commands) {
    if (c.type === 'M') {
      close();
      last = pt(c.x!, c.y!);
      cur = { start: last, segs: [] };
    } else if (c.type === 'Z') {
      close();
    } else if (cur) {
      let seg: Seg;
      const to = pt(c.x!, c.y!);
      if (c.type === 'L') seg = { kind: 'line', to };
      else if (c.type === 'C') seg = { kind: 'cubic', c1: pt(c.x1!, c.y1!), c2: pt(c.x2!, c.y2!), to };
      else {
        // Q: one control point q. The same curve as a cubic has controls two thirds of the way to q.
        const q = pt(c.x1!, c.y1!);
        seg = { kind: 'cubic', c1: pt(last.x + (2 / 3) * (q.x - last.x), last.y + (2 / 3) * (q.y - last.y)), c2: pt(to.x + (2 / 3) * (q.x - to.x), to.y + (2 / 3) * (q.y - to.y)), to };
      }
      (cur as Contour).segs.push(seg);
      last = to;
    }
  }
  close();
  return out;
}

const englishName = (font: Font, id: string): string => {
  const n = font.names as unknown as Record<string, Record<string, unknown> | undefined>;
  // opentype.js 2.0 groups names by platform; older files have them at the top.
  for (const group of [n.windows, n.macintosh, n.unicode, n] as (Record<string, unknown> | undefined)[]) {
    const entry = group?.[id] as Record<string, string> | undefined;
    const text = entry && typeof entry === 'object' ? entry.en ?? Object.values(entry)[0] : undefined;
    if (typeof text === 'string' && text) return text;
  }
  return '';
};

/** Read a font file. Throws when it is not a font opentype.js can read (WOFF2 is one such). */
export function readReference(buffer: ArrayBuffer): ReferenceFont {
  const font = parse(buffer);
  const glyph = (char: string) => {
    const g = font.charToGlyph(char);
    // charToGlyph gives .notdef for a character the font does not have.
    if (!g || g.name === '.notdef' || (g.unicode === undefined && !(g.unicodes?.length))) return null;
    return { contours: contoursOf(g.path.commands), advance: g.advanceWidth };
  };
  const top = (char: string): number | null => {
    const g = glyph(char);
    return g && g.contours.length ? bounds(g.contours).yMax : null;
  };
  const os2 = font.tables.os2 ?? {};
  const upm = font.unitsPerEm || 1000;
  const family = englishName(font, 'preferredFamily') || englishName(font, 'fontFamily');
  const style = englishName(font, 'preferredSubfamily') || englishName(font, 'fontSubfamily');
  return {
    name: [family, style].filter(Boolean).join(' ') || 'Reference',
    upm,
    xHeight: top('x') ?? (os2.sxHeight > 0 ? os2.sxHeight : upm * 0.5),
    capHeight: top('H') ?? (os2.sCapHeight > 0 ? os2.sCapHeight : upm * 0.7),
    glyph,
  };
}

/** How much the reference is scaled to sit behind a font with these heights. */
export function referenceScale(ref: ReferenceFont, ours: { upm: number; xHeight: number; capHeight: number }, fit: ReferenceFit): number {
  if (fit === 'x' && ref.xHeight > 0) return ours.xHeight / ref.xHeight;
  if (fit === 'cap' && ref.capHeight > 0) return ours.capHeight / ref.capHeight;
  return ours.upm / ref.upm;
}

/**
 * The reference's glyph for a character, scaled to this font and moved so the left edge
 * of its black sits at `inkLeft`: the two letters are compared shape on shape, whatever
 * their sidebearings are. Null when the reference has no such glyph.
 */
export function referenceShape(ref: ReferenceFont, char: string, ours: { upm: number; xHeight: number; capHeight: number }, fit: ReferenceFit, inkLeft: number): { contours: Shape; scale: number } | null {
  const g = ref.glyph(char);
  if (!g || !g.contours.length) return null;
  const k = referenceScale(ref, ours, fit);
  const left = bounds(g.contours).xMin * k;
  const map = (p: { x: number; y: number }) => pt(p.x * k - left + inkLeft, p.y * k);
  return {
    scale: k,
    contours: g.contours.map((c) => ({
      start: map(c.start),
      segs: c.segs.map((s) => (s.kind === 'line' ? { kind: 'line' as const, to: map(s.to) } : { kind: 'cubic' as const, c1: map(s.c1), c2: map(s.c2), to: map(s.to) })),
    })),
  };
}
