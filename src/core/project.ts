// The project file: the only state the app has. Everything drawn or exported is a
// pure function of this object. Each level stores only what differs from the level
// above it, so a new project is almost empty.

import { type PartType, FONT_SECTIONS, PART_TYPES, SCHEMA, hasParam, paramDef, splitId } from './schema.ts';
import { type Side, SIDE_CLASSES, sideClassOf } from './spacing.ts';
import { ALTERNATES } from './recipes.ts';
import { type FontInfo, type FontInfoKey, FONT_INFO_DEFAULTS, FONT_INFO_KEYS, MAX_NAME } from './naming.ts';
import { GLYPHS, groupOf } from './assemble.ts';
import { kernGroupOf, validKernKey } from './kerning.ts';
import type { MasterData } from './masters.ts';

const SHARED_CLASS_IDS = new Set(SIDE_CLASSES.map((c) => c.id));

/**
 * Version of the file format. Every change ships with a migration in migrate.ts.
 * 1: phases 1 to 5. 2: phase 6 (font names; the hook measured as in phase 5).
 * 3: phase 8 (kerning). 4: phase 9 (masters, trait rules, optical size).
 */
export const PROJECT_VERSION = 4;

/**
 * A hand edit: how far a node (or a handle, `outer.apex.out`) moved from where the
 * generator put it, as a share of the part's width (dx) and height (dy). `w` and `h`
 * record the part's size when the edit was made, so an edit made far from the current
 * values can be marked.
 */
export interface NodeDelta {
  dx: number;
  dy: number;
  w?: number;
  h?: number;
}

/** Where a hand edit is stored: on the part (every letter using it), or on one letter's part instance. */
export type NodeTarget =
  | { scope: 'part'; part: PartType; node: string }
  | { scope: 'letter'; letter: string; key: string; node: string };

/**
 * A whole part moved within one letter (phase 10), in font units on the page. It is
 * applied after the letter is put together, so no other part follows it.
 */
export interface PartMove {
  dx: number;
  dy: number;
}

/** One change a gesture in the editor makes: a hand edit, or a part moved in one letter. */
export type ShapeEdit =
  | { kind: 'node'; target: NodeTarget; delta: NodeDelta | undefined }
  | { kind: 'move'; letter: string; key: string; move: PartMove | undefined };

export interface PartData {
  /** Added to the part's default, for every letter that uses the part. */
  adjust: Record<string, number>;
  /** Hand edits to named nodes, in the part's own frame. Filled in from phase 4. */
  nodes: Record<string, NodeDelta>;
}

export interface LetterData {
  recipe?: string;
  /** Added on top of the inherited value, for this letter only. Keyed by parameter id. */
  offsets?: Record<string, number>;
  spacing?: { left?: number; right?: number };
  /** Hand edits for this letter only, keyed `<part instance>.<node>`, e.g. `arch2.inner.apex`. */
  nodes?: Record<string, NodeDelta>;
  /** Whole parts moved in this letter only (phase 10), keyed by part instance, e.g. `stem`. */
  moves?: Record<string, PartMove>;
}

export interface Project {
  version: number;
  brief: { use: string; size: number };
  /** Font names that differ from the defaults (naming.ts). Absent when none do. */
  font?: Partial<FontInfo>;
  /** Level 1 and 2 values that differ from the schema default. `metrics.upm` is always present. */
  metrics: Record<string, number>;
  weight: Record<string, number>;
  proportion: Record<string, number>;
  traits: Record<string, number>;
  parts: Partial<Record<PartType, PartData>>;
  letters: Record<string, LetterData>;
  spacing: Record<string, number>;
  /** Offsets on shared side classes (spacing.ts), keyed by class id. Absent when empty. */
  sideClasses?: Record<string, number>;
  /** Kerning pairs (phase 8, kerning.ts), keyed `first|second`, each a group (`@id`) or a glyph. Absent when empty. */
  kerning?: Record<string, number>;
  /** The Light and Bold masters (phase 9, masters.ts): their stem, place on the weight axis, and own values. Absent when they follow the defaults. */
  masters?: Partial<Record<'light' | 'bold', MasterData>>;
  /** Each trait's weight rule where it differs from the default (phase 9). */
  traitRules?: Record<string, 'consistent' | 'exaggerated'>;
  /** The size in points the values are drawn for (phase 9, the optical-size macro). Absent: 12. */
  opticalSize?: number;
  /**
   * Set only on a Light or Bold master as masterProject builds it, never saved: choices
   * the Regular's construction made that the master has to share to interpolate
   * (assemble.ts, structureOf).
   */
  structure?: { e?: 'above' | 'below' };
}

