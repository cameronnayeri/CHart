// Done when: property tests pass on the three generators.
// Every parameter is swept across its soft range and well past it, alone and in random
// combinations. No invalid numbers, no inverted shapes, no stroke under the minimum.

import { describe, expect, it } from 'vitest';
import {
  arch, round, stem, crossbar, roundC, roundE, archR, bowl, diagonal, dot, spine, nodeNames,
  type ArchInput, type RoundInput, type StemInput, type CrossbarInput, type RoundCInput, type RoundEInput, type ArchRInput,
  type BowlInput, type DiagonalInput, type DotInput, type SpineInput, type HookInput, hook,
} from '../src/core/parts/index.ts';
import { bounds, shapeArea } from '../src/core/geometry.ts';
import { checkPart, rng, strokeThickness, MIN_STROKE } from './part-checks.ts';

const STEM: StemInput = { weight: 84, bottom: 0, top: 500, topCut: 0 };
const ARCH: ArchInput = {
  xHeight: 500, overshoot: 10, stem: 84, stemTop: 500, counter: 280, landing: 84, thin: 74, shoulder: 0.42,
  apexShift: 0.12, tension: 0.15, agreement: 0, stress: 0, joinDepth: 0.24, joinThinning: 0.4,
};
const ROUND: RoundInput = { xHeight: 500, overshoot: 10, counter: 320, side: 89, thin: 74, tension: 0.15, agreement: 0, stress: 0, bias: 0 };

// [useful low, useful high] for each input. Sweeps run from far below to far above.
const STEM_RANGE: Record<keyof StemInput, [number, number]> = { weight: [20, 240], bottom: [-220, 0], top: [350, 740], topCut: [0, 25] };
const ARCH_RANGE: Record<keyof ArchInput, [number, number]> = {
  xHeight: [350, 650], overshoot: [0, 30], stem: [20, 240], stemTop: [350, 650], counter: [80, 600], landing: [14, 312], thin: [6, 264],
  shoulder: [0.15, 0.7], apexShift: [-0.2, 0.3], tension: [0, 1], agreement: [-1, 1], stress: [-30, 30], joinDepth: [0.05, 0.6], joinThinning: [0, 0.8],
};
const ROUND_RANGE: Record<keyof RoundInput, [number, number]> = {
  xHeight: [350, 650], overshoot: [0, 30], counter: [80, 700], side: [20, 300], thin: [6, 264], tension: [0, 1], agreement: [-1, 1], stress: [-30, 30], bias: [-0.3, 0.3],
};

/** Values across the range, at its ends, and up to three range-widths past each end. */
function sweep([lo, hi]: [number, number], steps = 12): number[] {
  const span = hi - lo;
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) out.push(lo + (span * i) / steps);
  for (const k of [0.25, 1, 3]) out.push(lo - span * k, hi + span * k);
  return out;
}

function suite<I extends object>(name: string, gen: (i: I) => ReturnType<typeof stem>, base: I, ranges: Record<keyof I, [number, number]>) {
  describe(name, () => {
    const keys = Object.keys(ranges) as (keyof I)[];

    it('is sound at its defaults and clamps nothing', () => {
      const shape = gen(base);
      expect(checkPart(shape)).toEqual([]);
      expect(shape.limits).toEqual([]);
    });

    it('has the same named nodes in the same order for any input', () => {
      const names = (s: ReturnType<typeof stem>) => s.edges.flatMap((e) => e.nodes.map((n) => n.name));
      expect(names(gen(base))).toEqual([...nodeNames(gen(base))]);
      const rand = rng(7);
      for (let i = 0; i < 50; i++) {
        const input = { ...base };
        for (const k of keys) (input[k] as number) = ranges[k][0] + (ranges[k][1] - ranges[k][0]) * (rand() * 3 - 1);
        expect(names(gen(input))).toEqual([...nodeNames(gen(base))]);
      }
    });

    it.each(keys.map((k) => [k as string]))('stays sound as %s sweeps its range and well past it', (key) => {
      for (const v of sweep(ranges[key as keyof I])) {
        const shape = gen({ ...base, [key]: v });
        expect(checkPart(shape), `${key} = ${v}`).toEqual([]);
      }
    });

    it('stays sound for 3000 random combinations inside the ranges', () => {
      const rand = rng(1);
      for (let i = 0; i < 3000; i++) {
        const input = { ...base };
        for (const k of keys) (input[k] as number) = ranges[k][0] + (ranges[k][1] - ranges[k][0]) * rand();
        expect(checkPart(gen(input)), JSON.stringify(input)).toEqual([]);
      }
    });

    it('stays sound for 3000 random combinations up to two range-widths outside', () => {
      const rand = rng(2);
      for (let i = 0; i < 3000; i++) {
        const input = { ...base };
        for (const k of keys) (input[k] as number) = ranges[k][0] + (ranges[k][1] - ranges[k][0]) * (rand() * 5 - 2);
        expect(checkPart(gen(input)), JSON.stringify(input)).toEqual([]);
      }
    });

    it('survives inputs that are not numbers', () => {
      for (const k of keys) for (const bad of [NaN, Infinity, -Infinity]) expect(checkPart(gen({ ...base, [k]: bad })), `${String(k)} = ${bad}`).toEqual([]);
    });

    it('is a pure function', () => {
      expect(gen({ ...base })).toEqual(gen({ ...base }));
    });
  });
}

