// Recipes: which parts make each letter, and how they are placed (PLAN.md, "Recipes,
// in build order"). Data, read by assemble.ts.
//
// A step makes one part instance:
//   stem       a vertical stroke between two lines, or ending where a hook leaves it
//   arch       leaves a stem (or the landing stem of an earlier arch) and lands on its own
//   round      the o; `clip` cuts it open for c and e
//   crossbar   across a round (e), on a stem at the x-height (f, t)
//   bowl       a half round joined to a stem (b and, mirrored, d q a g)
//   hook       a stroke turning off a stem at its top or bottom, ending in a cut terminal;
//              `reach: 'bowl'` spans the bowl below it (the double-storey a), `'tail'` is
//              the g's: under the whole bowl, deeper, and turned further up at its end;
//              `'foot'` is the t's, a little shorter than the bar above it
//   dot        over a stem (i, j)
//   spine      the s
//   diagonals  the straight strokes of v w x y z k
// A letter can instead be another letter's recipe turned over (u is the n) or mirrored
// (d is the b). A recipe can also mirror its own steps: the a, g and j are built with
// their stem on the left, like the b, and then mirrored.
//
// Some letters have alternates (PLAN.md, "Alternates"). The project chooses one per
// letter in `letters.<letter>.recipe`.

import type { PartType } from './schema.ts';
import { CAP_OVERLAY_GROUPS } from './caps.ts';

export type Line = 'baseline' | 'xHeight' | 'ascender' | 'descender';

export type Step =
  | { key: string; part: 'stem'; top: Line | { hook: string }; bottom: Line | { hook: string } }
  | { key: string; part: 'arch'; on: string; clip?: 'r' }
  | { key: string; part: 'round'; clip?: 'c' | 'e' }
  | { key: string; part: 'crossbar'; across: string }
  | { key: string; part: 'crossbar'; on: string }
  | { key: string; part: 'bowl'; on: string; small?: boolean }
  | { key: string; part: 'hook'; at: 'top' | 'bottom'; line: Line; reach?: 'bowl' | 'tail' | 'foot' }
  | { key: string; part: 'dot'; over: string }
  | { key: string; part: 'spine' }
  | { key: string; part: 'diagonals'; shape: 'v' | 'w' | 'x' | 'y' | 'z' | 'k' };

export interface Recipe {
  steps?: Step[];
  /** Another letter's steps. */
  from?: string;
  /** Applied to the whole letter once its steps are built. */
  transform?: 'rotate180' | 'mirror';
}

const stem = (top: Line = 'xHeight', bottom: Line = 'baseline', key = 'stem'): Step => ({ key, part: 'stem', top, bottom });

/** The default recipe of each letter. */
export const RECIPES: Record<string, Recipe> = {
  // 1. Control letters
  n: { steps: [stem(), { key: 'arch', part: 'arch', on: 'stem' }] },
  o: { steps: [{ key: 'round', part: 'round' }] },
  e: { steps: [{ key: 'round', part: 'round', clip: 'e' }, { key: 'bar', part: 'crossbar', across: 'round' }] },
  // 2. Arch family
  h: { steps: [stem('ascender'), { key: 'arch', part: 'arch', on: 'stem' }] },
  m: { steps: [stem(), { key: 'arch', part: 'arch', on: 'stem' }, { key: 'arch2', part: 'arch', on: 'arch' }] },
  r: { steps: [stem(), { key: 'arch', part: 'arch', on: 'stem', clip: 'r' }] },
  u: { from: 'n', transform: 'rotate180' },
  // 3. Round family
  c: { steps: [{ key: 'round', part: 'round', clip: 'c' }] },
  // 4. Bowl family
  b: { steps: [stem('ascender'), { key: 'bowl', part: 'bowl', on: 'stem' }] },
  d: { from: 'b', transform: 'mirror' },
  p: { steps: [stem('xHeight', 'descender'), { key: 'bowl', part: 'bowl', on: 'stem' }] },
  q: { from: 'p', transform: 'mirror' },
  // 5. Stems and hooks
  i: { steps: [stem(), { key: 'dot', part: 'dot', over: 'stem' }] },
  // Phase 8: the dotless i, the base the accented i's are built on.
  ı: { steps: [stem()] },
  l: { steps: [stem('ascender')] },
  j: {
    steps: [{ key: 'hook', part: 'hook', at: 'bottom', line: 'descender' }, { key: 'stem', part: 'stem', top: 'xHeight', bottom: { hook: 'hook' } }, { key: 'dot', part: 'dot', over: 'stem' }],
    transform: 'mirror',
  },
  f: { steps: [{ key: 'hook', part: 'hook', at: 'top', line: 'ascender' }, { key: 'stem', part: 'stem', top: { hook: 'hook' }, bottom: 'baseline' }, { key: 'bar', part: 'crossbar', on: 'stem' }] },
  t: { steps: [{ key: 'hook', part: 'hook', at: 'bottom', line: 'baseline', reach: 'foot' }, { key: 'stem', part: 'stem', top: 'ascender', bottom: { hook: 'hook' } }, { key: 'bar', part: 'crossbar', on: 'stem' }] },
  // 6. Complex
  a: { steps: [stem(), { key: 'bowl', part: 'bowl', on: 'stem' }], transform: 'mirror' },
  g: {
    steps: [{ key: 'hook', part: 'hook', at: 'bottom', line: 'descender', reach: 'tail' }, { key: 'stem', part: 'stem', top: 'xHeight', bottom: { hook: 'hook' } }, { key: 'bowl', part: 'bowl', on: 'stem' }],
    transform: 'mirror',
  },
  s: { steps: [{ key: 'spine', part: 'spine' }] },
  // 7. Diagonals
  v: { steps: [{ key: 'diagonals', part: 'diagonals', shape: 'v' }] },
  w: { steps: [{ key: 'diagonals', part: 'diagonals', shape: 'w' }] },
  x: { steps: [{ key: 'diagonals', part: 'diagonals', shape: 'x' }] },
  y: { steps: [{ key: 'diagonals', part: 'diagonals', shape: 'y' }] },
  z: { steps: [{ key: 'diagonals', part: 'diagonals', shape: 'z' }] },
  k: { steps: [stem('ascender'), { key: 'diagonals', part: 'diagonals', shape: 'k' }] },
};

