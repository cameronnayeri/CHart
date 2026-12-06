// Parameter definitions. One entry per parameter: the interface, the resolver and the
// tests are all generated from this list, so adding a parameter is adding an entry here
// and reading it in a generator.
//
// Levels, in the order values resolve (see PLAN.md, "Core model"):
//   1. Font    metrics, weight, proportion    stored as the value itself
//   2. Traits  shared character of the curves stored as the value itself
//   3. Part    one part's own parameters      stored as an adjustment to the default
//   4. Letter  offsets on any of the above    stored per letter (see resolve.ts)
//
// Spacing comes last. Its values are font-wide and stored as the value itself, like
// Font and Traits, but they are read after the letters are drawn (see spacing.ts).

export type Unit = 'units' | 'ratio' | 'degrees';
export type Group = 'Font' | 'Traits' | 'Part' | 'Spacing';
export type PartType = 'stem' | 'arch' | 'round' | 'crossbar';

/** Reads another parameter's resolved value. Formulas may only read levels above their own. */
export type Read = (id: string) => number;

export interface ParamDef {
  /** `section.key`, e.g. `metrics.xHeight`, `traits.tension`, `arch.width`. */
  id: string;
  group: Group;
  /** Set for part parameters. */
  part?: PartType;
  label: string;
  unit: Unit;
  /** What it controls, shown as the row's tooltip. */
  help: string;
  /** A number, or a formula of parameters in the levels above. */
  default: number | ((v: Read) => number);
  /** The formula in words, shown next to the inherited value. */
  formula?: string;
  /** Where the control is useful. Typed values may go past it. */
  soft: [number, number];
  /** One arrow-key press. Shift multiplies by 10. */
  step: number;
  /** Shown without the All toggle. */
  defaultView: boolean;
}

export const PART_TYPES: PartType[] = ['stem', 'arch', 'round', 'crossbar'];

/**
 * Default space ratio. Chosen so the n keeps the sidebearings phase 1 gave it (a
 * quarter of its counter width on each side) at the default parameters.
 */
export const SPACE_RATIO = 0.32;

/** Sections whose values are stored directly on the project, in panel order. */
export const FONT_SECTIONS = ['metrics', 'weight', 'proportion', 'traits', 'spacing'] as const;