export function defaultProject(): Project {
  return {
    version: PROJECT_VERSION,
    brief: { use: '', size: 10 },
    metrics: { upm: 1000 },
    weight: {},
    proportion: {},
    traits: {},
    parts: {},
    letters: {},
    spacing: {},
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function readMove(d: unknown): PartMove | null {
  if (!isObj(d) || !isNum(d.dx) || !isNum(d.dy) || (d.dx === 0 && d.dy === 0)) return null;
  return { dx: d.dx, dy: d.dy };
}

function readDelta(d: unknown): NodeDelta | null {
  if (!isObj(d) || !isNum(d.dx) || !isNum(d.dy)) return null;
  const out: NodeDelta = { dx: d.dx, dy: d.dy };
  if (isNum(d.w) && d.w > 0 && isNum(d.h) && d.h > 0) {
    out.w = d.w;
    out.h = d.h;
  }
  return out;
}

/**
 * Turn anything read from disk into a valid project. Unknown keys and values that are
 * not finite numbers are dropped, so a damaged or hand-edited file still opens.
 */
export function sanitizeProject(raw: unknown): Project {
  const p = defaultProject();
  if (!isObj(raw)) return p;
  if (isObj(raw.brief)) {
    if (typeof raw.brief.use === 'string') p.brief.use = raw.brief.use;
    if (isNum(raw.brief.size) && raw.brief.size > 0) p.brief.size = raw.brief.size;
  }
  if (isObj(raw.font)) {
    const font: Partial<FontInfo> = {};
    for (const key of FONT_INFO_KEYS) {
      const v = raw.font[key];
      if (typeof v === 'string' && v.trim() && v.trim() !== FONT_INFO_DEFAULTS[key]) font[key] = v.trim().slice(0, MAX_NAME);
    }
    if (Object.keys(font).length) p.font = font;
  }
  for (const section of FONT_SECTIONS) {
    const src = raw[section];
    if (!isObj(src)) continue;
    for (const [key, value] of Object.entries(src)) {
      if (isNum(value) && hasParam(`${section}.${key}`)) p[section][key] = value;
    }
  }
  if (isObj(raw.parts)) {
    for (const part of PART_TYPES) {
      const src = raw.parts[part];
      if (!isObj(src)) continue;
      const data: PartData = { adjust: {}, nodes: {} };
      if (isObj(src.adjust)) {
        for (const [key, value] of Object.entries(src.adjust)) {
          if (isNum(value) && hasParam(`${part}.${key}`)) data.adjust[key] = value;
        }
      }
      if (isObj(src.nodes)) {
        for (const [name, d] of Object.entries(src.nodes)) {
          const delta = readDelta(d);
          if (delta) data.nodes[name] = delta;
        }
      }
      if (Object.keys(data.adjust).length || Object.keys(data.nodes).length) p.parts[part] = data;
    }
  }
  if (isObj(raw.letters)) {
    for (const [name, src] of Object.entries(raw.letters)) {
      if (!isObj(src)) continue;
      const letter: LetterData = {};
      if (typeof src.recipe === 'string') letter.recipe = src.recipe;
      if (isObj(src.offsets)) {
        const offsets: Record<string, number> = {};
        for (const [id, value] of Object.entries(src.offsets)) if (isNum(value) && hasParam(id)) offsets[id] = value;
        if (Object.keys(offsets).length) letter.offsets = offsets;
      }
      if (isObj(src.nodes)) {
        const nodes: Record<string, NodeDelta> = {};
        for (const [name, d] of Object.entries(src.nodes)) {
          const delta = readDelta(d);
          if (delta) nodes[name] = delta;
        }
        if (Object.keys(nodes).length) letter.nodes = nodes;
      }
      if (isObj(src.moves)) {
        const moves: Record<string, PartMove> = {};
        for (const [key, d] of Object.entries(src.moves)) {
          const move = readMove(d);
          if (move) moves[key] = move;
        }
        if (Object.keys(moves).length) letter.moves = moves;
      }
      if (isObj(src.spacing)) {
        const spacing: { left?: number; right?: number } = {};
        if (isNum(src.spacing.left)) spacing.left = src.spacing.left;
        if (isNum(src.spacing.right)) spacing.right = src.spacing.right;
        if (spacing.left !== undefined || spacing.right !== undefined) letter.spacing = spacing;
      }
      if (Object.keys(letter).length) p.letters[name] = letter;
    }
  }
  if (isObj(raw.sideClasses)) {
    const classes: Record<string, number> = {};
    for (const [id, value] of Object.entries(raw.sideClasses)) if (isNum(value) && value !== 0 && SHARED_CLASS_IDS.has(id)) classes[id] = value;
    if (Object.keys(classes).length) p.sideClasses = classes;
  }
  if (isObj(raw.kerning)) {
    const known = kernNames();
    const kerning: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw.kerning)) if (isNum(value) && value !== 0 && validKernKey(key, known.glyphs, known.groups)) kerning[key] = Math.round(value);
    if (Object.keys(kerning).length) p.kerning = kerning;
  }
  // Phase 9: masters, trait rules, optical size.
  if (isObj(raw.masters)) {
    const masters: Partial<Record<'light' | 'bold', MasterData>> = {};
    for (const id of ['light', 'bold'] as const) {
      const src = raw.masters[id];
      if (!isObj(src)) continue;
      const m: MasterData = {};
      if (isNum(src.stem) && src.stem > 0) m.stem = src.stem;
      if (isNum(src.location) && src.location >= 1 && src.location <= 1000) m.location = Math.round(src.location);
      const own = readOwn(src.own);
      if (own) m.own = own;
      if (Object.keys(m).length) masters[id] = m;
    }
    if (Object.keys(masters).length) p.masters = masters;
  }
  if (isObj(raw.traitRules)) {
    const rules: Record<string, 'consistent' | 'exaggerated'> = {};
    for (const [id, rule] of Object.entries(raw.traitRules)) {
      if (hasParam(id) && paramDef(id).group === 'Traits' && (rule === 'consistent' || rule === 'exaggerated')) rules[id] = rule;
    }
    if (Object.keys(rules).length) p.traitRules = rules;
  }
  if (isNum(raw.opticalSize) && raw.opticalSize >= 4 && raw.opticalSize <= 144 && raw.opticalSize !== 12) p.opticalSize = raw.opticalSize;
  return p;
}

