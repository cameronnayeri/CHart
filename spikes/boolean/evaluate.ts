// Runs every case on an engine and checks the result.

import { type Shape, isClosed, shapeArea, signedArea } from '../../src/core/geometry.ts';
import type { BooleanEngine } from './engines.ts';
import type { Case } from './cases.ts';

export interface CaseResult {
  engine: string;
  caseName: string;
  pass: boolean;
  area: number;
  expected: number;
  errorPct: number;
  contours: number;
  problems: string[];
}

export const TOLERANCE = { exact: 0.01, sampled: 0.3 }; // percent

export function runCase(engine: BooleanEngine, c: Case): CaseResult {
  const problems: string[] = [];
  let out: Shape = [];
  try {
    out = c.op === 'union' ? engine.union(c.a) : engine.intersect(c.a, c.b!);
  } catch (e) {
    problems.push(`threw: ${(e as Error).message}`);
  }
  const area = shapeArea(out);
  const errorPct = (Math.abs(area - c.area) / c.area) * 100;
  if (!Number.isFinite(area)) problems.push('area is not a number');
  if (errorPct > TOLERANCE[c.areaSource]) problems.push(`area off by ${errorPct.toFixed(3)}%`);
  if (c.contours.length && !c.contours.includes(out.length)) problems.push(`${out.length} contours, expected ${c.contours.join(' or ')}`);
  if (out.some((k) => !isClosed(k))) problems.push('open contour');
  if (out.some((k) => Math.abs(signedArea(k)) < 1e-6)) problems.push('empty contour');
  const bad = out.some((k) => k.segs.some((s) => Object.values(s).some((v) => typeof v === 'object' && (!Number.isFinite(v.x) || !Number.isFinite(v.y)))));
  if (bad) problems.push('invalid coordinates');
  return { engine: engine.name, caseName: c.name, pass: problems.length === 0, area, expected: c.area, errorPct, contours: out.length, problems };
}

/** Median time in milliseconds of `fn` over `runs` runs, after a warm-up. */
export function timeIt(fn: () => void, runs: number): number {
  try {
    fn();
  } catch {
    return NaN;
  }
  for (let i = 0; i < Math.min(20, runs); i++) fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}
