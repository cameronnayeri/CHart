// Kerning (phase 8, PLAN.md: "Kerning with side classes as groups, edited in the word
// strip, exported as a kern feature").
//
// A pair is the right side of one glyph against the left side of the next. Its groups
// are the side classes the spacing engine already uses: the n, m and h share a right
// side, so they kern alike; the o, c and e share a left side. A glyph whose side is its
// own is a group with itself and its accented forms (A with À Á Â Ã Ä Å). An accented
// letter is always in its base's groups.
//
// The project stores pairs by key, `first|second`, where each half is a group (`@id`) or
// a glyph (its name in the model). A pair of glyphs wins over a pair with a group, as in
// the UFO's kerning: glyph with glyph, then glyph with group, then group with glyph, then
// group with group.

import type { Model } from './assemble.ts';
import { ACCENTED } from './accents.ts';
import { glyphNameOf } from './charset.ts';
import { type Project, cloneProject } from './project.ts';
import { type Side, sideClassOf } from './spacing.ts';

export type KernScope = 'group' | 'glyph';

/** The base an accented glyph is built on, or the glyph itself. */
const baseOf = (name: string) => ACCENTED[name]?.base ?? name;

/**
 * The kerning group of one side of a glyph: its side class's id when the class is
 * shared, otherwise the production name of its base. ASCII either way, as feature code
 * needs. `right` is the side that faces the next glyph: a pair's first glyph kerns by it.
 */
export function kernGroupOf(_model: Model | null, name: string, side: Side): string {
  const base = baseOf(name);
  const cls = sideClassOf(base, side);
  return cls.members.length > 1 ? cls.id : glyphNameOf(base);
}

/**
 * Every group on each side, as lists of glyphs (model names). `first` holds the groups
 * a pair's first glyph is found in (right sides), `second` those of the second glyph.
 */
export function kernGroups(model: Model): { first: Record<string, string[]>; second: Record<string, string[]> } {
  const first: Record<string, string[]> = {}, second: Record<string, string[]> = {};
  for (const l of model.glyphs) {
    if (l.group === 'mark') continue;
    (first[kernGroupOf(model, l.name, 'right')] ??= []).push(l.name);
    (second[kernGroupOf(model, l.name, 'left')] ??= []).push(l.name);
  }
  return { first, second };
}

/** The key a pair is stored under, for its groups or for these two glyphs only. */
export function kernKey(model: Model, a: string, b: string, scope: KernScope): string {
  if (scope === 'glyph') return `${a}|${b}`;
  return `@${kernGroupOf(model, a, 'right')}|@${kernGroupOf(model, b, 'left')}`;
}

/** The kerning between two glyphs: the most specific stored pair, or 0. */
export function kernBetween(project: Project, model: Model, a: string, b: string): number {
  const k = project.kerning;
  if (!k) return 0;
  const ga = `@${kernGroupOf(model, a, 'right')}`, gb = `@${kernGroupOf(model, b, 'left')}`;
  return k[`${a}|${b}`] ?? k[`${a}|${gb}`] ?? k[`${ga}|${b}`] ?? k[`${ga}|${gb}`] ?? 0;
}

/** Which stored pair gives the kerning between two glyphs, if any. */
export function kernSource(project: Project, model: Model, a: string, b: string): string | undefined {
  const k = project.kerning;
  if (!k) return undefined;
  const ga = `@${kernGroupOf(model, a, 'right')}`, gb = `@${kernGroupOf(model, b, 'left')}`;
  return [`${a}|${b}`, `${a}|${gb}`, `${ga}|${b}`, `${ga}|${gb}`].find((key) => k[key] !== undefined);
}

/** Store or remove a pair. 0 removes it, so a pair dragged back to nothing leaves no trace. */
export function storeKern(p: Project, key: string, value: number | undefined): Project {
  const next = cloneProject(p);
  const k = { ...(next.kerning ?? {}) };
  if (value === undefined || value === 0) delete k[key];
  else k[key] = Math.round(value);
  if (Object.keys(k).length) next.kerning = k;
  else delete next.kerning;
  return next;
}

/** True when a key names two groups or glyphs that exist. Used when a file is read. */
export function validKernKey(key: string, glyphs: ReadonlySet<string>, groups: { first: ReadonlySet<string>; second: ReadonlySet<string> }): boolean {
  const parts = key.split('|');
  if (parts.length !== 2) return false;
  const [a, b] = parts;
  const ok = (x: string, side: 'first' | 'second') => (x.startsWith('@') ? groups[side].has(x.slice(1)) : glyphs.has(x));
  return ok(a, 'first') && ok(b, 'second');
}

/**
 * Every pair of glyphs with kerning, as a font needs it: groups expanded, exceptions
 * applied. Only pairs that are not 0.
 */
export function kernPairs(project: Project, model: Model): [string, string, number][] {
  const k = project.kerning;
  if (!k || !Object.keys(k).length) return [];
  const groups = kernGroups(model);
  const members = (x: string, side: 'first' | 'second') => (x.startsWith('@') ? groups[side][x.slice(1)] ?? [] : [x]);
  const seen = new Set<string>();
  const out: [string, string, number][] = [];
  // Every glyph pair touched by a stored pair, then its value by the lookup order.
  for (const key of Object.keys(k)) {
    const [a, b] = key.split('|');
    for (const x of members(a, 'first')) {
      for (const y of members(b, 'second')) {
        const id = `${x}|${y}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const v = kernBetween(project, model, x, y);
        if (v !== 0) out.push([x, y, v]);
      }
    }
  }
  return out;
}

/** The pairs as the UFO stores them: groups as `public.kern1.<id>` and `public.kern2.<id>`, glyphs by production name. */
export function ufoKerning(project: Project, model: Model): { groups: Record<string, string[]>; kerning: Record<string, Record<string, number>> } {
  const g = kernGroups(model);
  const groups: Record<string, string[]> = {};
  for (const [id, names] of Object.entries(g.first)) groups[`public.kern1.${id}`] = names.map(glyphNameOf);
  for (const [id, names] of Object.entries(g.second)) groups[`public.kern2.${id}`] = names.map(glyphNameOf);
  const kerning: Record<string, Record<string, number>> = {};
  for (const [key, v] of Object.entries(project.kerning ?? {})) {
    const [a, b] = key.split('|');
    const first = a.startsWith('@') ? `public.kern1.${a.slice(1)}` : glyphNameOf(a);
    const second = b.startsWith('@') ? `public.kern2.${b.slice(1)}` : glyphNameOf(b);
    (kerning[first] ??= {})[second] = v;
  }
  return { groups, kerning };
}