/**
 * A master's own values and deltas, read from a file: the same sections as a project,
 * where null means "removed in this master". Anything that is not a known value, part,
 * letter, class or pair is dropped.
 */
function readOwn(raw: unknown): Record<string, unknown> | undefined {
  if (!isObj(raw)) return undefined;
  const out: Record<string, unknown> = {};
  const num = (v: unknown) => isNum(v) || v === null;
  for (const section of [...FONT_SECTIONS]) {
    const src = raw[section];
    if (!isObj(src)) continue;
    const bag: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) if (num(v) && hasParam(`${section}.${k}`) && `${section}.${k}` !== 'metrics.upm') bag[k] = v;
    if (Object.keys(bag).length) out[section] = bag;
  }
  if (isObj(raw.parts)) {
    const parts: Record<string, unknown> = {};
    for (const part of PART_TYPES) {
      const src = raw.parts[part];
      if (src === null) parts[part] = null;
      if (!isObj(src)) continue;
      const data: Record<string, unknown> = {};
      if (isObj(src.adjust)) {
        const a: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(src.adjust)) if (num(v) && hasParam(`${part}.${k}`)) a[k] = v;
        if (Object.keys(a).length) data.adjust = a;
      }
      if (isObj(src.nodes)) {
        const n: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(src.nodes)) {
          if (v === null) n[k] = null;
          else if (readDelta(v)) n[k] = readDelta(v);
        }
        if (Object.keys(n).length) data.nodes = n;
      }
      if (Object.keys(data).length) parts[part] = data;
    }
    if (Object.keys(parts).length) out.parts = parts;
  }
  if (isObj(raw.letters)) {
    // A letter's own values in a master: offsets, hand edits and side offsets, read as a letter is.
    const letters: Record<string, unknown> = {};
    for (const [name, src] of Object.entries(raw.letters)) {
      if (src === null) {
        letters[name] = null;
        continue;
      }
      if (!isObj(src)) continue;
      const l: Record<string, unknown> = {};
      for (const key of ['offsets', 'nodes', 'spacing', 'moves'] as const) {
        const bag = src[key];
        if (bag === null) l[key] = null;
        if (!isObj(bag)) continue;
        const b: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(bag)) {
          if (key === 'offsets' && num(v) && hasParam(k)) b[k] = v;
          if (key === 'spacing' && num(v) && (k === 'left' || k === 'right')) b[k] = v;
          if (key === 'nodes' && (v === null || readDelta(v))) b[k] = v === null ? null : readDelta(v);
          // A master's own move holds only what differs from the Regular's: dx, dy or both.
          if (key === 'moves' && v === null) b[k] = null;
          if (key === 'moves' && isObj(v)) {
            const m: Record<string, number> = {};
            if (isNum(v.dx)) m.dx = v.dx;
            if (isNum(v.dy)) m.dy = v.dy;
            if (Object.keys(m).length) b[k] = m;
          }
        }
        if (Object.keys(b).length) l[key] = b;
      }
      if (Object.keys(l).length) letters[name] = l;
    }
    if (Object.keys(letters).length) out.letters = letters;
  }
  for (const key of ['sideClasses', 'kerning'] as const) {
    const src = raw[key];
    if (src === null) out[key] = null;
    if (!isObj(src)) continue;
    const bag: Record<string, unknown> = {};
    const kn = key === 'kerning' ? kernNames() : null;
    for (const [k, v] of Object.entries(src)) {
      if (!num(v)) continue;
      if (key === 'sideClasses' ? SHARED_CLASS_IDS.has(k) : validKernKey(k, kn!.glyphs, kn!.groups)) bag[k] = v;
    }
    if (Object.keys(bag).length) out[key] = bag;
  }
  return Object.keys(out).length ? out : undefined;
}