suite('stem generator', stem, STEM, STEM_RANGE);
suite('arch generator', arch, ARCH, ARCH_RANGE);
suite('round generator', round, ROUND, ROUND_RANGE);

// Phase 3: the crossbar, and the clipped parts of c, e and r. A clipped part is the
// part's generator followed by a cut, so every input of the part is swept again
// together with the inputs of the cut.
const CROSSBAR: CrossbarInput = { x0: 45, x1: 450, y: 280, weight: 70 };
const CROSSBAR_RANGE: Record<keyof CrossbarInput, [number, number]> = { x0: [0, 100], x1: [200, 700], y: [200, 400], weight: [6, 264] };
const CUT_RANGE = { aperture: [0.1, 0.9] as [number, number], terminalAngle: [-20, 80] as [number, number] };
const ROUND_C: RoundCInput = { ...ROUND, aperture: 0.4, terminalAngle: 0 };
const ROUND_E: RoundEInput = { ...ROUND, aperture: 0.4, terminalAngle: 0, barBottom: 245 };
const ARCH_R: ArchRInput = { ...ARCH, reach: 0.3, terminalAngle: 0 };
suite('crossbar generator', crossbar, CROSSBAR, CROSSBAR_RANGE);
suite('c: round clipped at the aperture', roundC, ROUND_C, { ...ROUND_RANGE, ...CUT_RANGE });
suite('e: round clipped under the bar and at the aperture', roundE, ROUND_E, { ...ROUND_RANGE, ...CUT_RANGE, barBottom: [230, 330] });
suite('r: arch clipped with a terminal', archR, ARCH_R, { ...ARCH_RANGE, reach: [0.05, 0.7], terminalAngle: [-20, 80] });

// Phase 5: the bowl, hook, diagonal, dot and spine. Defaults are the inputs the b, t, v,
// i and s get at the default project.
const BOWL: BowlInput = {
  xHeight: 500, overshoot: 10, stem: 84, counter: 300, side: 89, thin: 74, apexShift: 0.06, tension: 0.15, agreement: 0, stress: 0,
  topJoin: 0.24, bottomJoin: 0.24, joinThinning: 0.4,
};
const BOWL_RANGE: Record<keyof BowlInput, [number, number]> = {
  xHeight: [200, 650], overshoot: [0, 30], stem: [20, 240], counter: [80, 700], side: [20, 300], thin: [6, 264], apexShift: [-0.2, 0.3],
  tension: [0, 1], agreement: [-1, 1], stress: [-30, 30], topJoin: [0.05, 0.6], bottomJoin: [0.05, 0.6], joinThinning: [0, 0.8],
};
const DIAGONAL: DiagonalInput = { x0: 228, y0: 0, x1: 42, y1: 500, weightBottom: 60, weightTop: 77 };
const DIAGONAL_RANGE: Record<keyof DiagonalInput, [number, number]> = {
  x0: [-200, 600], y0: [-220, 0], x1: [-200, 600], y1: [350, 740], weightBottom: [6, 264], weightTop: [6, 264],
};
const DOT: DotInput = { cx: 42, y: 576, size: 97, roundness: 1 };
const DOT_RANGE: Record<keyof DotInput, [number, number]> = { cx: [0, 200], y: [400, 800], size: [10, 300], roundness: [0, 1] };
const SPINE: SpineInput = {
  xHeight: 500, overshoot: 10, counter: 230, side: 89, thin: 74, tension: 0.15, agreement: 0, stress: 0, balance: 1.08, slope: 21,
  aperture: 0.4, terminalAngle: 0,
};
const SPINE_RANGE: Record<keyof SpineInput, [number, number]> = {
  xHeight: [350, 650], overshoot: [0, 30], counter: [80, 600], side: [20, 300], thin: [6, 264], tension: [0, 1], agreement: [-1, 1],
  stress: [-30, 30], balance: [0.8, 1.4], slope: [-40, 80], aperture: [0.1, 0.9], terminalAngle: [-20, 80],
};
const HOOK: HookInput = { depth: 120, overshoot: 10, stem: 84, reach: 140, thin: 74, tension: 0.15, join: 0.6, terminalReach: 0.3, terminalAngle: 0 };
const HOOK_RANGE: Record<keyof HookInput, [number, number]> = {
  depth: [40, 260], overshoot: [0, 30], stem: [20, 240], reach: [40, 400], thin: [6, 264], tension: [0, 1], join: [0.3, 0.8],
  terminalReach: [0.05, 0.7], terminalAngle: [-20, 80],
};
suite('bowl generator', bowl, BOWL, BOWL_RANGE);
suite('hook generator', hook, HOOK, HOOK_RANGE);
suite('diagonal generator', diagonal, DIAGONAL, DIAGONAL_RANGE);
suite('dot generator', dot, DOT, DOT_RANGE);
suite('s: spine generator', spine, SPINE, SPINE_RANGE);

