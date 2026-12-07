// Done when: `nnoonoon` stays even from stem weight 40 to 200 with no manual spacing,
// measured as gap areas within a tolerance set in this phase.
//
// The measurement does not reuse the engine. At each weight the font is compiled to
// an OTF the way the proof and the export do (overlaps removed, points rounded to
// whole units), read back with opentype.js, and set as `nnoonoon` by its advances.
// Each gap between two letters is then measured on its own: one row per font unit,
// crossings found by solving the curves exactly, white counted from the rightmost ink
// of the left letter to the leftmost ink of the right letter, with the white deeper
// than the depth from each letter's outermost edge left out (the same definition of
// the white beside a letter that HT Letterspacer and PLAN.md use).
//
// Every gap has to match the ideal gap (twice the target area: the space ratio times
// the n counter, which is also measured here independently) within the tolerance.

import { beforeAll, describe, expect, it } from 'vitest';
import { parse, type Font } from 'opentype.js';
import { buildModel, toFontSource, type Model } from '../src/core/assemble.ts';
import { type Project, defaultProject, countChanges } from '../src/core/project.ts';
import { PRESETS, presetProject } from '../src/core/presets.ts';
import { createResolver, setValue } from '../src/core/resolve.ts';
import { buildOtf } from '../src/core/otf.ts';
import { GAP_TOLERANCE } from '../src/core/spacing.ts';
import { type Contour, type Pt, type Shape, cubicAt, pt } from '../src/core/geometry.ts';
import { nodeEngine, nCounterByBooleans } from './helpers.ts';

const WORD = 'nnoonoon';
const WEIGHTS = Array.from({ length: 17 }, (_, i) => 40 + i * 10); // 40, 50, ... 200

// ---------- an independent ruler ----------

/** Glyph outline from the compiled font, as contours. */
function glyphShape(font: Font, char: string): Shape {
  const out: Contour[] = [];
  let cur: Contour | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const c of font.charToGlyph(char).path.commands as any[]) {
    if (c.type === 'M') cur = { start: pt(c.x, c.y), segs: [] };
    else if (c.type === 'L') cur!.segs.push({ kind: 'line', to: pt(c.x, c.y) });
    else if (c.type === 'C') cur!.segs.push({ kind: 'cubic', c1: pt(c.x1, c.y1), c2: pt(c.x2, c.y2), to: pt(c.x, c.y) });
    else if (c.type === 'Z') {
      const last = cur!.segs.at(-1)?.to ?? cur!.start;
      if (last.x !== cur!.start.x || last.y !== cur!.start.y) cur!.segs.push({ kind: 'line', to: cur!.start });
      out.push(cur!);
      cur = null;
    } else throw new Error(`unexpected path command ${c.type}`);
  }
  return out;
}

/** Parameters in (0, 1) where y'(t) = 0. */
function yTurns(a: number, b: number, c: number, d: number): number[] {
  const A = -a + 3 * b - 3 * c + d, B = 2 * (a - 2 * b + c), C = b - a;
  const ts: number[] = [];
  if (Math.abs(A) < 1e-12) {
    if (Math.abs(B) > 1e-12) ts.push(-C / B);
  } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) ts.push((-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A));
  }
  return ts.filter((t) => t > 0 && t < 1).sort((x, y) => x - y);
}

