// Masters (phase 9, PLAN.md: "A second master storing its own values and deltas. A rule
// per trait for how it changes with weight (consistent or exaggerated). Weight and
// optical-size macros").
//
// The project's own values are the Regular master: everything drawn so far. A Light and
// a Bold master sit either side of it, so the variable font runs Light to Bold with the
// Regular as its default. Each is worked out from the Regular, then carries its own
// changes:
//
//   1. The weight macro: the master's stem weight moves contrast, the counter widths and
//      the word space with it, by the rules in `weightMacro`.
//   2. The trait rules: each trait either keeps its value at every weight (consistent,
//      as Univers does) or moves further from neutral as the weight moves away from the
//      Regular, and back toward neutral as it gets lighter (exaggerated: caricature, as
//      Highsmith describes for Galliard and Prensa).
//   3. Its own values and deltas: anything set while that master is shown (a value, an
//      offset, a hand edit, a side offset, a kerning pair), stored as the difference from
//      steps 1 and 2. A change to the Regular reaches the master wherever the master has
//      not changed it.
//
// The optical-size macro is different: it is a property of the whole family, the size
// the font is drawn for, and setting it moves the Regular's values (and with them the
// masters') by the rules in `opticalSizeMoves`.

import { SCHEMA, paramDef } from './schema.ts';
import { type Project, cloneProject, storedValue } from './project.ts';
import { createResolver, setValue } from './resolve.ts';
import { structureOf } from './assemble.ts';

export type MasterId = 'light' | 'regular' | 'bold';
export const MASTERS: readonly MasterId[] = ['light', 'regular', 'bold'];
export const MASTER_LABEL: Record<MasterId, string> = { light: 'Light', regular: 'Regular', bold: 'Bold' };

/** What a master stores. Absent fields follow the defaults below. */
export interface MasterData {
  /** Its stem weight: the weight macro's input. Absent: the Regular's stem times the default ratio. */
  stem?: number;
  /** Its place on the weight axis (OS/2 weight class numbers). */
  location?: number;
  /** Its own values and deltas: a project-shaped difference from the master as the rules make it. */
  own?: Overlay;
}

/** A project-shaped difference: only the keys that differ, nested as in the project. */
export type Overlay = { [key: string]: unknown };

export const MASTER_DEFAULTS: Record<Exclude<MasterId, 'regular'>, { ratio: number; location: number }> = {
  light: { ratio: 0.55, location: 300 },
  bold: { ratio: 1.6, location: 700 },
};
export const REGULAR_LOCATION = 400;

export type TraitRule = 'consistent' | 'exaggerated';

/** The traits, with the value at which each has no character of its own (neutral). */
export const TRAIT_NEUTRAL: Record<string, number> = {
  'traits.tension': 0,
  'traits.agreement': 0,
  'traits.stressAngle': 0,
  'traits.bias': 0,
  'traits.joinDepth': 0,
  'traits.joinThinning': 0,
  'traits.aperture': 0.5,
  'traits.terminalAngle': 0,
  'traits.terminalReach': 0,
};

/**
 * The rule each trait starts with. Join thinning is exaggerated: a bold needs deeper
 * notches where curves meet stems, or the joins fill in, and a light needs almost none.
 */
export const TRAIT_RULE_DEFAULTS: Record<string, TraitRule> = Object.fromEntries(
  Object.keys(TRAIT_NEUTRAL).map((id) => [id, id === 'traits.joinThinning' ? 'exaggerated' : 'consistent']),
);

/** How strongly an exaggerated trait follows the weight: its distance from neutral times (stem ratio)^this. */
const EXAGGERATION = 0.8;

export function traitRuleOf(p: Project, id: string): TraitRule {
  return p.traitRules?.[id] ?? TRAIT_RULE_DEFAULTS[id] ?? 'consistent';
}

/** Set a trait's weight rule. The default rule is not stored. */
export function storeTraitRule(p: Project, id: string, rule: TraitRule): Project {
  const next = cloneProject(p);
  const rules = { ...(next.traitRules ?? {}) };
  if (rule === TRAIT_RULE_DEFAULTS[id]) delete rules[id];
  else rules[id] = rule;
  if (Object.keys(rules).length) next.traitRules = rules;
  else delete next.traitRules;
  return next;
}

export function locationOf(p: Project, id: MasterId): number {
  if (id === 'regular') return REGULAR_LOCATION;
  return p.masters?.[id]?.location ?? MASTER_DEFAULTS[id].location;
}

/** A master's stem weight: what the weight macro is given. */
export function masterStem(p: Project, id: MasterId): number {
  const regular = createResolver(p).get('weight.stem');
  if (id === 'regular') return regular;
  return p.masters?.[id]?.stem ?? Math.round(regular * MASTER_DEFAULTS[id].ratio);
}

