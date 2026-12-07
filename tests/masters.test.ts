// Phase 9: masters (PLAN.md: "A second master storing its own values and deltas.
// Interpolation. A rule per trait for how it changes with weight (consistent or
// exaggerated). Weight and optical-size macros"). Done when: "A Light to Bold variable
// font exports and interpolates without kinks. Each trait's weight rule can be switched
// and the difference is visible."
//
// Here, in the core: the masters and what they store, the macros, the trait rules, the
// file, the masters' compatibility and the interpolation between them, checked for
// kinks. The designspace and the variable font from fontmake are in variable.test.ts,
// the interface in app-masters.test.ts.

import { describe, expect, it } from 'vitest';
import { buildModel, type Letter } from '../src/core/assemble.ts';
import type { Shape } from '../src/core/geometry.ts';
import {
  type MasterId, MASTERS, TRAIT_IDS, TRAIT_NEUTRAL, TRAIT_RULE_DEFAULTS, locationOf, masterProject, masterStem, setOpticalSize,
  storeMasterEdit, storeMasterStem, storeTraitRule, traitRuleOf,
} from '../src/core/masters.ts';
import { compatibility, instanceSource, masterSources } from '../src/core/variable.ts';
import { readProject } from '../src/core/migrate.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { type Project, PROJECT_VERSION, defaultProject, sanitizeProject, serializeProject, storeNodeDelta } from '../src/core/project.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { paramDef } from '../src/core/schema.ts';
import { toSvgPath } from '../src/core/geometry.ts';
import { checkLetter, checkPart, rng } from './part-checks.ts';

const CASES: [string, Project][] = [['blank', defaultProject()], ...PRESETS.map((p) => [p.id, presetProject(p.id)] as [string, Project])];
const get = (p: Project, id: string) => createResolver(p).get(id);
const outline = (p: Project, name: string) => toSvgPath(buildModel(p).byName[name].contours);

