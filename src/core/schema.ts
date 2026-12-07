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
export type PartType = 'stem' | 'arch' | 'round' | 'crossbar' | 'bowl' | 'hook' | 'diagonal' | 'spine' | 'dot';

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
  /**
   * Phase 7: a parameter of the capitals and figures. The panel shows these in their own
   * Caps group when a capital or a figure is selected. They are Font or Spacing level.
   */
  caps?: true;
}

export const PART_TYPES: PartType[] = ['stem', 'arch', 'round', 'crossbar', 'bowl', 'hook', 'diagonal', 'spine', 'dot'];

/**
 * Default space ratio. Chosen so the n keeps the sidebearings phase 1 gave it (a
 * quarter of its counter width on each side) at the default parameters.
 */
export const SPACE_RATIO = 0.3;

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
    help: 'Top of b, d, f, h, k, l. The t stops short of it by a starting offset in the presets.',
    default: 740, soft: [600, 900], step: 1, defaultView: true,
  },
  {
    id: 'metrics.descender', group: 'Font', label: 'Descender', unit: 'units',
    help: 'Bottom of g, j, p, q, y.',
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

  // ---------- 1. Font: capitals and figures (phase 7) ----------
  {
    id: 'metrics.capHeight', group: 'Font', caps: true, label: 'Cap height', unit: 'units',
    help: 'Height of the capitals, from the baseline. Rounds pass it by the overshoot.',
    default: (v) => v('metrics.xHeight') * 1.4, formula: 'x-height × 1.4',
    soft: [450, 950], step: 1, defaultView: false,
  },
  {
    id: 'metrics.figureHeight', group: 'Font', caps: true, label: 'Figure height', unit: 'units',
    help: 'Height of the figures 0 to 9. At the cap height they are lining figures.',
    default: (v) => v('metrics.capHeight'), formula: 'Cap height',
    soft: [400, 950], step: 1, defaultView: false,
  },
  {
    id: 'weight.capRatio', group: 'Font', caps: true, label: 'Cap weight', unit: 'ratio',
    help: 'Stem weight of the capitals and figures relative to the lowercase stem. Capitals look lighter than lowercase at the same weight, so they are usually a little heavier.',
    default: 1.08, soft: [0.9, 1.3], step: 0.01, defaultView: false,
  },
  {
    id: 'proportion.capWidth', group: 'Font', caps: true, label: 'Cap counter width', unit: 'units',
    help: 'The white between the two stems of the H. Every capital takes its width from it.',
    default: (v) => v('proportion.counterWidth') * 1.4, formula: 'Counter width × 1.4',
    soft: [200, 800], step: 1, defaultView: false,
  },
  {
    id: 'proportion.figureWidth', group: 'Font', caps: true, label: 'Figure counter width', unit: 'units',
    help: 'The white inside the 0 at its widest. Every figure takes its width from it.',
    default: (v) => v('proportion.counterWidth') * 1.05, formula: 'Counter width × 1.05',
    soft: [120, 600], step: 1, defaultView: false,
  },
  {
    id: 'proportion.capBar', group: 'Font', caps: true, label: 'Cap bar height', unit: 'ratio',
    help: 'Height of the middle of the bars of E, F, H, and of the joins of B, P, R, as a share of the cap height. The A bar sits lower.',
    default: 0.5, soft: [0.4, 0.62], step: 0.01, defaultView: false,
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
    help: 'Angle of the cut where an open stroke ends (c, e, s, r, and the hooks of f, j, t, g). 0 is level on c, e and s and upright on r and the hooks, as in a grotesque, which needs a closed aperture to look right. The same angle as the aperture (aperture × 90, the default) cuts square across the stroke.',
    default: (v) => v('traits.aperture') * 90, formula: 'Aperture × 90',
    soft: [-20, 80], step: 1, defaultView: true,
  },
  {
    id: 'traits.terminalReach', group: 'Traits', label: 'Terminal reach', unit: 'ratio',
    help: 'How far a stroke runs before it is cut. On the r: 0 ends the arm over the top of the counter, 1 where the shoulder turns down. On a hook: how far the stroke turns past level before it ends.',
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

  {
    id: 'crossbar.reach', group: 'Part', part: 'crossbar', label: 'Reach', unit: 'units',
    help: 'How far the bar of f and t runs right of the stem. It runs a little over half as far to the left.',
    default: (v) => v('proportion.counterWidth') * 0.45, formula: 'Counter width × 0.45',
    soft: [60, 400], step: 1, defaultView: false,
  },

  // ---------- 3. Part: bowl (phase 5) ----------
  {
    id: 'bowl.width', group: 'Part', part: 'bowl', label: 'Counter width', unit: 'units',
    help: 'The white inside the bowl of b, d, p, q at its widest. Slightly narrower than the o.',
    default: (v) => v('proportion.counterWidth') * v('proportion.roundRatio') * 0.94, formula: 'Counter width × Round ratio × 0.94',
    soft: [80, 700], step: 1, defaultView: false,
  },
  {
    id: 'bowl.topJoin', group: 'Part', part: 'bowl', label: 'Top join', unit: 'ratio',
    help: 'How far down the stem the bowl leaves it at the top, as a share of the bowl height.',
    default: (v) => v('traits.joinDepth'), formula: 'Join depth', soft: [0.05, 0.6], step: 0.01, defaultView: false,
  },
  {
    id: 'bowl.bottomJoin', group: 'Part', part: 'bowl', label: 'Bottom join', unit: 'ratio',
    help: 'How far up the stem the bowl meets it at the bottom, as a share of the bowl height.',
    default: (v) => v('traits.joinDepth'), formula: 'Join depth', soft: [0.05, 0.6], step: 0.01, defaultView: false,
  },
  {
    id: 'bowl.apexShift', group: 'Part', part: 'bowl', label: 'Apex shift', unit: 'ratio',
    help: 'Where the top and bottom of the bowl sit. 0 is the middle of the counter, positive moves them away from the stem.',
    default: 0.06, soft: [-0.2, 0.3], step: 0.01, defaultView: false,
  },
  {
    id: 'bowl.aHeight', group: 'Part', part: 'bowl', label: 'a bowl height', unit: 'ratio',
    help: 'Height of the small bowl of the double-storey a, as a share of the x-height.',
    default: 0.56, soft: [0.4, 0.7], step: 0.01, defaultView: false,
  },

  // ---------- 3. Part: hook (phase 5) ----------
  {
    id: 'hook.reach', group: 'Part', part: 'hook', label: 'Reach', unit: 'units',
    help: 'How far the terminal reaches past the far side of the stem.',
    default: (v) => v('proportion.counterWidth') * 0.5, formula: 'Counter width × 0.5',
    soft: [40, 400], step: 1, defaultView: false,
  },
  {
    id: 'hook.depth', group: 'Part', part: 'hook', label: 'Depth', unit: 'units',
    help: 'How far the outer edge runs along the stem, from the line, before it curls away: the size of the outer corner.',
    default: (v) => v('metrics.xHeight') * 0.24, formula: 'x-height × 0.24',
    soft: [40, 260], step: 1, defaultView: false,
  },
  {
    id: 'hook.join', group: 'Part', part: 'hook', label: 'Join', unit: 'ratio',
    help: 'How far below the inside of the curl the inner edge meets the stem, as a share of the depth. Larger is a rounder inner corner.',
    default: 0.6, soft: [0.3, 0.8], step: 0.01, defaultView: false,
  },

  // ---------- 3. Part: diagonal (phase 5) ----------
  {
    id: 'diagonal.width', group: 'Part', part: 'diagonal', label: 'Width', unit: 'units',
    help: 'Width of the v across its top. w, x, y, z and k take their widths from it.',
    default: (v) => (v('proportion.counterWidth') + 2 * v('weight.stem')) * 1.02, formula: '(Counter width + 2 × Stem weight) × 1.02',
    soft: [200, 900], step: 1, defaultView: false,
  },
  {
    id: 'diagonal.weight', group: 'Part', part: 'diagonal', label: 'Weight', unit: 'ratio',
    help: 'Thickness of diagonal strokes relative to the stem weight. Diagonals look heavier than stems of the same weight.',
    default: 0.92, soft: [0.6, 1.2], step: 0.01, defaultView: false,
  },
  {
    id: 'diagonal.vertexThinning', group: 'Part', part: 'diagonal', label: 'Vertex thinning', unit: 'ratio',
    help: 'How much strokes thin where they meet at a point (v, w, y), so the join does not clot.',
    default: 0.22, soft: [0, 0.6], step: 0.01, defaultView: false,
  },
  {
    id: 'diagonal.vertexOvershoot', group: 'Part', part: 'diagonal', label: 'Vertex overshoot', unit: 'units',
    help: 'How far a point (the bottom of v and w) passes the baseline.',
    default: 0, soft: [0, 30], step: 1, defaultView: false,
  },

  // ---------- 3. Part: spine (phase 5) ----------
  {
    id: 'spine.width', group: 'Part', part: 'spine', label: 'Counter width', unit: 'units',
    help: 'The white inside each half of the s.',
    default: (v) => v('proportion.counterWidth') * v('proportion.roundRatio') * 0.72, formula: 'Counter width × Round ratio × 0.72',
    soft: [60, 500], step: 1, defaultView: false,
  },
  {
    id: 'spine.balance', group: 'Part', part: 'spine', label: 'Top/bottom balance', unit: 'ratio',
    help: 'Height of the lower half of the s over the upper half. Above 1 the s stands on a bigger base.',
    default: 1.08, soft: [0.85, 1.3], step: 0.01, defaultView: false,
  },
  {
    id: 'spine.slope', group: 'Part', part: 'spine', label: 'Slope', unit: 'units',
    help: 'How far apart sideways the two halves sit, which tilts the spine.',
    default: (v) => v('weight.stem') * 0.25, formula: 'Stem weight × 0.25',
    soft: [-60, 120], step: 1, defaultView: false,
  },

  // ---------- 3. Part: dot (phase 5) ----------
  {
    id: 'dot.size', group: 'Part', part: 'dot', label: 'Size', unit: 'ratio',
    help: 'Diameter of the dot of i and j, relative to the stem weight. Dots look smaller than they are, so a little over 1.',
    default: 1.15, soft: [0.8, 1.6], step: 0.01, defaultView: false,
  },
  {
    id: 'dot.gap', group: 'Part', part: 'dot', label: 'Gap', unit: 'units',
    help: 'White between the top of the stem and the dot.',
    default: (v) => v('weight.stem') * 0.9, formula: 'Stem weight × 0.9',
    soft: [20, 200], step: 1, defaultView: false,
  },
  {
    id: 'dot.roundness', group: 'Part', part: 'dot', label: 'Roundness', unit: 'ratio',
    help: '1 is a round dot, 0 a square one.',
    default: 1, soft: [0, 1], step: 0.01, defaultView: false,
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
    help: 'How far the measured zone runs past the baseline and the x-height. At 0 a stem measures the same whether it stops at the x-height or runs on to the ascender or descender.',
    default: 0, soft: [0, 40], step: 1, defaultView: false,
  },
  {
    id: 'spacing.wordSpace', group: 'Spacing', label: 'Word space', unit: 'units',
    help: 'Width of the space character.',
    default: (v) => v('proportion.counterWidth') * 0.93, formula: 'Counter width × 0.93',
    soft: [100, 500], step: 1, defaultView: false,
  },
  {
    id: 'spacing.capRatio', group: 'Spacing', caps: true, label: 'Cap spacing', unit: 'ratio',
    help: 'White beside capitals and figures relative to the lowercase, per unit of height. Capitals are usually spaced a little looser.',
    default: 1.15, soft: [0.8, 1.6], step: 0.01, defaultView: false,
  },
  {
    id: 'spacing.symbolRatio', group: 'Spacing', label: 'Punctuation spacing', unit: 'ratio',
    help: 'White beside punctuation and symbols relative to the lowercase, per unit of their own height. Each is measured from the bottom of its ink to the top.',
    default: 1, soft: [0.6, 1.6], step: 0.01, defaultView: false,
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