/** The parameters the weight macro moves, besides the stem. */
export const WEIGHT_MACRO_MOVES = [
  'weight.contrast', 'proportion.counterWidth', 'proportion.capWidth', 'proportion.figureWidth', 'spacing.spaceRatio', 'spacing.wordSpace', 'dot.gap', 'hook.reach',
] as const;

/**
 * The weight macro: a project at another stem weight, from one at its own. With r the
 * ratio of the new stem to the old:
 *
 *   contrast       × r^-0.6    thin strokes grow slower than stems: a bold has more
 *                              contrast, a light is close to monoline
 *   counter widths − 0.6 × the change in stem, scaled to each width: some of the extra
 *                              weight goes into the counters, so a bold is wider but
 *                              not by two stems
 *   space ratio    × r^0.4     above the Regular only: the target white is the space
 *                              ratio times the n counter, which the macro narrows;
 *                              without this a bold's v and y, all white at their sides,
 *                              would be set into each other. A light's wider counter
 *                              already gives it more white
 *   word space     + 0.5 × the change in stem
 *   dot gap        × r^-0.6    a heavier dot sits closer, so it stays under the ascender
 *   hook reach     + 0.5 × the change in stem: the hook of f, j and t reaches past a
 *                              heavier stroke
 */
export function weightMacro(p: Project, stem: number): Project {
  const r0 = createResolver(p);
  const s0 = r0.get('weight.stem');
  if (!(s0 > 0) || !(stem > 0) || Math.abs(stem - s0) < 1e-9) return p;
  const r = stem / s0;
  const d = stem - s0;
  let next = setValue(p, 'weight.stem', stem);
  next = setValue(next, 'weight.contrast', clampSoft('weight.contrast', r0.get('weight.contrast') * r ** -0.6));
  const cw = r0.get('proportion.counterWidth');
  const cw1 = Math.max(cw - 0.6 * d, cw * 0.4);
  next = setValue(next, 'proportion.counterWidth', cw1);
  // The capital and figure widths follow the counter width by formula when they are not
  // set; set ones move by the same share.
  for (const id of ['proportion.capWidth', 'proportion.figureWidth'] as const) {
    if (storedValue(p, id) !== undefined) next = setValue(next, id, r0.get(id) * (cw1 / cw));
  }
  next = setValue(next, 'spacing.spaceRatio', r0.get('spacing.spaceRatio') * Math.max(r, 1) ** 0.4);
  next = setValue(next, 'spacing.wordSpace', r0.get('spacing.wordSpace') + 0.5 * d);
  next = setValue(next, 'dot.gap', r0.get('dot.gap') * r ** -0.6);
  next = setValue(next, 'hook.reach', r0.get('hook.reach') + 0.5 * d);
  return next;
}

/** A value kept inside its soft range. */
function clampSoft(id: string, v: number): number {
  const [a, b] = paramDef(id).soft;
  return Math.min(b, Math.max(a, v));
}

/** The traits at another weight, by their rules. `r` is the ratio of the new stem to the Regular's. */
function applyTraitRules(p: Project, regular: Project, r: number): Project {
  let next = p;
  const res = createResolver(regular);
  for (const [id, neutral] of Object.entries(TRAIT_NEUTRAL)) {
    if (traitRuleOf(regular, id) !== 'exaggerated') continue;
    // A trait that follows another by formula (the terminal angle follows the aperture)
    // is moved from the value it has in the Regular, and stored in the master.
    const v = res.get(id);
    next = setValue(next, id, clampSoft(id, neutral + (v - neutral) * r ** EXAGGERATION));
  }
  return next;
}

/** A master as the rules make it, before its own values and deltas. */
/** The last few ruled masters, by what they are made from: the interface asks for the same one several times an edit. */
const ruledCache = new Map<string, Project>();

export function ruledMaster(p: Project, id: MasterId): Project {
  if (id === 'regular') return baseOf(p);
  const key = `${id}|${masterStem(p, id)}|${JSON.stringify({ ...p, masters: undefined })}`;
  const hit = ruledCache.get(key);
  if (hit) return cloneProject(hit);
  const out = ruleMaster(p, id);
  if (ruledCache.size > 16) ruledCache.clear();
  ruledCache.set(key, out);
  return cloneProject(out);
}

function ruleMaster(p: Project, id: Exclude<MasterId, 'regular'>): Project {
  const regular = baseOf(p);
  const s0 = createResolver(regular).get('weight.stem');
  const s1 = masterStem(p, id);
  const weighted = weightMacro(regular, s1);
  const ruled = applyTraitRules(weighted, regular, s1 / s0);
  // What the Regular's constructions chose, so this master has the same nodes.
  return { ...ruled, structure: structureOf(regular) };
}