describe('clipped parts', () => {
  it('open the c wider as the aperture rises', () => {
    const gap = (a: number) => {
      const s = roundC({ ...ROUND_C, aperture: a });
      const o = s.edges[0].nodes;
      return o[0].at.y - o[o.length - 1].at.y; // top terminal above bottom terminal, on the outer edge
    };
    expect(gap(0.6)).toBeGreaterThan(gap(0.4));
    expect(gap(0.4)).toBeGreaterThan(gap(0.2));
  });

  it('cut level at terminal angle 0 and tilt with it', () => {
    const s = roundC(ROUND_C);
    const o = s.edges[0].nodes, i = s.edges[1].nodes;
    expect(o[0].at.y).toBeCloseTo(i[i.length - 1].at.y, 6); // top cut level
    expect(o[o.length - 1].at.y).toBeCloseTo(i[0].at.y, 6); // bottom cut level
    const t = roundC({ ...ROUND_C, terminalAngle: 30 });
    const to = t.edges[0].nodes, ti = t.edges[1].nodes;
    expect(to[0].at.y).toBeGreaterThan(ti[ti.length - 1].at.y); // the outer corner is higher: the cut tilts toward the stroke's perpendicular
  });

  it('put the e cut exactly under the bar', () => {
    const s = roundE(ROUND_E);
    expect(s.edges[0].nodes[0].at.y).toBeCloseTo(245, 6);
    expect(s.edges[1].nodes[s.edges[1].nodes.length - 1].at.y).toBeCloseTo(245, 6);
  });

  it('keep less of the round than the round, and the c less than the e', () => {
    const full = shapeArea(round(ROUND).contours);
    const c = shapeArea(roundC(ROUND_C).contours), e = shapeArea(roundE(ROUND_E).contours);
    expect(c).toBeLessThan(e);
    expect(e).toBeLessThan(full);
  });

  it('end the r further from the apex as the reach rises', () => {
    const end = (reach: number) => archR({ ...ARCH_R, reach }).edges[0].nodes[0].at.y;
    expect(end(0.5)).toBeLessThan(end(0.2));
  });
});

describe('stem', () => {
  it('is a rectangle of the asked weight between its two lines', () => {
    const s = stem(STEM);
    expect(bounds(s.contours)).toEqual({ xMin: 0, yMin: 0, xMax: 84, yMax: 500 });
    expect(shapeArea(s.contours)).toBe(84 * 500);
  });

  it('lowers the left corner for a positive top cut and the right for a negative one', () => {
    const at = (cut: number) => Object.fromEntries(stem({ ...STEM, topCut: cut }).edges[0].nodes.map((n) => [n.name, n.at.y]));
    expect(at(20)['outer.topRight']).toBe(500);
    expect(at(20)['outer.topLeft']).toBeCloseTo(500 - Math.tan((20 * Math.PI) / 180) * 84, 6);
    expect(at(-20)['outer.topLeft']).toBe(500);
    expect(at(-20)['outer.topRight']).toBeLessThan(500);
  });
});

