// Done when: the boolean library choice is written down with its test results.
// The chosen engine (PathKit, in src/core/boolean.ts) must pass every case.
// The other two are run too, so a regression in any of them shows up here.

import { describe, expect, it } from 'vitest';
import { allEngines } from './engines.ts';
import { buildCases } from './cases.ts';
import { runCase } from './evaluate.ts';

const engines = await allEngines();
const cases = buildCases();

describe.each(engines.map((e) => [e.name, e] as const))('%s', (_name, engine) => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_case, c) => {
    const r = runCase(engine, c);
    expect(r.problems).toEqual([]);
  });
});

describe('chosen engine', () => {
  it('is PathKit', () => {
    expect(engines[0].name).toBe('PathKit (Skia PathOps)');
  });
});
