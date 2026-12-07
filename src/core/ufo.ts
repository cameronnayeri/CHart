// Writes a UFO 3 source as a map of relative file path to file contents.
// The UFO keeps overlapping parts as separate contours. fontmake removes the
// overlaps when it compiles release fonts, and Glyphs or Fontra can open it as is.

import type { Contour } from './geometry.ts';
import { type FontSource, type GlyphSource, clipBounds, infoOfSource, postScriptName } from './font.ts';
import { styleMapOf, versionParts } from './naming.ts';

export type FileMap = Record<string, string>;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PLIST_HEAD =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
  '<plist version="1.0">\n';

export type PlistValue = string | number | boolean | PlistValue[] | { [k: string]: PlistValue };

function plistValue(v: PlistValue, indent: string): string {
  if (typeof v === 'string') return `${indent}<string>${esc(v)}</string>\n`;
  if (typeof v === 'boolean') return `${indent}<${v}/>\n`;
  if (typeof v === 'number') return Number.isInteger(v) ? `${indent}<integer>${v}</integer>\n` : `${indent}<real>${v}</real>\n`;
  if (Array.isArray(v)) return `${indent}<array>\n${v.map((x) => plistValue(x, indent + '  ')).join('')}${indent}</array>\n`;
  const keys = Object.keys(v);
  return `${indent}<dict>\n${keys.map((k) => `${indent}  <key>${esc(k)}</key>\n${plistValue(v[k], indent + '  ')}`).join('')}${indent}</dict>\n`;
}

export const plist = (v: PlistValue) => PLIST_HEAD + plistValue(v, '') + '</plist>\n';

/**
 * Glyph name to .glif file name, following the UFO 3 user name to file name rules
 * for the names this app produces: capitals get an underscore after them, a leading
 * period becomes an underscore, and illegal characters become underscores.
 */
export function glifFileName(name: string): string {
  let out = '';
  for (const ch of name) {
    if (/[\x00-\x1f\x7f"*+/:<>?[\\\]|]/.test(ch)) out += '_';
    else out += ch;
    if (ch >= 'A' && ch <= 'Z') out += '_';
  }
  if (out.startsWith('.')) out = '_' + out.slice(1);
  return out + '.glif';
}

const r = (n: number) => Math.round(n);

function glifContour(c: Contour): string {
  // The last segment ends on the start point, so that segment's end stands for it.
  let s = '      <contour>\n';
  for (const seg of c.segs) {
    if (seg.kind === 'line') {
      s += `        <point x="${r(seg.to.x)}" y="${r(seg.to.y)}" type="line"/>\n`;
    } else {
      s += `        <point x="${r(seg.c1.x)}" y="${r(seg.c1.y)}"/>\n`;
      s += `        <point x="${r(seg.c2.x)}" y="${r(seg.c2.y)}"/>\n`;
      s += `        <point x="${r(seg.to.x)}" y="${r(seg.to.y)}" type="curve"/>\n`;
    }
  }
  return s + '      </contour>\n';
}

export function glif(g: GlyphSource): string {
  let s = `<?xml version="1.0" encoding="UTF-8"?>\n<glyph name="${esc(g.name)}" format="2">\n`;
  s += `  <advance width="${r(g.advance)}"/>\n`;
  for (const u of g.unicodes) s += `  <unicode hex="${u.toString(16).toUpperCase().padStart(4, '0')}"/>\n`;
  // Phase 8: a glyph made of other glyphs keeps them as components (and any contours of its own).
  const contours = g.components ? g.ownContours ?? [] : g.contours;
  const components = (g.components ?? []).map((c) => {
    const dx = r(c.dx), dy = r(c.dy);
    return `    <component base="${esc(c.base)}"${dx ? ` xOffset="${dx}"` : ''}${dy ? ` yOffset="${dy}"` : ''}/>\n`;
  }).join('');
  s += '  <outline>\n' + components + contours.map(glifContour).join('') + '  </outline>\n</glyph>\n';
  return s;
}

/** All files of the UFO, keyed by path relative to the .ufo folder. */
export function writeUfo(src: FontSource): FileMap {
  const info = infoOfSource(src);
  const { major, minor } = versionParts(info);
  const menu = styleMapOf(info);
  const clip = clipBounds(src);
  const files: FileMap = {};
  files['metainfo.plist'] = plist({ creator: 'com.cameronnayeri.chart', formatVersion: 3 });
  const fontinfo: Record<string, PlistValue> = {
    familyName: src.familyName,
    styleName: src.styleName,
    // The four-style menu model (naming.ts): a style other than Regular or Bold is its own family there.
    styleMapFamilyName: menu.family,
    styleMapStyleName: menu.style,
    versionMajor: major,
    versionMinor: minor,
    unitsPerEm: src.upm,
    xHeight: src.xHeight,
    capHeight: src.capHeight,
    ascender: src.ascender,
    descender: src.descender,
    openTypeHheaAscender: src.ascender,
    openTypeHheaDescender: src.descender,
    openTypeHheaLineGap: 0,
    openTypeOS2TypoAscender: src.ascender,
    openTypeOS2TypoDescender: src.descender,
    openTypeOS2TypoLineGap: 0,
    openTypeOS2WinAscent: clip.ascent,
    openTypeOS2WinDescent: clip.descent,
    openTypeOS2WeightClass: menu.weightClass,
    // Installable embedding: every app may use the font.
    openTypeOS2Type: [],
    postscriptFontName: postScriptName(src),
  };
  if (menu.family !== src.familyName) {
    fontinfo.openTypeNamePreferredFamilyName = src.familyName;
    fontinfo.openTypeNamePreferredSubfamilyName = src.styleName;
  }
  if (src.designer) fontinfo.openTypeNameDesigner = src.designer;
  if (src.copyright) fontinfo.copyright = src.copyright;
  files['fontinfo.plist'] = plist(fontinfo);
  files['lib.plist'] = plist({ 'public.glyphOrder': src.glyphs.map((g) => g.name) });
  files['layercontents.plist'] = plist([['public.default', 'glyphs']]);
  const contents: Record<string, string> = {};
  for (const g of src.glyphs) {
    const file = glifFileName(g.name);
    contents[g.name] = file;
    files[`glyphs/${file}`] = glif(g);
  }
  files['glyphs/contents.plist'] = plist(contents);
  // Phase 8: kerning groups (the side classes) and pairs. fontmake writes them into a kern feature.
  if (src.kerning) {
    const present = new Set(src.glyphs.map((g) => g.name));
    const groups: Record<string, PlistValue> = {};
    for (const [name, members] of Object.entries(src.kerning.groups)) {
      const m = members.filter((x) => present.has(x));
      if (m.length) groups[name] = m;
    }
    files['groups.plist'] = plist(groups);
    if (Object.keys(src.kerning.kerning).length) files['kerning.plist'] = plist(src.kerning.kerning as Record<string, PlistValue>);
  }
  return files;
}