let known: { glyphs: Set<string>; groups: { first: Set<string>; second: Set<string> } } | null = null;
/** The glyphs and kerning groups a stored pair may name. */
function kernNames() {
  if (known) return known;
  const glyphs = new Set(GLYPHS.filter((g) => groupOf(g) !== 'mark'));
  const first = new Set<string>(), second = new Set<string>();
  for (const g of glyphs) {
    first.add(kernGroupOf(null, g, 'right'));
    second.add(kernGroupOf(null, g, 'left'));
  }
  return (known = { glyphs, groups: { first, second } });
}

/** Top-level order of the project file. */
const ORDER = ['version', 'brief', 'font', 'opticalSize', 'metrics', 'weight', 'proportion', 'traits', 'traitRules', 'parts', 'letters', 'spacing', 'sideClasses', 'kerning', 'masters'];

/** Keys sorted at every level below the top, so the same project always writes the same bytes. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = canonical((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

/**
 * Stable text form: the same project writes the same bytes, whatever order its
 * values were set in. (From phase 4, when hand edits made the order of keys depend
 * on the order of edits.)
 */
export function serializeProject(p: Project): string {
  const out: Record<string, unknown> = {};
  const rec = p as unknown as Record<string, unknown>;
  for (const k of [...ORDER, ...Object.keys(p).filter((k) => !ORDER.includes(k))]) {
    if (rec[k] !== undefined) out[k] = k === 'version' || k === 'brief' ? rec[k] : canonical(rec[k]);
  }
  return JSON.stringify(out, null, 2) + '\n';
}

export function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

/** The stored difference for a parameter, or undefined when it inherits. */
export function storedValue(p: Project, id: string): number | undefined {
  const def = paramDef(id);
  const [section, key] = splitId(id);
  if (def.group === 'Part') return p.parts[def.part!]?.adjust[key];
  return (p as unknown as Record<string, Record<string, number>>)[section][key];
}

/**
 * Store a difference for a parameter and return the changed project. For Font and
 * Traits the stored number is the value itself, for parts it is the adjustment.
 * Passing undefined removes it, so the parameter inherits again.
 */
export function storeValue(p: Project, id: string, stored: number | undefined): Project {
  const def = paramDef(id);
  const [section, key] = splitId(id);
  const next = cloneProject(p);
  if (def.group === 'Part') {
    const part = (next.parts[def.part!] ??= { adjust: {}, nodes: {} });
    if (stored === undefined) delete part.adjust[key];
    else part.adjust[key] = stored;
    if (!Object.keys(part.adjust).length && !Object.keys(part.nodes).length) delete next.parts[def.part!];
  } else {
    const bag = (next as unknown as Record<string, Record<string, number>>)[section];
    if (stored === undefined) delete bag[key];
    else bag[key] = stored;
  }
  return next;
}