describe('the masters', () => {
  it('are Light, Regular and Bold; the Regular is the project as drawn', () => {
    expect(MASTERS).toEqual(['light', 'regular', 'bold']);
    for (const [, p] of CASES) {
      expect(masterProject(p, 'regular')).toEqual(p);
      expect([locationOf(p, 'light'), locationOf(p, 'regular'), locationOf(p, 'bold')]).toEqual([300, 400, 700]);
    }
  });

  it('take their weights from the weight macro: stem, contrast, widths, spacing move together', () => {
    const p = defaultProject();
    const [L, R, B] = (['light', 'regular', 'bold'] as const).map((m) => masterProject(p, m));
    expect(get(B, 'weight.stem')).toBe(masterStem(p, 'bold'));
    expect(get(L, 'weight.stem')).toBeLessThan(get(R, 'weight.stem'));
    expect(get(B, 'weight.stem')).toBeGreaterThan(get(R, 'weight.stem') * 1.4);
    // A bold has more contrast and narrower counters, a light less contrast and wider ones.
    expect(get(B, 'weight.contrast')).toBeLessThan(get(R, 'weight.contrast'));
    expect(get(L, 'weight.contrast')).toBeGreaterThan(get(R, 'weight.contrast'));
    expect(get(B, 'proportion.counterWidth')).toBeLessThan(get(R, 'proportion.counterWidth'));
    expect(get(L, 'proportion.counterWidth')).toBeGreaterThan(get(R, 'proportion.counterWidth'));
    // Still wider overall: the n of the Bold is wider than the Regular's.
    expect(buildModel(B).byName.n.width).toBeGreaterThan(buildModel(R).byName.n.width);
    expect(get(B, 'spacing.wordSpace')).toBeGreaterThan(get(R, 'spacing.wordSpace'));
    expect(get(B, 'spacing.spaceRatio')).toBeGreaterThan(get(R, 'spacing.spaceRatio'));
    // The stem can be set: the rest follows it.
    const heavier = storeMasterStem(p, 'bold', 170);
    expect(get(masterProject(heavier, 'bold'), 'weight.stem')).toBe(170);
    expect(get(masterProject(heavier, 'bold'), 'weight.contrast')).toBeLessThan(get(B, 'weight.contrast'));
  });

  it('store their own values and deltas, and follow the Regular everywhere else', () => {
    let p = defaultProject();
    // An edit while the Bold is shown is the Bold's own.
    p = storeMasterEdit(p, 'bold', setValue(masterProject(p, 'bold'), 'traits.aperture', 0.6));
    expect(get(masterProject(p, 'bold'), 'traits.aperture')).toBe(0.6);
    expect(get(masterProject(p, 'regular'), 'traits.aperture')).toBe(0.4);
    expect(get(masterProject(p, 'light'), 'traits.aperture')).toBe(0.4);
    // A change to the Regular reaches the Bold where the Bold has not changed it...
    p = setValue(p, 'traits.tension', 0.5);
    expect(get(masterProject(p, 'bold'), 'traits.tension')).toBe(0.5);
    // ...and not where it has.
    p = setValue(p, 'traits.aperture', 0.3);
    expect(get(masterProject(p, 'bold'), 'traits.aperture')).toBe(0.6);
    // A hand edit in the Bold only.
    const before = outline(masterProject(p, 'regular'), 'n');
    p = storeMasterEdit(p, 'bold', storeNodeDelta(masterProject(p, 'bold'), { scope: 'part', part: 'arch', node: 'outer.apex' }, { dx: 0.02, dy: 0.03, w: 300, h: 500 }));
    expect(masterProject(p, 'bold').parts.arch?.nodes['outer.apex']).toBeDefined();
    expect(outline(masterProject(p, 'regular'), 'n')).toBe(before);
    // A stem typed in the Bold goes to the weight macro, so contrast follows it.
    const c0 = get(masterProject(p, 'bold'), 'weight.contrast');
    p = storeMasterEdit(p, 'bold', setValue(masterProject(p, 'bold'), 'weight.stem', 180));
    expect(p.masters?.bold?.stem).toBe(180);
    expect(get(masterProject(p, 'bold'), 'weight.stem')).toBe(180);
    expect(get(masterProject(p, 'bold'), 'weight.contrast')).toBeLessThan(c0);
    // Setting a Bold value back to what the rules give stores nothing.
    const q = storeMasterEdit(defaultProject(), 'bold', masterProject(defaultProject(), 'bold'));
    expect(q.masters).toBeUndefined();
  });

  it('save and read back byte for byte, and a version 3 file opens unchanged', () => {
    let p = presetProject('humanist');
    p = storeMasterEdit(p, 'light', setValue(masterProject(p, 'light'), 'traits.joinDepth', 0.2));
    p = storeMasterStem(p, 'bold', 160);
    p = storeTraitRule(p, 'traits.aperture', 'exaggerated');
    p = setOpticalSize(p, 9);
    const text = serializeProject(p);
    const read = readProject(text);
    expect(read.notes).toEqual([]);
    expect(serializeProject(read.project)).toBe(text);
    expect(PROJECT_VERSION).toBe(4);
    const v3 = { ...JSON.parse(serializeProject(presetProject('grotesque'))), version: 3 };
    const old = readProject(JSON.stringify(v3));
    expect(old.from).toBe(3);
    expect(serializeProject(old.project)).toBe(serializeProject(presetProject('grotesque')));
    // Nonsense in a master is dropped, not trusted.
    const junk = sanitizeProject({ ...JSON.parse(text), masters: { bold: { stem: -4, own: { weight: { nope: 3 }, parts: { arch: { adjust: { width: 'x' } } } } }, heavy: {} } });
    expect(junk.masters).toBeUndefined();
  });
});