/** x where a row at height y crosses the shape, with the crossing direction. */
function crossings(s: Shape, y: number): { x: number; dir: number }[] {
  const out: { x: number; dir: number }[] = [];
  for (const c of s) {
    let from: Pt = c.start;
    for (const seg of c.segs) {
      if (seg.kind === 'line') {
        const a = from, b = seg.to;
        if ((a.y <= y && y < b.y) || (b.y <= y && y < a.y)) out.push({ x: a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y), dir: b.y > a.y ? 1 : -1 });
      } else {
        // Split at turning points so each piece is monotone in y, then bisect.
        const p0 = from, p1 = seg.c1, p2 = seg.c2, p3 = seg.to;
        const ts = [0, ...yTurns(p0.y, p1.y, p2.y, p3.y), 1];
        for (let i = 0; i < ts.length - 1; i++) {
          let lo = ts[i], hi = ts[i + 1];
          const ya = cubicAt(p0, p1, p2, p3, lo).y, yb = cubicAt(p0, p1, p2, p3, hi).y;
          if (!((ya <= y && y < yb) || (yb <= y && y < ya))) continue;
          const up = yb > ya;
          for (let k = 0; k < 60; k++) {
            const mid = (lo + hi) / 2;
            if ((cubicAt(p0, p1, p2, p3, mid).y < y) === up) lo = mid;
            else hi = mid;
          }
          out.push({ x: cubicAt(p0, p1, p2, p3, (lo + hi) / 2).x, dir: up ? 1 : -1 });
        }
      }
      from = seg.to;
    }
  }
  return out.sort((a, b) => a.x - b.x);
}

/** Leftmost and rightmost ink on a row, or null where the row misses the letter. */
function inkEnds(s: Shape, y: number): [number, number] | null {
  let w = 0, first = NaN, last = NaN;
  for (const c of crossings(s, y)) {
    const before = w;
    w += c.dir;
    if (before === 0 && w !== 0 && Number.isNaN(first)) first = c.x;
    if (before !== 0 && w === 0) last = c.x;
  }
  return Number.isNaN(first) ? null : [first, last];
}

interface Profile {
  rows: number[];
  ends: ([number, number] | null)[];
  left: number; // outermost ink on the left inside the zone
  right: number;
}

function profile(s: Shape, bottom: number, top: number): Profile {
  const rows: number[] = [];
  for (let y = bottom + 0.5; y < top; y += 1) rows.push(y);
  const ends = rows.map((y) => inkEnds(s, y));
  const hit = ends.filter((e): e is [number, number] => !!e);
  return { rows, ends, left: Math.min(...hit.map((e) => e[0])), right: Math.max(...hit.map((e) => e[1])) };
}

/** White between letter a at xa and letter b at xb, depth-limited, in square units. */
function gapArea(a: Profile, xa: number, b: Profile, xb: number, depth: number): number {
  let area = 0;
  for (let i = 0; i < a.rows.length; i++) {
    const ra = Math.max(a.ends[i] ? a.ends[i]![1] : -Infinity, a.right - depth) + xa;
    const lb = Math.min(b.ends[i] ? b.ends[i]![0] : Infinity, b.left + depth) + xb;
    area += lb - ra; // one unit tall
  }
  return area;
}

// ---------- the check ----------

interface Result {
  stem: number;
  ideal: number;
  gaps: number[]; // equivalent widths: area divided by the zone height
}

const results: Result[] = [];
let models: Model[] = [];

beforeAll(async () => {
  const engine = await nodeEngine();
  for (const stem of WEIGHTS) {
    const project = setValue(defaultProject(), 'weight.stem', stem);
    const model = buildModel(project);
    models.push(model);
    const font = parse(buildOtf(toFontSource(model), engine));
    const { bottom, top } = model.spacing.zone;
    const H = top - bottom;
    const depth = model.spacing.depth;
    const shapes = { n: glyphShape(font, 'n'), o: glyphShape(font, 'o') };
    const profiles = { n: profile(shapes.n, bottom, top), o: profile(shapes.o, bottom, top) };
    const advance = { n: font.charToGlyph('n').advanceWidth!, o: font.charToGlyph('o').advanceWidth! };
    const gaps: number[] = [];
    let x = 0;
    for (let i = 0; i < WORD.length - 1; i++) {
      const a = WORD[i] as 'n' | 'o', b = WORD[i + 1] as 'n' | 'o';
      gaps.push(gapArea(profiles[a], x, profiles[b], x + advance[a], depth) / H);
      x += advance[a];
    }
    const ratio = createResolver(project).get('spacing.spaceRatio');
    const ideal = (2 * ratio * nCounterByBooleans(shapes.n, model.metrics.xHeight, engine)) / H;
    results.push({ stem, ideal, gaps });
  }
}, 60_000);