/** Store or remove one letter's offset on a parameter. */
export function storeLetterOffset(p: Project, letter: string, id: string, offset: number | undefined): Project {
  paramDef(id);
  const next = cloneProject(p);
  const data = (next.letters[letter] ??= {});
  const offsets = (data.offsets ??= {});
  if (offset === undefined || offset === 0) delete offsets[id];
  else offsets[id] = offset;
  if (!Object.keys(offsets).length) delete data.offsets;
  if (!Object.keys(data).length) delete next.letters[letter];
  return next;
}

/** Number of parameters stored anywhere in the project. Zero means everything inherits. */
export function countChanges(p: Project): number {
  let n = 0;
  for (const def of SCHEMA) if (storedValue(p, def.id) !== undefined) n++;
  for (const part of Object.values(p.parts)) n += Object.keys(part?.nodes ?? {}).length;
  for (const l of Object.values(p.letters)) n += Object.keys(l.offsets ?? {}).length + Object.keys(l.spacing ?? {}).length + Object.keys(l.nodes ?? {}).length + Object.keys(l.moves ?? {}).length + (l.recipe ? 1 : 0);
  n += Object.keys(p.sideClasses ?? {}).length;
  n += Object.keys(p.kerning ?? {}).length;
  // Phase 9: each master's stem, place and own values, the trait rules, the optical size.
  const leaves = (v: unknown): number => (v && typeof v === 'object' ? Object.values(v).reduce((a: number, x) => a + leaves(x), 0) : 1);
  for (const m of Object.values(p.masters ?? {})) n += (m?.stem !== undefined ? 1 : 0) + (m?.location !== undefined ? 1 : 0) + (m?.own ? leaves(m.own) : 0);
  n += Object.keys(p.traitRules ?? {}).length + (p.opticalSize !== undefined ? 1 : 0);
  return n;
}

/**
 * Store or remove a spacing offset on one side. `class` reaches every letter whose
 * side is in the same class (a unique side's class is the letter itself, so it is
 * stored on the letter). `letter` reaches this letter only. Zero removes it.
 */
export function storeSideOffset(p: Project, scope: 'class' | 'letter', letter: string, side: Side, offset: number | undefined): Project {
  const next = cloneProject(p);
  const cls = sideClassOf(letter, side);
  const v = offset === undefined || !Number.isFinite(offset) || offset === 0 ? undefined : offset;
  if (scope === 'class' && cls.members.length > 1) {
    const classes = (next.sideClasses ??= {});
    if (v === undefined) delete classes[cls.id];
    else classes[cls.id] = v;
    if (!Object.keys(classes).length) delete next.sideClasses;
    return next;
  }
  const data = (next.letters[letter] ??= {});
  const spacing = (data.spacing ??= {});
  if (v === undefined) delete spacing[side];
  else spacing[side] = v;
  if (!Object.keys(spacing).length) delete data.spacing;
  if (!Object.keys(data).length) delete next.letters[letter];
  return next;
}

const tidyDelta = (d: NodeDelta): NodeDelta => {
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  const out: NodeDelta = { dx: r(d.dx), dy: r(d.dy) };
  if (d.w !== undefined && d.h !== undefined) {
    out.w = Math.round(d.w * 100) / 100;
    out.h = Math.round(d.h * 100) / 100;
  }
  return out;
};

/** Store or remove a hand edit. A zero delta removes it. */
export function storeNodeDelta(p: Project, target: NodeTarget, delta: NodeDelta | undefined): Project {
  const next = cloneProject(p);
  putNodeDelta(next, target, delta);
  return next;
}

