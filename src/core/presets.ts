// Presets (PLAN.md, "Presets and macros"): saved sets of metrics and trait values that a
// new font starts from. Each preset also writes the plan's starting offsets ("Default
// offsets shipped with every new font") as ordinary letter offsets, so every one of them
// shows in the Letter group and can be changed or removed like any other.
//
// The blank project (`defaultProject`) holds none of this: every letter takes its parts
// exactly, which is what the tests measure against.

import { type Project, defaultProject, storeLetterOffset } from './project.ts';
import { createResolver, setValue } from './resolve.ts';

export interface Preset {
  id: string;
  label: string;
  /** One line for the menu. */
  description: string;
  values: Record<string, number>;
}

export const PRESETS: Preset[] = [
  {
    id: 'grotesque',
    label: 'Grotesque',
    description: 'Closed aperture, level terminals, low contrast, deep joins, squarish rounds.',
    values: {
      'metrics.xHeight': 520,
      'metrics.ascender': 730,
      'metrics.descender': -210,
      'weight.contrast': 0.9,
      'proportion.counterWidth': 270,
      'proportion.roundRatio': 1.12,
      'traits.tension': 0.3,
      'traits.agreement': 0.1,
      'traits.joinDepth': 0.26,
      'traits.joinThinning': 0.35,
      'traits.aperture': 0.26,
      'traits.terminalAngle': 0,
      'traits.terminalReach': 0.25,
      'arch.shoulder': 0.38,
    },
  },
  {
    id: 'humanist',
    label: 'Humanist',
    description: 'Open aperture, terminals cut square across the stroke, more contrast, shallow joins.',
    values: {
      'metrics.xHeight': 480,
      'metrics.ascender': 750,
      'metrics.descender': -230,
      'weight.contrast': 0.74,
      'proportion.counterWidth': 255,
      'proportion.roundRatio': 1.15,
      'traits.tension': 0.08,
      'traits.stressAngle': 6,
      'traits.joinDepth': 0.16,
      'traits.joinThinning': 0.5,
      'traits.aperture': 0.52,
      // Tilted toward square across the stroke. Fully square on the c and e would be
      // aperture × 90, but the hooks of f j t g cannot take a cut steeper than about 22
      // degrees, and the angle is shared (DECISIONS.md, phase 5).
      'traits.terminalAngle': 20,
      'traits.terminalReach': 0.4,
      'arch.apexShift': 0.16,
      'arch.shoulder': 0.46,
      // The open e needs its bar higher to stay clear of the cut.
      'crossbar.height': 0.6,
    },
  },
  {
    id: 'geometric',
    label: 'Geometric',
    description: 'Round o, monoline strokes, circular curves, centred arches and bowls.',
    values: {
      'metrics.xHeight': 470,
      'metrics.ascender': 760,
      'metrics.descender': -220,
      'weight.contrast': 0.97,
      'weight.curveWeight': 1.04,
      'proportion.counterWidth': 260,
      // The o's outer shape close to a circle: counter × ratio + two sides = height with overshoots.
      'proportion.roundRatio': 1.2,
      'traits.tension': 0,
      'traits.joinDepth': 0.3,
      'traits.joinThinning': 0.3,
      'traits.aperture': 0.34,
      'traits.terminalAngle': 0,
      'arch.apexShift': 0,
      'arch.shoulder': 0.5,
      'bowl.apexShift': 0,
      'spine.balance': 1,
    },
  },
];

/**
 * The plan's starting offsets, sized from the preset's own values so they scale with it:
 * m arches narrower than the n, the r narrower still, the u slightly narrower, the c
 * narrower than the o, and the t's stem shorter than the ascender; and the g's tail longer
 * than the j's hook. The other conventions
 * on the plan's list are default formulas already (bowls narrower than the o, overshoot,
 * thinner horizontals, e bar above the middle, dot wider than the stem).
 */
export function withStartingOffsets(p: Project): Project {
  const r = createResolver(p);
  const counter = r.get('proportion.counterWidth');
  const o = r.get('round.width');
  const ascender = r.get('metrics.ascender') - r.get('metrics.xHeight');
  const offsets: [string, string, number][] = [
    ['m', 'arch.width', -0.13 * counter],
    ['r', 'arch.width', -0.25 * counter],
    ['u', 'arch.width', -0.03 * counter],
    ['c', 'round.width', -0.06 * o],
    ['t', 'metrics.ascender', -0.3 * ascender],
    // Not on the plan's list: the g's tail runs on under its bowl, further than a j's hook.
    ['g', 'hook.reach', 0.4 * counter],
  ];
  let next = p;
  for (const [letter, id, v] of offsets) next = storeLetterOffset(next, letter, id, Math.round(v));
  return next;
}

/** A new project from a preset: its values, then the starting offsets. */
export function presetProject(id: string): Project {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`no preset called ${id}`);
  let p = defaultProject();
  for (const [param, v] of Object.entries(preset.values)) p = setValue(p, param, v);
  return withStartingOffsets(p);
}
