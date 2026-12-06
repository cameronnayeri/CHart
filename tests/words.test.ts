// The built-in word list, filtered to the letters that exist so far (PLAN.md, "Working with it").

import { describe, expect, it } from 'vitest';
import { WORDS, wordsFor, controlString } from '../src/core/words.ts';

describe('word list', () => {
  it('holds plain lowercase words, each once', () => {
    expect(WORDS.length).toBeGreaterThan(500);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const w of WORDS) expect(w, w).toMatch(/^[a-z]+$/);
  });

  it('keeps only words made of letters that exist', () => {
    const no = wordsFor(['n', 'o']);
    expect(no.length).toBeGreaterThan(0);
    for (const w of no) expect(w).toMatch(/^[no]+$/);
    expect(no).toContain('noon');
  });

  it('gives the words the plan names once e exists', () => {
    const noe = wordsFor(['n', 'o', 'e']);
    for (const w of ['none', 'neon', 'noon', 'one']) expect(noe).toContain(w);
  });

  it('grows as letters are added', () => {
    expect(wordsFor([...'nohmrucebdpq']).length).toBeGreaterThan(wordsFor([...'noe']).length);
    expect(wordsFor([...'abcdefghijklmnopqrstuvwxyz']).length).toBe(WORDS.length);
  });

  it('writes control strings for the selected letter between n and o', () => {
    expect(controlString('o')).toBe('nnonn ooooo');
    expect(controlString('e')).toBe('nnenn ooeoo');
  });
});
