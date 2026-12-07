// Undo and redo (PLAN.md, "Interaction rules"): every change, with no limit, saved
// with the project.
//
// The history is a list of whole projects. Every change already makes a new project
// object and never alters the old one, so keeping the old ones is cheap in code and
// exact: undoing returns the very project that was there, byte for byte.
//
// A gesture (a drag in the editor, a scrub of a value) is one step: its first change
// is pushed, the rest replace it.

import { type Project, sanitizeProject, serializeProject } from './project.ts';

export interface History {
  past: Project[];
  present: Project;
  future: Project[];
}

export const createHistory = (present: Project): History => ({ past: [], present, future: [] });

/** Add a change. With `coalesce` it replaces the current step instead (later moves of one gesture). */
export function push(h: History, next: Project, coalesce = false): History {
  if (next === h.present || serializeProject(next) === serializeProject(h.present)) return h;
  if (coalesce && h.past.length) return { past: h.past, present: next, future: [] };
  return { past: [...h.past, h.present], present: next, future: [] };
}

export function undo(h: History): History {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

export const canUndo = (h: History) => h.past.length > 0;
export const canRedo = (h: History) => h.future.length > 0;

/** For history.json in the project folder. */
export function serializeHistory(h: History): string {
  return JSON.stringify({ version: 1, past: h.past, present: h.present, future: h.future });
}

/** Read history.json back. Null if it is not a history. */
export function parseHistory(text: string): History | null {
  try {
    const raw = JSON.parse(text);
    if (!raw || !Array.isArray(raw.past) || !Array.isArray(raw.future) || typeof raw.present !== 'object' || raw.present === null) return null;
    return { past: raw.past.map(sanitizeProject), present: sanitizeProject(raw.present), future: raw.future.map(sanitizeProject) };
  } catch {
    return null;
  }
}
