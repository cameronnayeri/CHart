// Reading project files written by any version of the app (PLAN.md, "Engineering
// rules": the project file carries a version number, and every format change ships
// with a migration).
//
// A migration is a function from the raw JSON of one version to the raw JSON of the
// next. They run in order, then the result is sanitized like any file read from disk.
// A file from a newer version than this app knows is read as far as it can be, and
// flagged, so the app can open it without saving over it.

import { PROJECT_VERSION, type Project, defaultProject, sanitizeProject } from './project.ts';

export { PROJECT_VERSION };

type Raw = Record<string, unknown>;

const isObj = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Scale a stored hook value where it can be stored: on the part, and as letter offsets. */
function scaleHook(raw: Raw, key: string, k: number): boolean {
  let changed = false;
  const parts = raw.parts;
  if (isObj(parts) && isObj(parts.hook) && isObj(parts.hook.adjust) && typeof parts.hook.adjust[key] === 'number') {
    parts.hook.adjust[key] = (parts.hook.adjust[key] as number) * k;
    changed = true;
  }
  if (isObj(raw.letters)) {
    for (const letter of Object.values(raw.letters)) {
      if (isObj(letter) && isObj(letter.offsets) && typeof letter.offsets[`hook.${key}`] === 'number') {
        letter.offsets[`hook.${key}`] = (letter.offsets[`hook.${key}`] as number) * k;
        changed = true;
      }
    }
  }
  return changed;
}

/** MIGRATIONS[n] turns a version n file into a version n + 1 file, and says what it changed. */
const MIGRATIONS: Record<number, (raw: Raw) => string[]> = {
  /**
   * 1 to 2 (phase 6). Phase 5 rebuilt the hook: its depth is now the size of the outer
   * corner (x-height × 0.24, was × 0.5) and its reach runs from the stem's far side
   * (counter width × 0.5, was × 0.6). Stored values are additions to those defaults, so
   * they scale by the same factors and keep their size relative to the default. Font
   * names are new and optional, so nothing else changes.
   */
  1: (raw) => {
    const notes: string[] = [];
    if (scaleHook(raw, 'depth', 0.24 / 0.5)) notes.push('hook depth scaled to the phase 5 hook');
    if (scaleHook(raw, 'reach', 0.5 / 0.6)) notes.push('hook reach scaled to the phase 5 hook');
    return notes;
  },
  /**
   * 2 to 3 (phase 8). Kerning is new and optional, so nothing in a version 2 file changes.
   * (The terminal angle's default became aperture × 90 in the review after phase 7. A
   * file without a stored terminal angle takes the new default, as it has since then.)
   */
  2: () => [],
  /** 3 to 4 (phase 9). Masters, trait rules and the optical size are new and optional: nothing changes. */
  3: () => [],
};

export interface ReadResult {
  project: Project;
  /** Version the file was written in. */
  from: number;
  /** Written by a newer version of the app: open it, but do not save over it. */
  newer: boolean;
  /** What the migrations changed, or why the file could not be read. Empty for a current file. */
  notes: string[];
}

/** Bring raw JSON of any version up to the current one. */
export function migrateRaw(input: unknown): { raw: Raw; from: number; newer: boolean; notes: string[] } {
  const raw: Raw = isObj(input) ? JSON.parse(JSON.stringify(input)) : {};
  const from = typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 1 ? raw.version : 1;
  const notes: string[] = [];
  for (let v = from; v < PROJECT_VERSION; v++) notes.push(...MIGRATIONS[v](raw));
  return { raw, from, newer: from > PROJECT_VERSION, notes };
}

/** Read a project file's text, whatever version wrote it. Never throws. */
export function readProject(text: string): ReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { project: defaultProject(), from: PROJECT_VERSION, newer: false, notes: ['The project file could not be read as JSON. A blank project opened instead.'] };
  }
  const { raw, from, newer, notes } = migrateRaw(parsed);
  return { project: sanitizeProject(raw), from, newer, notes };
}

/** A project as it was saved, in whatever version: for the history and snapshots. */
export const migrateProject = (raw: unknown): Project => sanitizeProject(migrateRaw(raw).raw);