describe('the weight rule of each trait', () => {
  it('is consistent for every trait but join thinning, which is exaggerated', () => {
    expect(TRAIT_IDS).toEqual(Object.keys(TRAIT_NEUTRAL));
    for (const id of TRAIT_IDS) expect(traitRuleOf(defaultProject(), id), id).toBe(id === 'traits.joinThinning' ? 'exaggerated' : 'consistent');
    expect(TRAIT_RULE_DEFAULTS['traits.joinThinning']).toBe('exaggerated');
  });

  it.each(TRAIT_IDS)('%s: switching it changes the Light and the Bold visibly, and never the Regular', (id) => {
    // A project where the trait is away from neutral, so there is something to exaggerate.
    let p = presetProject('humanist');
    const def = paramDef(id);
    const v = get(p, id);
    if (Math.abs(v - TRAIT_NEUTRAL[id]) < (def.soft[1] - def.soft[0]) * 0.15) p = setValue(p, id, TRAIT_NEUTRAL[id] + (def.soft[1] - def.soft[0]) * 0.25);
    const rules = ['consistent', 'exaggerated'] as const;
    const [a, b] = rules.map((r) => storeTraitRule(p, id, r));
    expect(traitRuleOf(a, id)).toBe('consistent');
    expect(traitRuleOf(b, id)).toBe('exaggerated');
    expect(outlines(buildModel(masterProject(a, 'regular')))).toEqual(outlines(buildModel(masterProject(b, 'regular'))));
    // Visible in the Bold: some point of some letter moves more than two units (at 1000
    // units to the em). The Light moves too, less: it is nearer neutral, and close to
    // monoline, where the stress angle has little to turn.
    const moved = (m: MasterId) => largestMove(buildModel(masterProject(a, m)).letters, buildModel(masterProject(b, m)).letters);
    expect(moved('bold'), `${id} in the bold`).toBeGreaterThan(2);
    expect(moved('light'), `${id} in the light`).toBeGreaterThan(0.5);
  });
});

describe('the optical-size macro', () => {
  it('moves x-height, widths, spacing and interior whites for a smaller size, and back again', () => {
    const p = presetProject('grotesque');
    const small = setOpticalSize(p, 8);
    expect(small.opticalSize).toBe(8);
    expect(get(small, 'metrics.xHeight')).toBeGreaterThan(get(p, 'metrics.xHeight'));
    expect(get(small, 'proportion.counterWidth')).toBeGreaterThan(get(p, 'proportion.counterWidth'));
    expect(get(small, 'spacing.spaceRatio')).toBeGreaterThan(get(p, 'spacing.spaceRatio'));
    expect(get(small, 'traits.aperture')).toBeGreaterThan(get(p, 'traits.aperture'));
    expect(Math.abs(1 - get(small, 'weight.contrast'))).toBeLessThan(Math.abs(1 - get(p, 'weight.contrast')));
    // The masters move with it.
    expect(get(masterProject(small, 'bold'), 'metrics.xHeight')).toBeGreaterThan(get(masterProject(p, 'bold'), 'metrics.xHeight'));
    // Display sizes the other way.
    expect(get(setOpticalSize(p, 48), 'metrics.xHeight')).toBeLessThan(get(p, 'metrics.xHeight'));
    // Back to 12 pt is where it started, to the precision values are stored with.
    const back = setOpticalSize(small, 12);
    expect(back.opticalSize).toBeUndefined();
    for (const id of ['metrics.xHeight', 'proportion.counterWidth', 'spacing.spaceRatio', 'traits.aperture', 'weight.contrast']) {
      expect(Math.abs(get(back, id) - get(p, id)), id).toBeLessThan(paramDef(id).step);
    }
  });
});

