// Done when (phase 4): undoing 200 steps returns a byte-identical project.
// Undo and redo cover every change, with no limit, and persist with the project.

import { describe, expect, it } from 'vitest';
import { createHistory, push, undo, redo, canUndo, canRedo, serializeHistory, parseHistory } from '../src/core/history.ts';
import { defaultProject, serializeProject, storeNodeDelta, storeLetterOffset, storeSideOffset, type Project } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { SCHEMA } from '../src/core/schema.ts';
import { rng } from './part-checks.ts';

/** One random edit of any kind the app makes. */
function edit(p: Project, rand: () => number): Project {
  const k = rand();
  if (k < 0.5) {
    const def = SCHEMA[Math.floor(rand() * SCHEMA.length)];
    return setValue(p, def.id, def.soft[0] + (def.soft[1] - def.soft[0]) * rand());
  }
  if (k < 0.7) return storeNodeDelta(p, { scope: 'part', part: 'arch', node: ['outer.apex', 'inner.apex', 'inner.join'][Math.floor(rand() * 3)] }, { dx: rand() * 0.1 - 0.05, dy: rand() * 0.1 - 0.05 });
  if (k < 0.85) return storeLetterOffset(p, ['m', 'r', 'c'][Math.floor(rand() * 3)], 'traits.tension', Math.round(rand() * 100) / 1000);
  return storeSideOffset(p, rand() < 0.5 ? 'class' : 'letter', ['n', 'o', 'e'][Math.floor(rand() * 3)], rand() < 0.5 ? 'left' : 'right', Math.round(rand() * 20 - 10));
}

describe('history', () => {
  it('undoes 200 steps back to a byte-identical project, and redoes them', () => {
    const start = setValue(defaultProject(), 'weight.stem', 90);
    const bytes = serializeProject(start);
    let h = createHistory(start);
    const rand = rng(11);
    for (let i = 0; i < 200; i++) h = push(h, edit(h.present, rand));
    const end = serializeProject(h.present);
    expect(end).not.toBe(bytes);
    for (let i = 0; i < 200; i++) h = undo(h);
    expect(serializeProject(h.present)).toBe(bytes);
    expect(canUndo(h)).toBe(false);
    for (let i = 0; i < 200; i++) h = redo(h);
    expect(serializeProject(h.present)).toBe(end);
    expect(canRedo(h)).toBe(false);
  });

  it('has no limit', () => {
    let h = createHistory(defaultProject());
    for (let i = 0; i < 5000; i++) h = push(h, setValue(h.present, 'weight.stem', 40 + (i % 160)));
    let n = 0;
    while (canUndo(h)) {
      h = undo(h);
      n++;
    }
    expect(n).toBe(5000);
    expect(h.present).toEqual(defaultProject());
  });

  it('makes one step of a gesture: a drag or a scrub is undone in one go', () => {
    let h = createHistory(defaultProject());
    h = push(h, setValue(h.present, 'weight.stem', 90)); // a separate step
    for (let w = 91; w <= 120; w++) h = push(h, setValue(h.present, 'weight.stem', w), w > 91); // one scrub
    expect(h.present.weight.stem).toBe(120);
    h = undo(h);
    expect(h.present.weight.stem).toBe(90);
    h = undo(h);
    expect(h.present).toEqual(defaultProject());
  });

  it('forgets the redo branch when a new change is made after undoing', () => {
    let h = createHistory(defaultProject());
    h = push(h, setValue(h.present, 'weight.stem', 90));
    h = push(h, setValue(h.present, 'weight.stem', 100));
    h = undo(h);
    h = push(h, setValue(h.present, 'weight.contrast', 0.5));
    expect(canRedo(h)).toBe(false);
    expect(h.present.weight).toEqual({ stem: 90, contrast: 0.5 });
  });

  it('ignores a change that changes nothing', () => {
    let h = createHistory(defaultProject());
    h = push(h, h.present);
    h = push(h, setValue(h.present, 'weight.stem', 84)); // the default: stores nothing
    expect(canUndo(h)).toBe(false);
  });

  it('survives a save and a load, so undo persists with the project', () => {
    let h = createHistory(defaultProject());
    const rand = rng(3);
    for (let i = 0; i < 50; i++) h = push(h, edit(h.present, rand));
    for (let i = 0; i < 10; i++) h = undo(h);
    const back = parseHistory(serializeHistory(h))!;
    expect(serializeProject(back.present)).toBe(serializeProject(h.present));
    expect(back.past.length).toBe(h.past.length); // fewer than 40 when a random edit changed nothing
    expect(back.future.length).toBe(10);
    let a = back, b = h;
    for (let i = 0; i < h.past.length; i++) {
      a = undo(a);
      b = undo(b);
      expect(serializeProject(a.present)).toBe(serializeProject(b.present));
    }
    expect(parseHistory('not json')).toBeNull();
    expect(parseHistory('{"past":[1]}')).toBeNull();
  });
});
