// The project file: the only state the app has. Everything drawn or exported is a
// pure function of this object. Each level stores only what differs from the level
// above it, so a new project is almost empty.

import { type PartType, FONT_SECTIONS, PART_TYPES, SCHEMA, hasParam, paramDef, splitId } from './schema.ts';
import { type Side, SIDE_CLASSES, sideClassOf } from './spacing.ts';

const SHARED_CLASS_IDS = new Set(SIDE_CLASSES.map((c) => c.id));

export const PROJECT_VERSION = 1;

export interface NodeDelta {
  dx: number;
  dy: number;
}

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
}

export interface Project {
  version: number;
  brief: { use: string; size: number };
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
          if (isObj(d) && isNum(d.dx) && isNum(d.dy)) data.nodes[name] = { dx: d.dx, dy: d.dy };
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
  return p;
}

/** Stable text form, so saving an unchanged project writes the same bytes. */
export function serializeProject(p: Project): string {
  return JSON.stringify(p, null, 2) + '\n';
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
  for (const l of Object.values(p.letters)) n += Object.keys(l.offsets ?? {}).length + Object.keys(l.spacing ?? {}).length;
  n += Object.keys(p.sideClasses ?? {}).length;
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