export const SCHEMA: ParamDef[] = [
  // ---------- 1. Font: metrics ----------
  {
    id: 'metrics.xHeight', group: 'Font', label: 'x-height', unit: 'units',
    help: 'Height of the lowercase, from the baseline.',
    default: 500, soft: [350, 650], step: 1, defaultView: true,
  },
  {
    id: 'metrics.ascender', group: 'Font', label: 'Ascender', unit: 'units',
    help: 'Top of b, d, h, k, l. No letter reaches it yet, so for now it moves the guide and the font metrics.',
    default: 740, soft: [600, 900], step: 1, defaultView: true,
  },
  {
    id: 'metrics.descender', group: 'Font', label: 'Descender', unit: 'units',
    help: 'Bottom of g, j, p, q, y. No letter reaches it yet, so for now it moves the guide and the font metrics.',
    default: -220, soft: [-350, -120], step: 1, defaultView: true,
  },
  {
    id: 'metrics.overshoot', group: 'Font', label: 'Overshoot', unit: 'units',
    help: 'How far rounds pass the baseline and the x-height.',
    default: (v) => v('metrics.xHeight') * 0.02, formula: '2% of x-height',
    soft: [0, 30], step: 1, defaultView: false,
  },

  // ---------- 1. Font: weight ----------
  {
    id: 'weight.stem', group: 'Font', label: 'Stem weight', unit: 'units',
    help: 'Thickness of vertical strokes.',
    default: 84, soft: [20, 240], step: 1, defaultView: true,
  },
  {
    id: 'weight.contrast', group: 'Font', label: 'Contrast', unit: 'ratio',
    help: 'Horizontal stroke thickness relative to the stem. 1.0 is monoline.',
    default: 0.88, soft: [0.3, 1.1], step: 0.01, defaultView: true,
  },
  {
    id: 'weight.curveWeight', group: 'Font', label: 'Curve weight', unit: 'ratio',
    help: 'Thickest part of a round stroke relative to the stem. Rounds need a little more than stems to look equal.',
    default: 1.06, soft: [0.9, 1.25], step: 0.01, defaultView: false,
  },

  // ---------- 1. Font: proportion ----------
  {
    id: 'proportion.counterWidth', group: 'Font', label: 'Counter width', unit: 'units',
    help: 'The white between the two stems of the n. Letter width follows from it.',
    default: 280, soft: [80, 600], step: 1, defaultView: true,
  },
  {
    id: 'proportion.roundRatio', group: 'Font', label: 'Round ratio', unit: 'ratio',
    help: 'Width of the o counter relative to the n counter.',
    default: 1.14, soft: [0.8, 1.5], step: 0.01, defaultView: false,
  },

  // ---------- 2. Traits ----------
  {
    id: 'traits.tension', group: 'Traits', label: 'Tension', unit: 'ratio',
    help: 'How square the curves are. 0 is circular, 1 is close to a rounded rectangle.',
    default: 0.15, soft: [0, 1], step: 0.01, defaultView: true,
  },
  {
    id: 'traits.agreement', group: 'Traits', label: 'Inside/outside', unit: 'ratio',
    help: 'Inside/outside agreement. At 0 the inner edge follows the outer and the stroke stays even through the curve. Above 0 the inner edge is squarer than the outer, below 0 it is rounder.',
    default: 0, soft: [-1, 1], step: 0.01, defaultView: true,
  },
  {
    id: 'traits.stressAngle', group: 'Traits', label: 'Stress angle', unit: 'degrees',
    help: 'Rotation of the thin points on curves. Positive tilts the axis back, the way a broad pen does. It has no effect on a monoline.',
    default: 0, soft: [-30, 30], step: 1, defaultView: false,
  },
  {
    id: 'traits.bias', group: 'Traits', label: 'Top/bottom bias', unit: 'ratio',
    help: 'Shifts weight and width toward the bottom of rounds (positive) or the top (negative).',
    default: 0, soft: [-0.3, 0.3], step: 0.01, defaultView: false,
  },
  {
    id: 'traits.joinDepth', group: 'Traits', label: 'Join depth', unit: 'ratio',
    help: 'How far down the stem an arch branches, as a share of the x-height.',
    default: 0.24, soft: [0.05, 0.6], step: 0.01, defaultView: true,
  },
  {
    id: 'traits.joinThinning', group: 'Traits', label: 'Join thinning', unit: 'ratio',
    help: 'How much a curve thins where it meets a stem. 0 keeps the full horizontal weight, 1 thins to a hairline.',
    default: 0.4, soft: [0, 0.8], step: 0.01, defaultView: true,
  },

  {
    id: 'traits.aperture', group: 'Traits', label: 'Aperture', unit: 'ratio',
    help: 'How open c and e are. The terminals sit this far round from the right: 0 closed, 1 straight up and down.',
    default: 0.4, soft: [0.1, 0.9], step: 0.01, defaultView: true,
  },
  {
    id: 'traits.terminalAngle', group: 'Traits', label: 'Terminal angle', unit: 'degrees',
    help: 'Angle of the cut where an open stroke ends (c, e, r). 0 is level, as in a grotesque. On c and e, the same angle as the aperture (aperture × 90) cuts square across the stroke, as in a humanist.',
    default: 0, soft: [-20, 80], step: 1, defaultView: true,
  },
  {
    id: 'traits.terminalReach', group: 'Traits', label: 'Terminal reach', unit: 'ratio',
    help: 'How far a stroke runs before it is cut. On the r: 0 ends the arm level with the top of the counter, 1 at the shoulder.',
    default: 0.3, soft: [0.05, 0.7], step: 0.01, defaultView: false,
  },

  // ---------- 3. Part: stem ----------
  {
    id: 'stem.weightOffset', group: 'Part', part: 'stem', label: 'Weight offset', unit: 'units',
    help: 'Makes this stem heavier or lighter than the stem weight.',
    default: 0, soft: [-30, 30], step: 1, defaultView: false,
  },
  {
    id: 'stem.topCut', group: 'Part', part: 'stem', label: 'Top cut', unit: 'degrees',
    help: 'Angle of the top of the stem. 0 is flat. Positive lowers the left corner.',
    default: 0, soft: [0, 25], step: 1, defaultView: false,
  },

  // ---------- 3. Part: arch ----------
  {
    id: 'arch.width', group: 'Part', part: 'arch', label: 'Counter width', unit: 'units',
    help: 'The white under this arch, from the stem it leaves to the stem it lands on.',
    default: (v) => v('proportion.counterWidth'), formula: 'Counter width',
    soft: [80, 600], step: 1, defaultView: false,
  },
  {
    id: 'arch.apexShift', group: 'Part', part: 'arch', label: 'Apex shift', unit: 'ratio',
    help: 'Where the top of the arch sits. 0 is the middle of the counter, positive moves it toward the landing stem.',
    default: 0.12, soft: [-0.2, 0.3], step: 0.01, defaultView: false,
  },
  {
    id: 'arch.landingWeight', group: 'Part', part: 'arch', label: 'Landing weight', unit: 'ratio',
    help: 'Weight of the stem the arch lands on, relative to the stem weight.',
    default: 1, soft: [0.7, 1.3], step: 0.01, defaultView: false,
  },
  {
    id: 'arch.shoulder', group: 'Part', part: 'arch', label: 'Shoulder', unit: 'ratio',
    help: 'How far down the landing stem the curve starts, as a share of the x-height. Low is a tight square shoulder, high is a long round one.',
    default: 0.42, soft: [0.15, 0.7], step: 0.01, defaultView: false,
  },

  // ---------- 3. Part: round ----------
  {
    id: 'round.width', group: 'Part', part: 'round', label: 'Counter width', unit: 'units',
    help: 'The white inside the o at its widest.',
    default: (v) => v('proportion.counterWidth') * v('proportion.roundRatio'), formula: 'Counter width × Round ratio',
    soft: [80, 700], step: 1, defaultView: false,
  },
  {
    id: 'round.tensionOffset', group: 'Part', part: 'round', label: 'Tension offset', unit: 'ratio',
    help: 'Makes the o squarer or rounder than the shared tension.',
    default: 0, soft: [-0.5, 0.5], step: 0.01, defaultView: false,
  },

  // ---------- 3. Part: crossbar ----------
  {
    id: 'crossbar.height', group: 'Part', part: 'crossbar', label: 'Height', unit: 'ratio',
    help: 'Height of the middle of the bar, as a share of the x-height. The e bar sits above the middle.',
    default: 0.56, soft: [0.45, 0.7], step: 0.01, defaultView: false,
  },
  {
    id: 'crossbar.weight', group: 'Part', part: 'crossbar', label: 'Weight', unit: 'ratio',
    help: 'Thickness of the bar relative to the thin strokes (stem weight × contrast).',
    default: 1, soft: [0.6, 1.4], step: 0.01, defaultView: false,
  },

  // ---------- Spacing (PLAN.md, "Spacing") ----------
  {
    id: 'spacing.spaceRatio', group: 'Spacing', label: 'Space ratio', unit: 'ratio',
    help: 'White beside each side of a letter, as a share of the n counter area. Raise it to loosen every letter evenly. The spacing also follows the n counter: open the counter and the spacing opens with it.',
    default: SPACE_RATIO, soft: [0.1, 0.6], step: 0.01, defaultView: true,
  },
  {
    id: 'spacing.depth', group: 'Spacing', label: 'Depth', unit: 'ratio',
    help: 'How deep into a letter white still counts, from its outermost point, as a share of the x-height. Keeps open shapes like c and r from soaking up space.',
    default: 0.15, soft: [0.05, 0.4], step: 0.01, defaultView: false,
  },
  {
    id: 'spacing.zoneOvershoot', group: 'Spacing', label: 'Zone overshoot', unit: 'units',
    help: 'How far the measured zone runs past the baseline and the x-height.',
    default: (v) => v('metrics.overshoot'), formula: 'Overshoot',
    soft: [0, 40], step: 1, defaultView: false,
  },
  {
    id: 'spacing.wordSpace', group: 'Spacing', label: 'Word space', unit: 'units',
    help: 'Width of the space character.',
    default: (v) => v('proportion.counterWidth') * 0.93, formula: 'Counter width × 0.93',
    soft: [100, 500], step: 1, defaultView: false,
  },
];

const BY_ID = new Map(SCHEMA.map((d) => [d.id, d]));

export function paramDef(id: string): ParamDef {
  const d = BY_ID.get(id);
  if (!d) throw new Error(`Unknown parameter: ${id}`);
  return d;
}

export const hasParam = (id: string) => BY_ID.has(id);

/** `metrics.xHeight` becomes ['metrics', 'xHeight']. */
export function splitId(id: string): [string, string] {
  const i = id.indexOf('.');
  return [id.slice(0, i), id.slice(i + 1)];
}

/** Decimal places a value of this parameter is shown and stored with. */
export function decimals(def: ParamDef): number {
  return def.step >= 1 ? 0 : Math.max(0, Math.ceil(-Math.log10(def.step)));
}