describe('interpolation', () => {
  it.each(CASES)('%s: every glyph has the same contours and segments in all three masters, and each master is sound', (_, p) => {
    const sources = masterSources(p);
    expect(compatibility(sources)).toEqual([]);
    for (const m of MASTERS) {
      const model = buildModel(masterProject(p, m));
      for (const l of model.letters.concat(model.caps, model.figures)) {
        expect(checkLetter(l), `${m} ${l.name}`).toEqual([]);
        for (const part of l.parts) expect(checkPart(part.shape), `${m} ${l.name} ${part.key}`).toEqual([]);
      }
    }
  });

  it('stays compatible in 30 random projects inside the soft ranges', () => {
    const rand = rng(9);
    for (let i = 0; i < 30; i++) {
      let p = defaultProject();
      for (const id of ['weight.stem', 'weight.contrast', 'proportion.counterWidth', 'traits.tension', 'traits.aperture', 'traits.joinDepth', 'traits.joinThinning', 'traits.stressAngle', 'traits.agreement']) {
        if (rand() < 0.6) {
          const d = paramDef(id);
          p = setValue(p, id, d.soft[0] + (d.soft[1] - d.soft[0]) * (0.2 + 0.6 * rand()));
        }
      }
      expect(compatibility(masterSources(p)), JSON.stringify(p)).toEqual([]);
    }
  });

  it.each(CASES)('%s: is a master at its place, and between the masters bends no smooth curve', (_, p) => {
    const sources = masterSources(p);
    for (const s of sources) expect(instanceSource(p, s.location).glyphs).toEqual(s.src.glyphs);
    // Kinks: a point where the curve runs smoothly through in both masters (the handles
    // either side in line, within a degree) must stay smooth in between, within two degrees.
    const worst = { angle: 0, where: '' };
    for (const w of [325, 350, 375, 450, 550, 625]) {
      const inst = instanceSource(p, w);
      const [a, b] = w < 400 ? [sources[0], sources[1]] : [sources[1], sources[2]];
      inst.glyphs.forEach((g, k) => {
        const ga = a.src.glyphs[k], gb = b.src.glyphs[k];
        const shapes: [Shape, Shape, Shape][] = g.components ? [[g.ownContours!, ga.ownContours!, gb.ownContours!]] : [[g.contours, ga.contours, gb.contours]];
        for (const [si, sa, sb] of shapes) {
          si.forEach((c, ci) => {
            const ji = joints(c), ja = joints(sa[ci]), jb = joints(sb[ci]);
            ji.forEach((j, n) => {
              if (bend(ja[n]) > 1 || bend(jb[n]) > 1) return;
              const d = bend(j);
              if (d > worst.angle) Object.assign(worst, { angle: d, where: `${g.name} at ${w}` });
            });
          });
        }
      });
    }
    expect(worst.angle, worst.where).toBeLessThan(2);
  });

  it('between two masters, each glyph advance is between theirs', () => {
    const p = presetProject('grotesque');
    const sources = masterSources(p);
    const mid = instanceSource(p, 550);
    mid.glyphs.forEach((g, k) => {
      const a = sources[1].src.glyphs[k].advance, b = sources[2].src.glyphs[k].advance;
      expect(g.advance, g.name).toBeGreaterThanOrEqual(Math.min(a, b));
      expect(g.advance, g.name).toBeLessThanOrEqual(Math.max(a, b));
    });
  });
});

// ---------- helpers ----------

function outlines(m: ReturnType<typeof buildModel>): string {
  return m.letters.map((l) => toSvgPath(l.contours)).join('\n');
}

/** The largest distance any point moves between two builds of the same letters (Infinity if the outlines differ in kind). */
function largestMove(a: Letter[], b: Letter[]): number {
  let max = 0;
  a.forEach((l, i) => {
    const m = b[i];
    if (l.contours.length !== m.contours.length) return (max = Infinity);
    l.contours.forEach((c, ci) => {
      const d = m.contours[ci];
      if (c.segs.length !== d.segs.length) return (max = Infinity);
      max = Math.max(max, Math.hypot(c.start.x - d.start.x, c.start.y - d.start.y));
      c.segs.forEach((s, si) => (max = Math.max(max, Math.hypot(s.to.x - d.segs[si].to.x, s.to.y - d.segs[si].to.y))));
    });
    max = Math.max(max, Math.abs(l.advance - m.advance));
  });
  return max;
}

type P = { x: number; y: number };
/** At each on-curve point: the handle coming in, the point, the handle going out. */
function joints(c: Shape[number]): [P, P, P][] {
  const n = c.segs.length;
  const at = (i: number) => (i === 0 ? c.start : c.segs[i - 1].to);
  return c.segs.map((next, i) => {
    const prev = c.segs[(i - 1 + n) % n];
    const p = at(i);
    const a = prev.kind === 'cubic' ? prev.c2 : at((i - 1 + n) % n);
    const b = next.kind === 'cubic' ? next.c1 : next.to;
    return [a, p, b];
  });
}

/** How far a curve turns at a point, in degrees: 0 for smooth. Infinity-safe for handles on the point. */
function bend([a, p, b]: [P, P, P]): number {
  const u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y };
  if (Math.hypot(u.x, u.y) < 1e-6 || Math.hypot(v.x, v.y) < 1e-6) return 180;
  let d = Math.abs(Math.atan2(u.y, u.x) - Math.atan2(v.y, v.x)) * (180 / Math.PI);
  if (d > 180) d = 360 - d;
  return d;
}

export type { MasterId };
