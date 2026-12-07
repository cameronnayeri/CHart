// The variable font (phase 9, PLAN.md: "Interpolation. Designspace export and a variable
// TTF through fontmake").
//
// Three masters on one weight axis: Light, Regular and Bold (masters.ts). Each is built
// as a font on its own, written as a UFO, and the three are described by a designspace
// file that fontmake compiles into a variable TTF. The Regular is the default, so the
// font is the Regular where variations are not supported.
//
// Interpolation is done on outlines, as the variable font does it: a glyph between two
// masters is each point moved the same share of the way. That needs every glyph to have
// the same contours, in the same order, with the same kinds of segments, in every master
// (`compatibility`). The generators keep a fixed list of nodes for that from phase 1.

import { buildModel, toFontSource } from './assemble.ts';
import type { FontSource, GlyphSource } from './font.ts';
import type { Shape } from './geometry.ts';
import { fontInfoOf } from './naming.ts';
import { postScriptName } from './font.ts';
import { type MasterId, MASTERS, MASTER_LABEL, locationOf, masterProject } from './masters.ts';
import type { Project } from './project.ts';
import { type FileMap, writeUfo } from './ufo.ts';

/** Named instances of the variable font: the standard weight names between the masters' places. */
const NAMED = [
  [100, 'Thin'], [200, 'ExtraLight'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'SemiBold'], [700, 'Bold'], [800, 'ExtraBold'], [900, 'Black'],
] as const;

/** Each master as a font source, at its place on the axis. */
export function masterSources(p: Project): { id: MasterId; location: number; src: FontSource }[] {
  const info = fontInfoOf(p);
  return MASTERS.map((id) => {
    const mp = masterProject(p, id);
    const src = toFontSource(buildModel(mp), { ...info, style: MASTER_LABEL[id] }, mp);
    return { id, location: locationOf(p, id), src };
  });
}

/** What a glyph's outline is made of, for comparing masters: contours and the kind of each segment, and its components. */
function structure(g: GlyphSource): string {
  const shape = (s: Shape) => s.map((c) => c.segs.map((x) => (x.kind === 'line' ? 'L' : 'C')).join('')).join('/');
  return g.components ? `${g.components.map((c) => c.base).join('+')}|${shape(g.ownContours ?? [])}` : shape(g.contours);
}