/** The Regular: the project without its masters (the values everything has been drawn with). */
export function baseOf(p: Project): Project {
  if (!p.masters) return p;
  const next = cloneProject(p);
  delete next.masters;
  return next;
}

/** A master as a plain project, to build and draw: the rules, then its own values and deltas. */
export function masterProject(p: Project, id: MasterId): Project {
  if (id === 'regular') return baseOf(p);
  const ruled = ruledMaster(p, id);
  const own = p.masters?.[id]?.own;
  return own ? (merge(ruled, own) as Project) : ruled;
}

/**
 * Store an edit made to a master shown on its own. `edited` is the master's project after
 * the edit (masterProject, then any of the usual store functions). For the Regular that
 * is the new project; for Light and Bold the difference from the ruled master is kept as
 * the master's own. A change to the stem weight goes to the weight macro, so contrast,
 * widths and word space follow it.
 */
export function storeMasterEdit(p: Project, id: MasterId, edited: Project): Project {
  if (id === 'regular') {
    const next = cloneProject(edited);
    if (p.masters) next.masters = p.masters;
    else delete next.masters;
    // Family-wide settings live on the project, whichever master is shown.
    return next;
  }
  const before = masterProject(p, id);
  const s0 = createResolver(before).get('weight.stem'), s1 = createResolver(edited).get('weight.stem');
  // The stem goes to the weight macro, and the values it moves follow the new stem; the
  // master's own values stay as they were. (A stem is changed on its own, by one edit.)
  if (Math.abs(s1 - s0) > 1e-9) return storeMasterStem(p, id, s1);
  const next = cloneProject(p);
  // A letter's construction is the family's: every master has to have the same parts to
  // interpolate. Changed while a master is shown, it changes for all of them.
  for (const name of new Set([...Object.keys(before.letters), ...Object.keys(edited.letters)])) {
    const r = edited.letters[name]?.recipe;
    if (r === before.letters[name]?.recipe) continue;
    const l = { ...(next.letters[name] ?? {}) };
    if (r === undefined) delete l.recipe;
    else l.recipe = r;
    if (Object.keys(l).length) next.letters[name] = l;
    else delete next.letters[name];
  }
  const master: MasterData = { ...(next.masters?.[id] ?? {}) };
  const ruled = ruledMaster(p, id);
  // Family-wide things are not a master's own: names, brief, recipes stay on the project.
  const own = diff(stripFamily(ruled), stripFamily(edited));
  if (own && Object.keys(own).length) master.own = own;
  else delete master.own;
  next.masters = { ...(next.masters ?? {}), [id]: master };
  return tidyMasters(next);
}

/** Things every master shares: the names, the brief, the version, the masters themselves, the rules, the optical size. */
const FAMILY_KEYS = ['version', 'brief', 'font', 'masters', 'traitRules', 'opticalSize', 'structure'];

function stripFamily(p: Project): Overlay {
  const out: Overlay = { ...(p as unknown as Overlay) };
  for (const k of FAMILY_KEYS) delete out[k];
  out.metrics = { ...p.metrics };
  delete (out.metrics as Record<string, unknown>).upm;
  // Constructions are the family's (see storeMasterEdit).
  out.letters = Object.fromEntries(Object.entries(p.letters).map(([k, v]) => {
    const { recipe: _r, ...rest } = v;
    return [k, rest];
  }));
  return out;
}

/** Drop masters that store nothing. */
function tidyMasters(p: Project): Project {
  if (!p.masters) return p;
  for (const id of Object.keys(p.masters) as Exclude<MasterId, 'regular'>[]) {
    const m = p.masters[id];
    if (m && m.stem === undefined && m.location === undefined && !m.own) delete p.masters[id];
  }
  if (!Object.keys(p.masters).length) delete p.masters;
  return p;
}

/**
 * Remove a Light or Bold master's own value for a parameter, so it is what the rules
 * give again. The stem goes back to the default ratio of the Regular's.
 */
export function resetMasterValue(p: Project, id: Exclude<MasterId, 'regular'>, param: string): Project {
  if (param === 'weight.stem') return storeMasterStem(p, id, undefined);
  const own = p.masters?.[id]?.own;
  if (!own) return p;
  const def = paramDef(param);
  const [section, key] = param.split('.');
  const next = cloneProject(p);
  const o = next.masters![id]!.own as Record<string, Record<string, unknown>>;
  const bag = def.group === 'Part' ? (o.parts as Record<string, Record<string, Record<string, unknown>>> | undefined)?.[def.part!]?.adjust : o[section];
  if (!bag || !(key in bag)) return p;
  delete bag[key];
  // Empty containers go, so a master that stores nothing is dropped.
  const prune = (x: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(x)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        prune(v as Record<string, unknown>);
        if (!Object.keys(v).length) delete x[k];
      }
    }
  };
  prune(o);
  if (!Object.keys(o).length) delete next.masters![id]!.own;
  return tidyMasters(next);
}