/** Other recipes a letter can use instead, by name. The first name is the default. */
export const ALTERNATES: Record<string, { names: string[]; labels: string[]; recipes: Record<string, Recipe> }> = {
  a: {
    names: ['single', 'double'], labels: ['single-storey', 'double-storey'],
    recipes: {
      single: RECIPES.a,
      double: { steps: [{ key: 'hook', part: 'hook', at: 'top', line: 'xHeight', reach: 'bowl' }, { key: 'stem', part: 'stem', top: { hook: 'hook' }, bottom: 'baseline' }, { key: 'bowl', part: 'bowl', on: 'stem', small: true }], transform: 'mirror' },
    },
  },
  l: {
    names: ['plain', 'tailed'], labels: ['plain', 'tailed'],
    recipes: {
      plain: RECIPES.l,
      tailed: { steps: [{ key: 'hook', part: 'hook', at: 'bottom', line: 'baseline', reach: 'foot' }, { key: 'stem', part: 'stem', top: 'ascender', bottom: { hook: 'hook' } }] },
    },
  },
  t: {
    names: ['hook', 'straight'], labels: ['hooked', 'straight'],
    recipes: {
      hook: RECIPES.t,
      straight: { steps: [stem('ascender'), { key: 'bar', part: 'crossbar', on: 'stem' }] },
    },
  },
};

/** The recipe a letter uses: its chosen alternate, or the default. */
export function recipeOf(letter: string, choice?: string): Recipe {
  const alt = ALTERNATES[letter];
  if (alt && choice && alt.recipes[choice]) return alt.recipes[choice];
  return RECIPES[letter];
}

/** Letters this phase builds, in the plan's build order. */
export const LETTERS = [
  'n', 'o', 'e', 'h', 'm', 'r', 'u', 'c', 'b', 'd', 'p', 'q', 'i', 'l', 'j', 'f', 't', 'a', 'g', 's', 'v', 'w', 'x', 'y', 'z', 'k',
] as const;

/** The steps a recipe is built from, following `from`. */
export function stepsOf(recipe: Recipe): Step[] {
  return recipe.steps ?? stepsOf(RECIPES[recipe.from!]);
}

/** Part types a step makes (diagonals make diagonals, and the z's bars). */
const partsOfStep = (s: Step): PartType[] =>
  s.part === 'diagonals' ? (s.shape === 'z' ? ['diagonal', 'crossbar'] : ['diagonal']) : [s.part];

/** Part types a letter reads, for the Part groups of the panel. */
export function partTypesOf(letter: string, choice?: string): PartType[] {
  return [...new Set(stepsOf(recipeOf(letter, choice)).flatMap(partsOfStep))];
}

/** Letters stacked on the selected one by the overlay view (key O). */
export const OVERLAY_GROUPS: string[][] = [
  ['n', 'h', 'u'], ['o', 'c', 'e'], ['b', 'd', 'p', 'q'], ['i', 'l', 'j'], ['m', 'n'], ['r', 'n'], ['f', 't'], ['a', 'd', 'q'], ['g', 'q'],
  ['v', 'w', 'y'], ['x', 'z', 'k'], ['s', 'o'],
];

/** The overlay for a letter: its group, itself first, keeping only letters that exist. */
export function overlayFor(letter: string, exists: (l: string) => boolean): string[] {
  // Phase 7: the capitals and figures have their own groups (caps.ts).
  const groups = [...OVERLAY_GROUPS, ...CAP_OVERLAY_GROUPS];
  const group = groups.find((g) => g[0] === letter) ?? groups.find((g) => g.includes(letter)) ?? [letter];
  return [letter, ...group.filter((l) => l !== letter)].filter(exists);
}