describe('nnoonoon from stem weight 40 to 200', () => {
  it('is set with no manual spacing', () => {
    for (const m of models) {
      for (const l of m.letters) {
        expect(l.sides.left.classOffset + l.sides.left.letterOffset).toBe(0);
        expect(l.sides.right.classOffset + l.sides.right.letterOffset).toBe(0);
      }
    }
    expect(countChanges(setValue(defaultProject(), 'weight.stem', 40))).toBe(1); // the stem weight and nothing else
  });

  it(`keeps every gap within ${GAP_TOLERANCE} units of the ideal gap at every weight`, () => {
    const table = results.map((r) => {
      const spread = Math.max(...r.gaps) - Math.min(...r.gaps);
      const worst = Math.max(...r.gaps.map((g) => Math.abs(g - r.ideal)));
      return `stem ${String(r.stem).padStart(3)}  ideal ${r.ideal.toFixed(2).padStart(7)}  gaps ${r.gaps.map((g) => g.toFixed(2)).join(' ')}  spread ${spread.toFixed(2)}  worst ${worst.toFixed(2)}`;
    });
    console.log(`gap equivalent widths (area / zone height), font units\n${table.join('\n')}`);
    for (const r of results) {
      for (const [i, g] of r.gaps.entries()) {
        expect(Math.abs(g - r.ideal), `stem ${r.stem}, gap ${i + 1} (${WORD[i]}${WORD[i + 1]})`).toBeLessThanOrEqual(GAP_TOLERANCE);
      }
    }
  });

  it('never lets two letters touch', () => {
    // Inside the zone: from phase 5 a j's hook reaches under the letter before it and an
    // f's under the letter after, as they should.
    for (const m of models) {
      for (const l of m.letters) {
        const inZone = l.sides.right.measure.extreme - l.sides.left.measure.extreme;
        expect(l.advance, `${l.name} at stem ${m.byName.n.parts[0].shape.edges[0].nodes[1].at.x}`).toBeGreaterThan(inZone);
      }
    }
  });
});

// Phase 3: every pair of the letters that exist, at the default weight, measured the same
// independent way. This is what caught the u: built as the n turned over, its left side
// is a curve, and sharing the n's stem value left every gap before a u 11 units loose.
// Phase 5: the same for each preset, whose starting offsets change m, r, u, c, t and g.
const PAIR_CASES: [string, Project][] = [['the blank font', defaultProject()], ...PRESETS.map((p): [string, Project] => [`the ${p.id} preset`, presetProject(p.id)])];
describe.each(PAIR_CASES)('every pair of letters at the default weight, in %s', (_, project) => {
  it(`keeps every gap within ${GAP_TOLERANCE} units of the ideal gap`, async () => {
    const engine = await nodeEngine();
    const model = buildModel(project);
    const font = parse(buildOtf(toFontSource(model), engine));
    const { bottom, top } = model.spacing.zone;
    const H = top - bottom;
    const names = model.letters.map((l) => l.name);
    const prof = Object.fromEntries(names.map((n) => [n, profile(glyphShape(font, n), bottom, top)]));
    const ideal = (2 * createResolver(project).get('spacing.spaceRatio') * nCounterByBooleans(glyphShape(font, 'n'), model.metrics.xHeight, engine)) / H;
    const off: string[] = [];
    for (const a of names) {
      for (const b of names) {
        const g = gapArea(prof[a], 0, prof[b], font.charToGlyph(a).advanceWidth!, model.spacing.depth) / H;
        if (Math.abs(g - ideal) > GAP_TOLERANCE) off.push(`${a}${b} ${(g - ideal).toFixed(2)}`);
      }
    }
    expect(off).toEqual([]);
  });
});

