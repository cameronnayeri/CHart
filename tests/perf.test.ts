// Done when: rebuild stays under 16 ms.
// The plan's target is a full lowercase rebuild inside one frame. Phase 1 had two
// letters and checked what 26 at the same cost per letter would take; from phase 5 the
// model has all 26, so both checks measure the real thing. Nothing is cached here:
// every rebuild is the worst case.

import { describe, expect, it } from 'vitest';
import { buildModel, GLYPHS, LETTERS, type PartCache } from '../src/core/assemble.ts';
import { defaultProject } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';

const BUDGET_MS = 16;

function median(run: () => void, times: number): number {
  const samples: number[] = [];
  for (let i = 0; i < times; i++) {
    const t0 = performance.now();
    run();
    samples.push(performance.now() - t0);
  }
  return samples.sort((a, b) => a - b)[Math.floor(times / 2)];
}

describe('rebuild time', () => {
  it('rebuilds every letter from the project in well under a frame', () => {
    let stem = 60;
    // A different stem weight every time, the way dragging a value does.
    const next = () => setValue(defaultProject(), 'weight.stem', (stem = stem >= 140 ? 60 : stem + 1));
    for (let i = 0; i < 200; i++) buildModel(next()); // warm up
    const ms = median(() => buildModel(next()), 400);
    const perLetter = ms / LETTERS.length;
    // From phase 7 the model also draws and spaces 26 capitals and 10 figures: the budget
    // is unchanged and now covers all of them.
    console.log(`rebuild: ${ms.toFixed(3)} ms for ${GLYPHS.length} glyphs (${LETTERS.length} lowercase)`);
    expect(ms).toBeLessThan(BUDGET_MS);
    expect(perLetter * 26).toBeLessThan(BUDGET_MS);
  });

  it('is faster still when only one part changed', () => {
    const cache: PartCache = new Map();
    let width = 300;
    const next = () => setValue(defaultProject(), 'round.width', (width = width >= 400 ? 300 : width + 1));
    for (let i = 0; i < 200; i++) buildModel(next(), cache);
    const ms = median(() => buildModel(next(), cache), 400);
    console.log(`rebuild with one part changed: ${ms.toFixed(3)} ms`);
    expect(ms).toBeLessThan(BUDGET_MS);
  });
});
