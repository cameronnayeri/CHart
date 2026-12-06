// Inherit-plus-offset resolution across the four levels.
//
//   value = default (a number, or a formula of the levels above)
//         + stored difference   (Font and Traits store the value itself, parts store an adjustment)
//         + letter offset       (one letter only)
//
// A formula reads other parameters through the same resolver, so a letter offset on a
// trait reaches every part default that reads the trait, for that letter only.

import { type ParamDef, SCHEMA, decimals, paramDef } from './schema.ts';
import { type Project, storeValue, storedValue, storeLetterOffset } from './project.ts';

export interface Explained {
  def: ParamDef;
  /** What the parameter would be with nothing stored for it at this level. */
  inherited: number;
  /** Font, Traits or Part value: inherited plus whatever the project stores. */
  shared: number;
  /** This letter's offset. Zero when resolving without a letter. */
  offset: number;
  /** shared + offset */
  value: number;
  /** True when the project stores something for this parameter. */
  changed: boolean;
  /** True when this letter carries an offset. */
  offsetChanged: boolean;
}

export interface Resolver {
  get(id: string): number;
  explain(id: string): Explained;
}

/** Resolve values for the whole font, or for one letter when `letter` is given. */
export function createResolver(project: Project, letter?: string): Resolver {
  const offsets = letter ? project.letters[letter]?.offsets : undefined;
  const cache = new Map<string, Explained>();
  const inProgress = new Set<string>();

  const explain = (id: string): Explained => {
    const hit = cache.get(id);
    if (hit) return hit;
    if (inProgress.has(id)) throw new Error(`Parameter formula loops back on itself: ${id}`);
    inProgress.add(id);
    const def = paramDef(id);
    const inherited = typeof def.default === 'function' ? def.default(get) : def.default;
    const stored = storedValue(project, id);
    const shared = stored === undefined ? inherited : def.group === 'Part' ? inherited + stored : stored;
    const offset = offsets?.[id] ?? 0;
    inProgress.delete(id);
    const out: Explained = {
      def,
      inherited,
      shared,
      offset,
      value: shared + offset,
      changed: stored !== undefined,
      offsetChanged: offset !== 0,
    };
    cache.set(id, out);
    return out;
  };
  const get = (id: string) => explain(id).value;
  return { get, explain };
}

/** Round to the precision the parameter is shown with, so stored numbers stay tidy. */
export function tidy(def: ParamDef, n: number): number {
  const f = 10 ** Math.max(decimals(def), 4);
  return Math.round(n * f) / f;
}

/**
 * Set the shared value of a parameter (what every letter sees). Stores only the
 * difference from the inherited value, and stores nothing when there is none.
 */
export function setValue(project: Project, id: string, value: number): Project {
  if (!Number.isFinite(value)) return project;
  const def = paramDef(id);
  const { inherited } = createResolver(project).explain(id);
  const v = tidy(def, value);
  if (Math.abs(v - inherited) < 1e-9) return storeValue(project, id, undefined);
  return storeValue(project, id, def.group === 'Part' ? tidy(def, v - inherited) : v);
}

/** Back to the inherited value. */
export function resetValue(project: Project, id: string): Project {
  return storeValue(project, id, undefined);
}

/** Set what one letter sees. The difference from the shared value is stored on the letter. */
export function setLetterValue(project: Project, letter: string, id: string, value: number): Project {
  if (!Number.isFinite(value)) return project;
  const def = paramDef(id);
  const { shared } = createResolver(project).explain(id);
  return storeLetterOffset(project, letter, id, tidy(def, value - shared));
}

/** Every parameter's resolved value, for the whole font. */
export function resolveAll(project: Project): Record<string, number> {
  const r = createResolver(project);
  const out: Record<string, number> = {};
  for (const def of SCHEMA) out[def.id] = r.get(def.id);
  return out;
}