/** Store or remove a hand edit in a project that may be changed. */
function putNodeDelta(next: Project, target: NodeTarget, delta: NodeDelta | undefined): void {
  const keep = delta && (Math.abs(delta.dx) > 1e-9 || Math.abs(delta.dy) > 1e-9) ? tidyDelta(delta) : undefined;
  if (target.scope === 'part') {
    const part = (next.parts[target.part] ??= { adjust: {}, nodes: {} });
    if (keep) part.nodes[target.node] = keep;
    else delete part.nodes[target.node];
    if (!Object.keys(part.adjust).length && !Object.keys(part.nodes).length) delete next.parts[target.part];
    return;
  }
  const data = (next.letters[target.letter] ??= {});
  const nodes = (data.nodes ??= {});
  const key = `${target.key}.${target.node}`;
  if (keep) nodes[key] = keep;
  else delete nodes[key];
  if (!Object.keys(nodes).length) delete data.nodes;
  if (!Object.keys(data).length) delete next.letters[target.letter];
}

const tidyMove = (m: PartMove): PartMove => ({ dx: Math.round(m.dx * 100) / 100, dy: Math.round(m.dy * 100) / 100 });

function putPartMove(next: Project, letter: string, key: string, move: PartMove | undefined): void {
  const keep = move && (Math.abs(move.dx) >= 0.005 || Math.abs(move.dy) >= 0.005) ? tidyMove(move) : undefined;
  const data = (next.letters[letter] ??= {});
  const moves = (data.moves ??= {});
  if (keep) moves[key] = keep;
  else delete moves[key];
  if (!Object.keys(moves).length) delete data.moves;
  if (!Object.keys(data).length) delete next.letters[letter];
}

/**
 * Move a whole part within one letter (phase 10), or put it back. The move is in font
 * units and belongs to the letter: where a part sits is the letter's, as its recipe is.
 */
export function storePartMove(p: Project, letter: string, key: string, move: PartMove | undefined): Project {
  const next = cloneProject(p);
  putPartMove(next, letter, key, move);
  return next;
}

/** Everything one gesture changed, stored together: several nodes, several parts (phase 10). */
export function storeEdits(p: Project, edits: ShapeEdit[]): Project {
  if (!edits.length) return p;
  const next = cloneProject(p);
  for (const e of edits) {
    if (e.kind === 'node') putNodeDelta(next, e.target, e.delta);
    else putPartMove(next, e.letter, e.key, e.move);
  }
  return next;
}

/** Every hand edit on a part, removed. Its parameters stay. */
export function resetPartShape(p: Project, part: PartType): Project {
  const next = cloneProject(p);
  const data = next.parts[part];
  if (!data) return next;
  data.nodes = {};
  if (!Object.keys(data.adjust).length) delete next.parts[part];
  return next;
}

/** Everything one letter carries (offsets, hand edits, spacing offsets), removed. */
export function resetLetter(p: Project, letter: string): Project {
  const next = cloneProject(p);
  // The chosen construction is a choice, not an edit: it stays (phase 5).
  const recipe = next.letters[letter]?.recipe;
  delete next.letters[letter];
  if (recipe) next.letters[letter] = { recipe };
  return next;
}

/** Set a font name. Empty or the default stores nothing (naming.ts). */
export function storeFontInfo(p: Project, key: FontInfoKey, value: string): Project {
  const next = cloneProject(p);
  const v = value.trim().slice(0, MAX_NAME);
  const font = { ...(next.font ?? {}) };
  if (!v || v === FONT_INFO_DEFAULTS[key]) delete font[key];
  else font[key] = v;
  if (Object.keys(font).length) next.font = font;
  else delete next.font;
  return next;
}

/** Set the brief: what the font is for, and the size it is read at. */
export function storeBrief(p: Project, brief: Partial<Project['brief']>): Project {
  const next = cloneProject(p);
  if (typeof brief.use === 'string') next.brief.use = brief.use.trim().slice(0, MAX_NAME);
  if (typeof brief.size === 'number' && Number.isFinite(brief.size) && brief.size > 0) next.brief.size = brief.size;
  return next;
}

/** Choose a letter's construction (PLAN.md, "Alternates"). The default choice is stored as nothing. */
export function storeRecipe(p: Project, letter: string, choice: string | undefined): Project {
  const alt = ALTERNATES[letter];
  if (choice !== undefined && !alt?.names.includes(choice)) throw new Error(`${letter} has no alternate called ${choice}`);
  const next = cloneProject(p);
  const data = (next.letters[letter] ??= {});
  if (choice === undefined || choice === alt.names[0]) delete data.recipe;
  else data.recipe = choice;
  if (!Object.keys(data).length) delete next.letters[letter];
  return next;
}