/** Set a master's stem weight (the weight macro), or undefined for the default ratio. */
export function storeMasterStem(p: Project, id: Exclude<MasterId, 'regular'>, stem: number | undefined): Project {
  const next = cloneProject(p);
  const m: MasterData = { ...(next.masters?.[id] ?? {}) };
  if (stem === undefined || !Number.isFinite(stem)) delete m.stem;
  else m.stem = Math.round(stem * 100) / 100;
  next.masters = { ...(next.masters ?? {}), [id]: m };
  return tidyMasters(next);
}

// ---------- plain-object difference and merge ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * What changed from a to b, as a nested object of the keys whose values differ. A key
 * b no longer has is recorded as null, so merging removes it.
 */
export function diff(a: unknown, b: unknown): Overlay | undefined {
  if (!isObj(a) || !isObj(b)) return undefined;
  const out: Overlay = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k];
    if (y === undefined) {
      if (x !== undefined) out[k] = null;
    } else if (isObj(x) && isObj(y)) {
      const d = diff(x, y);
      if (d && Object.keys(d).length) out[k] = d;
    } else if (JSON.stringify(x) !== JSON.stringify(y)) out[k] = y;
  }
  return out;
}

/** a with an overlay from diff() applied. */
export function merge(a: unknown, d: Overlay): unknown {
  const out: Record<string, unknown> = isObj(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(d)) {
    if (v === null) delete out[k];
    else if (isObj(v)) out[k] = merge(out[k], v);
    else out[k] = v;
  }
  return out;
}

// ---------- optical size ----------

/** The size the values are drawn for when the project does not say: a text size. */
export const OPTICAL_SIZE_DEFAULT = 12;

/**
 * What the optical-size macro does between two sizes. With s = log2(from / to), one step
 * for each halving of the size (positive going smaller), each step:
 *
 *   x-height        × 1.05       a text size reads larger
 *   counter widths  × 1.07       wider letters
 *   space ratio     × 1.10       looser spacing
 *   aperture        + 0.05       larger interior whites
 *   contrast        4% closer to 1   thin strokes that survive small sizes
 *
 * following the changes Highsmith describes for Allium Text. Every move is by powers of
 * s, so going back to the first size undoes it exactly.
 */
export function opticalSizeMoves(from: number, to: number): { id: string; kind: 'scale' | 'add' | 'toward1'; by: number }[] {
  const s = Math.log2(from / to);
  return [
    { id: 'metrics.xHeight', kind: 'scale', by: 1.05 ** s },
    { id: 'proportion.counterWidth', kind: 'scale', by: 1.07 ** s },
    { id: 'spacing.spaceRatio', kind: 'scale', by: 1.1 ** s },
    { id: 'traits.aperture', kind: 'add', by: 0.05 * s },
    { id: 'weight.contrast', kind: 'toward1', by: 0.96 ** s },
  ];
}

/** The size the project's values are drawn for. */
export function opticalSizeOf(p: Project): number {
  return p.opticalSize ?? OPTICAL_SIZE_DEFAULT;
}

/**
 * Set the optical size: the Regular's values move by the rules from the size they were
 * drawn for to the new one (and the masters with them). Nothing moves when the size is
 * the same.
 */
export function setOpticalSize(p: Project, size: number): Project {
  if (!(size > 0)) return p;
  size = Math.min(144, Math.max(4, size));
  const from = opticalSizeOf(p);
  if (Math.abs(from - size) < 1e-9) return p;
  const res = createResolver(baseOf(p));
  let next = p;
  for (const m of opticalSizeMoves(from, size)) {
    const v = res.get(m.id);
    // toward1: the distance from monoline shrinks by the factor.
    const to = m.kind === 'scale' ? v * m.by : m.kind === 'add' ? v + m.by : 1 - (1 - v) * m.by;
    next = setValue(next, m.id, to);
  }
  next = cloneProject(next);
  if (Math.abs(size - OPTICAL_SIZE_DEFAULT) < 1e-9) delete next.opticalSize;
  else next.opticalSize = size;
  return next;
}

/** Every trait id, in panel order. */
export const TRAIT_IDS = SCHEMA.filter((d) => d.group === 'Traits').map((d) => d.id);