// Phase 7: capitals and figures, each in its own zone (baseline to cap height, baseline
// to figure height), measured the same independent way. Their ideal gap is the
// lowercase one scaled by the cap spacing ratio: per unit of height, capitals and
// figures get that much more white than the lowercase.
describe.each(PAIR_CASES)('capitals and figures at the default weight, in %s', (_, project) => {
  let font: Font, model: Model, lowerIdeal = 0;
  const r = createResolver(project);
  beforeAll(async () => {
    const engine = await nodeEngine();
    model = buildModel(project);
    font = parse(buildOtf(toFontSource(model), engine));
    const { bottom, top } = model.spacing.zone;
    lowerIdeal = (2 * r.get('spacing.spaceRatio') * nCounterByBooleans(glyphShape(font, 'n'), model.metrics.xHeight, engine)) / (top - bottom);
  });

  const check = (names: string[], top: number) => {
    const over = r.get('spacing.zoneOvershoot');
    const bottom = -over, H = top + over - bottom;
    const prof = Object.fromEntries(names.map((n) => [n, profile(glyphShape(font, n), bottom, top + over)]));
    const ideal = lowerIdeal * r.get('spacing.capRatio');
    const off: string[] = [];
    for (const a of names) {
      for (const b of names) {
        const g = gapArea(prof[a], 0, prof[b], font.charToGlyph(a).advanceWidth!, model.spacing.depth) / H;
        if (Math.abs(g - ideal) > GAP_TOLERANCE) off.push(`${a}${b} ${(g - ideal).toFixed(2)}`);
      }
    }
    { const all: number[] = []; const side: Record<string, number[]> = {};
      for (const a of names) for (const b of names) { const g = gapArea(prof[a], 0, prof[b], font.charToGlyph(a).advanceWidth!, model.spacing.depth) / H - ideal; all.push(g); (side['R'+a] ??= []).push(g); (side['L'+b] ??= []).push(g); }
      const mean = all.reduce((x, y) => x + y, 0) / all.length;
      console.log(_, names[0], 'mean', mean.toFixed(2), 'off', off.length, Object.entries(side).map(([k, v]) => k + ':' + (v.reduce((x, y) => x + y, 0) / v.length).toFixed(2)).filter(x=>Math.abs(+x.split(':')[1])>0.6).join(' ')); }
    return off;
  };

  it(`keeps every pair of capitals within ${GAP_TOLERANCE} units of the ideal gap, in the cap zone`, () => {
    expect(check([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], r.get('metrics.capHeight'))).toEqual([]);
  });

  it(`keeps every pair of figures within ${GAP_TOLERANCE} units of the ideal gap, in the figure zone`, () => {
    expect(check([...'0123456789'], r.get('metrics.figureHeight'))).toEqual([]);
  });

  it('puts capitals on the lowercase scale: the gap between H and n is halfway between HH and nn', () => {
    const { bottom, top } = model.spacing.zone;
    const H = top - bottom;
    const prof = { H: profile(glyphShape(font, 'H'), bottom, top), n: profile(glyphShape(font, 'n'), bottom, top) };
    const adv = (c: string) => font.charToGlyph(c).advanceWidth!;
    const g = (a: 'H' | 'n', b: 'H' | 'n') => gapArea(prof[a], 0, prof[b], adv(a), model.spacing.depth) / H;
    expect(Math.abs(g('H', 'n') - (g('H', 'H') + g('n', 'n')) / 2)).toBeLessThanOrEqual(GAP_TOLERANCE);
    expect(Math.abs(g('n', 'H') - (g('H', 'H') + g('n', 'n')) / 2)).toBeLessThanOrEqual(GAP_TOLERANCE);
    // And the HH gap, in the x-height band, is the cap ideal: straight sides hold the same white all the way up.
    expect(Math.abs(g('H', 'H') - lowerIdeal * r.get('spacing.capRatio'))).toBeLessThanOrEqual(GAP_TOLERANCE);
  });
});