describe('round', () => {
  const node = (shape: ReturnType<typeof round>, name: string) => shape.edges.flatMap((e) => e.nodes).find((n) => n.name === name)!.at;

  it('has the asked counter, side weight, thin weight and overshoot', () => {
    const o = round(ROUND);
    expect(node(o, 'inner.right').x - node(o, 'inner.left').x).toBeCloseTo(320, 6);
    expect(node(o, 'outer.right').x - node(o, 'inner.right').x).toBeCloseTo(89, 6);
    expect(node(o, 'outer.top').y - node(o, 'inner.top').y).toBeCloseTo(74, 6);
    expect(node(o, 'outer.top').y).toBe(510);
    expect(node(o, 'outer.bottom').y).toBe(-10);
  });

  it('keeps an even stroke at agreement 0: the diagonal is between the thin and the side weight', () => {
    for (const tension of [0, 0.15, 0.5, 1]) {
      const o = round({ ...ROUND, tension });
      const t = strokeThickness(o);
      expect(t, `tension ${tension}`).toBeGreaterThan(74 * 0.97);
      expect(t, `tension ${tension}`).toBeLessThanOrEqual(74 + 1e-6);
    }
  });

  it('makes the inner edge squarer for positive agreement and rounder for negative', () => {
    const handle = (agreement: number) => {
      const o = round({ ...ROUND, agreement });
      const top = o.edges[1].nodes.find((n) => n.name === 'inner.top')!;
      return Math.abs(top.out!.x - top.at.x);
    };
    expect(handle(1)).toBeGreaterThan(handle(0));
    expect(handle(-1)).toBeLessThan(handle(0));
  });

  it('moves the thin points with the stress angle, and not at all on a monoline', () => {
    const topX = (i: Partial<RoundInput>) => node(round({ ...ROUND, ...i }), 'inner.top').x - node(round({ ...ROUND, ...i }), 'outer.top').x;
    expect(topX({ stress: 0 })).toBeCloseTo(0, 9);
    expect(topX({ stress: 20, thin: 40 })).toBeLessThan(-5); // counter leans back
    expect(topX({ stress: -20, thin: 40 })).toBeGreaterThan(5);
    expect(topX({ stress: 20, thin: 89 })).toBeCloseTo(0, 9); // thin = side: nothing to rotate
  });

  it('moves weight and width down for a positive bias', () => {
    const o = round({ ...ROUND, bias: 0.2 });
    expect(node(o, 'outer.right').y).toBeLessThan(250);
    expect(node(o, 'inner.bottom').y - node(o, 'outer.bottom').y).toBeGreaterThan(node(o, 'outer.top').y - node(o, 'inner.top').y);
  });
});

describe('arch', () => {
  const node = (shape: ReturnType<typeof arch>, name: string) => shape.edges.flatMap((e) => e.nodes).find((n) => n.name === name)!.at;

  it('has the asked counter, landing weight and top weight', () => {
    const a = arch(ARCH);
    expect(node(a, 'inner.foot').x - 84).toBeCloseTo(280, 6);
    expect(node(a, 'outer.foot').x - node(a, 'inner.foot').x).toBeCloseTo(84, 6);
    expect(node(a, 'outer.apex').y - node(a, 'inner.apex').y).toBeCloseTo(74, 6);
    expect(node(a, 'outer.apex').y).toBe(510);
  });

  it('meets the stem on its right edge, at the join depth', () => {
    const a = arch(ARCH);
    expect(node(a, 'inner.join').x).toBe(84);
    expect(node(a, 'inner.join').y).toBeCloseTo(500 * (1 - 0.24), 6);
    expect(node(a, 'outer.join').x).toBe(84);
    for (const depth of [0.16, 0.24, 0.4, 0.6]) expect(node(arch({ ...ARCH, joinDepth: depth }), 'inner.join').y).toBeCloseTo(500 * (1 - depth), 6);
    // Too shallow to fit under the top of the counter: held, and said so.
    const shallow = arch({ ...ARCH, joinDepth: 0.05 });
    expect(node(shallow, 'inner.join').y).toBeLessThan(node(shallow, 'inner.apex').y);
    expect(shallow.limits.join()).toContain('join held');
  });

  it('never leaves the stem above its top', () => {
    for (const joinDepth of [0.02, 0.05, 0.1]) for (const joinThinning of [-0.5, 0, 0.4]) {
      expect(node(arch({ ...ARCH, joinDepth, joinThinning }), 'outer.join').y).toBeLessThanOrEqual(500);
    }
    expect(node(arch({ ...ARCH, stemTop: 470, joinDepth: 0.05 }), 'outer.join').y).toBeLessThanOrEqual(470);
  });

  it('thins the join as join thinning rises', () => {
    const join = (joinThinning: number) => {
      const a = arch({ ...ARCH, joinThinning });
      return node(a, 'outer.join').y - node(a, 'inner.join').y;
    };
    expect(join(0)).toBeGreaterThan(join(0.4));
    expect(join(0.4)).toBeGreaterThan(join(0.8));
  });

  it('hides its closing edge inside the stem', () => {
    const rand = rng(3);
    for (let i = 0; i < 500; i++) {
      const stemWeight = 10 + rand() * 250;
      const a = arch({ ...ARCH, stem: stemWeight, joinDepth: 0.03 + rand() * 0.6, joinThinning: rand(), tension: rand() });
      for (const name of ['outer.tail', 'inner.tail']) {
        const p = node(a, name);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(stemWeight);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThan(500);
      }
    }
  });

  it('keeps its stroke at or above the minimum whatever the join', () => {
    for (const joinDepth of [0.05, 0.3, 0.6]) for (const joinThinning of [0, 0.8, 1]) {
      expect(strokeThickness(arch({ ...ARCH, joinDepth, joinThinning }))).toBeGreaterThanOrEqual(MIN_STROKE);
    }
  });
});