/** Glyphs whose masters cannot be interpolated, with the reason. Empty when every glyph can. */
export function compatibility(sources: { id: MasterId; src: FontSource }[]): string[] {
  const out: string[] = [];
  const [first, ...rest] = sources;
  const names = first.src.glyphs.map((g) => g.name);
  for (const s of rest) {
    if (s.src.glyphs.map((g) => g.name).join() !== names.join()) out.push(`${s.id}: the glyph list differs`);
  }
  for (const name of names) {
    const a = first.src.glyphs.find((g) => g.name === name)!;
    for (const s of rest) {
      const b = s.src.glyphs.find((g) => g.name === name);
      if (b && structure(a) !== structure(b)) out.push(`${name}: ${MASTER_LABEL[first.id]} and ${MASTER_LABEL[s.id]} have different outlines`);
    }
  }
  return out;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function lerpShape(a: Shape, b: Shape, t: number): Shape {
  const p = (x: { x: number; y: number }, y: { x: number; y: number }) => ({ x: lerp(x.x, y.x, t), y: lerp(x.y, y.y, t) });
  return a.map((c, i) => {
    const d = b[i];
    return {
      start: p(c.start, d.start),
      segs: c.segs.map((s, j) => {
        const e = d.segs[j];
        if (s.kind === 'line' || e.kind === 'line') return { kind: 'line' as const, to: p(s.to, e.to) };
        return { kind: 'cubic' as const, c1: p(s.c1, e.c1), c2: p(s.c2, e.c2), to: p(s.to, e.to) };
      }),
    };
  });
}

/**
 * The font at any weight between the Light and the Bold: each glyph's outline, advance
 * and component offsets, and each kerning pair, interpolated between the two masters
 * either side, as the variable font does. At a master's place it is that master.
 */
export function instanceSource(p: Project, weight: number): FontSource {
  const sources = masterSources(p);
  return interpolateSources(sources, weight);
}

/** The same, from master sources already built. */
export function interpolateSources(sources: { id: MasterId; location: number; src: FontSource }[], weight: number): FontSource {
  const sorted = [...sources].sort((a, b) => a.location - b.location);
  const w = Math.min(sorted[sorted.length - 1].location, Math.max(sorted[0].location, weight));
  let i = 0;
  while (i < sorted.length - 2 && w > sorted[i + 1].location) i++;
  const A = sorted[i], B = sorted[i + 1];
  const t = B.location === A.location ? 0 : (w - A.location) / (B.location - A.location);
  if (t <= 0) return A.src;
  if (t >= 1) return B.src;
  const glyphs = A.src.glyphs.map((g, k) => {
    const h = B.src.glyphs[k];
    return {
      ...g,
      advance: Math.round(lerp(g.advance, h.advance, t)),
      contours: lerpShape(g.contours, h.contours, t),
      ...(g.components
        ? {
            components: g.components.map((c, j) => ({ ...c, dx: Math.round(lerp(c.dx, h.components![j].dx, t)), dy: Math.round(lerp(c.dy, h.components![j].dy, t)) })),
            ownContours: lerpShape(g.ownContours ?? [], h.ownContours ?? [], t),
          }
        : {}),
    };
  });
  // Kerning: a pair in one master and not the other is 0 there.
  const pairs = new Map<string, [string, string, number, number]>();
  for (const [a, b, v] of A.src.kerning?.pairs ?? []) pairs.set(`${a}|${b}`, [a, b, v, 0]);
  for (const [a, b, v] of B.src.kerning?.pairs ?? []) {
    const k = `${a}|${b}`;
    const e = pairs.get(k);
    if (e) e[3] = v;
    else pairs.set(k, [a, b, 0, v]);
  }
  const kern = [...pairs.values()].map(([a, b, x, y]) => [a, b, Math.round(lerp(x, y, t))] as [string, string, number]).filter((x) => x[2] !== 0);
  const m = (k: 'xHeight' | 'capHeight' | 'ascender' | 'descender') => Math.round(lerp(A.src[k], B.src[k], t));
  return {
    ...A.src,
    styleName: `${Math.round(w)}`,
    xHeight: m('xHeight'),
    capHeight: m('capHeight'),
    ascender: m('ascender'),
    descender: m('descender'),
    glyphs,
    ...(A.src.kerning ? { kerning: { ...A.src.kerning, pairs: kern } } : {}),
  };
}

/** The family name the variable font's files carry: the PostScript family. */
function fileBase(p: Project): string {
  const info = fontInfoOf(p);
  return postScriptName({ familyName: info.family, styleName: 'Regular' } as FontSource).replace(/-Regular$/, '');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The designspace and its three UFOs, as files relative to one folder:
 * `<Family>.designspace` and `<Family>-Light.ufo/...` and so on.
 */
export function writeDesignspace(p: Project, sources = masterSources(p)): { files: FileMap; designspace: string; base: string } {
  const base = fileBase(p);
  const info = fontInfoOf(p);
  const files: FileMap = {};
  const lo = Math.min(...sources.map((s) => s.location)), hi = Math.max(...sources.map((s) => s.location));
  const def = sources.find((s) => s.id === 'regular')!.location;
  let srcXml = '';
  for (const s of sources) {
    const dir = `${base}-${MASTER_LABEL[s.id]}.ufo`;
    for (const [rel, text] of Object.entries(writeUfo(s.src))) files[`${dir}/${rel}`] = text;
    srcXml += `    <source filename="${esc(dir)}" name="${esc(`${info.family} ${MASTER_LABEL[s.id]}`)}" familyname="${esc(info.family)}" stylename="${MASTER_LABEL[s.id]}">\n`;
    // The default master carries the font-wide data (names, kerning groups) for fontmake.
    if (s.id === 'regular') srcXml += `      <lib copy="1"/>\n      <groups copy="1"/>\n      <features copy="1"/>\n      <info copy="1"/>\n`;
    srcXml += `      <location><dimension name="Weight" xvalue="${s.location}"/></location>\n    </source>\n`;
  }
  let instXml = '';
  for (const [w, name] of NAMED) {
    if (w < lo || w > hi) continue;
    instXml += `    <instance name="${esc(`${info.family} ${name}`)}" familyname="${esc(info.family)}" stylename="${name}" postscriptfontname="${esc(`${base}-${name}`)}">\n`;
    instXml += `      <location><dimension name="Weight" xvalue="${w}"/></location>\n    </instance>\n`;
  }
  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<designspace format="5.0">
  <axes>
    <axis tag="wght" name="Weight" minimum="${lo}" maximum="${hi}" default="${def}"/>
  </axes>
  <sources>
${srcXml}  </sources>
  <instances>
${instXml}  </instances>
</designspace>
`;
  const designspace = `${base}.designspace`;
  files[designspace] = xml;
  return { files, designspace, base };
}
