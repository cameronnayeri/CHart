// Recipes: which parts make each letter, and how they are placed (PLAN.md, "Recipes,
// in build order"). Data, read by assemble.ts.
//
// A step makes one part instance:
//   stem      a vertical stroke from the baseline to the x-height or the ascender
//   arch      leaves a stem (or the landing stem of an earlier arch) and lands on its own
//   round     the o; `clip` cuts it open for c and e
//   crossbar  across a round, for e
// A letter can instead be another letter's recipe turned 180 degrees: u is the n.
//
// Every letter resolves its own values, so an offset on the m reaches the m's parts only.

import type { PartType } from './schema.ts';

export type Step =
  | { key: string; part: 'stem'; top: 'xHeight' | 'ascender' }
  | { key: string; part: 'arch'; on: string; clip?: 'r' }
  | { key: string; part: 'round'; clip?: 'c' | 'e' }
  | { key: string; part: 'crossbar'; across: string };

export type Recipe = { steps: Step[] } | { from: string; transform: 'rotate180' };

const stem: Step = { key: 'stem', part: 'stem', top: 'xHeight' };

export const RECIPES: Record<string, Recipe> = {
  // 1. Control letters
  n: { steps: [stem, { key: 'arch', part: 'arch', on: 'stem' }] },
  o: { steps: [{ key: 'round', part: 'round' }] },
  e: { steps: [{ key: 'round', part: 'round', clip: 'e' }, { key: 'bar', part: 'crossbar', across: 'round' }] },
  // 2. Arch family
  h: { steps: [{ key: 'stem', part: 'stem', top: 'ascender' }, { key: 'arch', part: 'arch', on: 'stem' }] },
  m: { steps: [stem, { key: 'arch', part: 'arch', on: 'stem' }, { key: 'arch2', part: 'arch', on: 'arch' }] },
  r: { steps: [stem, { key: 'arch', part: 'arch', on: 'stem', clip: 'r' }] },
  u: { from: 'n', transform: 'rotate180' },
  // 3. Round family
  c: { steps: [{ key: 'round', part: 'round', clip: 'c' }] },
};

/** Letters this phase builds, in the plan's build order. */
export const LETTERS = ['n', 'o', 'e', 'h', 'm', 'r', 'u', 'c'] as const;

/** The steps a letter is built from, following `from`. */
export function stepsOf(letter: string): Step[] {
  const r = RECIPES[letter];
  return 'steps' in r ? r.steps : stepsOf(r.from);
}

/** Part types a letter reads, for the Part groups of the panel. */
export function partTypesOf(letter: string): PartType[] {
  return [...new Set(stepsOf(letter).map((s) => s.part))];
}

/** Letters stacked on the selected one by the overlay view (key O). */
export const OVERLAY_GROUPS: string[][] = [
  ['n', 'h', 'u'], ['o', 'c', 'e'], ['b', 'd', 'p', 'q'], ['i', 'l'], ['m', 'n'], ['r', 'n'],
];

/** The overlay for a letter: its group, itself first, keeping only letters that exist. */
export function overlayFor(letter: string, exists: (l: string) => boolean): string[] {
  const group = OVERLAY_GROUPS.find((g) => g[0] === letter) ?? OVERLAY_GROUPS.find((g) => g.includes(letter)) ?? [letter];
  return [letter, ...group.filter((l) => l !== letter)].filter(exists);
}
