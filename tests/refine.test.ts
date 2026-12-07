// Done when (phase 4): a node dragged on the n arch moves h, m, r, u. Changing stem
// weight afterwards keeps the edit. Alt-drag on m changes only m. (Undo is in
// tests/history.test.ts and, on screen, tests/app-refine.test.ts.)
//
// A drag stores a delta in the part's own frame, normalised to the part's width and
// height (PLAN.md, "Hand refinement"). Here the deltas are stored directly, the way
// the editor stores them.

import { describe, expect, it } from 'vitest';
import { buildModel, LETTERS, type Model, type PartInstance } from '../src/core/assemble.ts';
import { defaultProject, storeNodeDelta, resetPartShape, resetLetter, storeLetterOffset, storeSideOffset, type Project } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { toSvgPath, translate, type Pt } from '../src/core/geometry.ts';
import { checkLetter, checkPart } from './part-checks.ts';

const shape = (m: Model, l: string) => toSvgPath(translate(m.byName[l].contours, -m.byName[l].lsb, 0));
const parts = (m: Model, l: string, type: string) => m.byName[l].parts.filter((p) => p.type === type);
const node = (p: PartInstance, name: string): Pt => p.shape.edges.flatMap((e) => e.nodes).find((n) => n.name === name)!.at;
const handle = (p: PartInstance, name: string, which: 'in' | 'out'): Pt => p.shape.edges.flatMap((e) => e.nodes).find((n) => n.name === name)![which]!;
/**
 * A point of a part relative to one of its nodes that no edit here touches. Spacing
 * places each letter again after an edit (its white changed), and the u is turned
 * about the middle of its black, so absolute positions move too.
 */
const rel = (p: PartInstance, q: Pt, ref = 'inner.join'): Pt => {
  const r = node(p, ref);
  return { x: q.x - r.x, y: q.y - r.y };
};

const base = buildModel(defaultProject());
/** The n arch's apex, pushed right by 5% of the arch's width and up by 2% of its height. */
const apexEdit = (p: Project = defaultProject()) => storeNodeDelta(p, { scope: 'part', part: 'arch', node: 'outer.apex' }, { dx: 0.05, dy: 0.02 });

describe('a drag in part scope', () => {
  const edited = buildModel(apexEdit());

  it('is stored once, on the part, in the part\'s frame', () => {
    expect(apexEdit().parts.arch!.nodes).toEqual({ 'outer.apex': { dx: 0.05, dy: 0.02 } });
  });

  it('moves the node by its share of the part\'s width and height', () => {
    const [a] = parts(edited, 'n', 'arch'), [b] = parts(base, 'n', 'arch');
    expect(rel(a, node(a, 'outer.apex')).x - rel(b, node(b, 'outer.apex')).x).toBeCloseTo(0.05 * a.frame.w, 6);
    expect(rel(a, node(a, 'outer.apex')).y - rel(b, node(b, 'outer.apex')).y).toBeCloseTo(0.02 * a.frame.h, 6);
    // The node carries its handles with it.
    expect(rel(a, handle(a, 'outer.apex', 'in')).x - rel(b, handle(b, 'outer.apex', 'in')).x).toBeCloseTo(0.05 * a.frame.w, 6);
  });

  it('moves the same node in h, m, r and u, and in nothing else', () => {
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(shape(edited, l), l).not.toBe(shape(base, l));
    for (const l of ['o', 'e', 'c']) expect(shape(edited, l), l).toBe(shape(base, l));
    for (const l of ['h', 'm', 'r']) {
      for (const [i, a] of parts(edited, l, 'arch').entries()) {
        const b = parts(base, l, 'arch')[i];
        expect(rel(a, node(a, 'outer.apex')).x - rel(b, node(b, 'outer.apex')).x, `${l} arch ${i + 1}`).toBeCloseTo(0.05 * a.frame.w, 6);
      }
    }
    // The u is the n turned over: the apex moves left and down on the page.
    const [ua] = parts(edited, 'u', 'arch'), [ub] = parts(base, 'u', 'arch');
    expect(rel(ua, node(ua, 'outer.apex')).x - rel(ub, node(ub, 'outer.apex')).x).toBeCloseTo(-0.05 * ua.frame.w, 6);
    expect(rel(ua, node(ua, 'outer.apex')).y - rel(ub, node(ub, 'outer.apex')).y).toBeCloseTo(-0.02 * ua.frame.h, 6);
  });

  it('marks the node as edited in every letter that has it', () => {
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(parts(edited, l, 'arch')[0].edited['outer.apex'], l).toBe('part');
  });
});

describe('a later change to the stem weight', () => {
  it('keeps the edit: the node is still its share of the new frame away from where it would be', () => {
    for (const stem of [40, 120, 200]) {
      const withEdit = buildModel(setValue(apexEdit(), 'weight.stem', stem));
      const without = buildModel(setValue(defaultProject(), 'weight.stem', stem));
      for (const l of ['n', 'h', 'm', 'r', 'u']) {
        const [a] = parts(withEdit, l, 'arch'), [b] = parts(without, l, 'arch');
        const flip = l === 'u' ? -1 : 1;
        expect(rel(a, node(a, 'outer.apex')).x - rel(b, node(b, 'outer.apex')).x, `${l} at stem ${stem}`).toBeCloseTo(flip * 0.05 * a.frame.w, 6);
      }
    }
  });

  it('keeps every letter sound with a moderate edit, from stem 40 to 200', () => {
    for (let stem = 40; stem <= 200; stem += 20) {
      const m = buildModel(setValue(apexEdit(), 'weight.stem', stem));
      for (const l of m.letters) {
        expect(checkLetter(l)).toEqual([]);
        for (const p of l.parts) expect(checkPart(p.shape), `${l.name} ${p.key} at stem ${stem}`).toEqual([]);
      }
    }
  });

  it('marks an edit made far from the current frame', () => {
    const p = storeNodeDelta(defaultProject(), { scope: 'part', part: 'arch', node: 'outer.apex' }, { dx: 0.05, dy: 0.02, w: 448, h: 510 });
    expect(parts(buildModel(p), 'n', 'arch')[0].far).toEqual([]);
    expect(parts(buildModel(setValue(p, 'proportion.counterWidth', 500)), 'n', 'arch')[0].far).toEqual(['outer.apex']);
  });
});

describe('a drag in letter scope (Alt)', () => {
  // Alt-drag on the second arch of the m.
  const p = storeNodeDelta(defaultProject(), { scope: 'letter', letter: 'm', key: 'arch2', node: 'inner.apex' }, { dx: -0.04, dy: -0.05 });
  const m = buildModel(p);

  it('is stored on the letter, keyed by the part instance', () => {
    expect(p.letters.m.nodes).toEqual({ 'arch2.inner.apex': { dx: -0.04, dy: -0.05 } });
    expect(p.parts).toEqual({});
  });

  it('changes only the m, and only the part it was made on', () => {
    for (const l of LETTERS) if (l !== 'm') expect(shape(m, l), l).toBe(shape(base, l));
    expect(shape(m, 'm')).not.toBe(shape(base, 'm'));
    const [a1, a2] = parts(m, 'm', 'arch'), [b1, b2] = parts(base, 'm', 'arch');
    expect(node(a1, 'inner.apex')).toEqual(node(b1, 'inner.apex'));
    expect(node(a2, 'inner.apex').y - node(b2, 'inner.apex').y).toBeCloseTo(-0.05 * a2.frame.h, 6);
    expect(a2.edited['inner.apex']).toBe('letter');
  });

  it('adds to a part edit on the same node', () => {
    const both = storeNodeDelta(storeNodeDelta(defaultProject(), { scope: 'part', part: 'arch', node: 'inner.apex' }, { dx: 0, dy: 0.02 }), { scope: 'letter', letter: 'm', key: 'arch2', node: 'inner.apex' }, { dx: 0, dy: -0.05 });
    const [a] = parts(buildModel(both), 'm', 'arch').slice(1), [b] = parts(base, 'm', 'arch').slice(1);
    expect(node(a, 'inner.apex').y - node(b, 'inner.apex').y).toBeCloseTo(-0.03 * a.frame.h, 6);
    expect(a.edited['inner.apex']).toBe('both');
  });
});

describe('handles', () => {
  it('move on their own, leaving the node where it is', () => {
    const p = storeNodeDelta(defaultProject(), { scope: 'part', part: 'round', node: 'outer.top.out' }, { dx: -0.03, dy: 0 });
    const [a] = parts(buildModel(p), 'o', 'round'), [b] = parts(base, 'o', 'round');
    const r = (x: PartInstance, q: Pt) => rel(x, q, 'outer.left');
    expect(r(a, node(a, 'outer.top'))).toEqual(r(b, node(b, 'outer.top')));
    expect(r(a, handle(a, 'outer.top', 'out')).x - r(b, handle(b, 'outer.top', 'out')).x).toBeCloseTo(-0.03 * a.frame.w, 6);
    expect(r(a, handle(a, 'outer.top', 'in'))).toEqual(r(b, handle(b, 'outer.top', 'in')));
  });

  it('reach the clipped letters through the part: a round edit reaches c and e', () => {
    const p = storeNodeDelta(defaultProject(), { scope: 'part', part: 'round', node: 'outer.left' }, { dx: -0.02, dy: 0 });
    const m = buildModel(p);
    for (const l of ['o', 'c', 'e']) expect(shape(m, l), l).not.toBe(shape(base, l));
  });

  it('are offered only where they belong to the part, not where a cut made them', () => {
    const r = base.byName.r.parts.find((x) => x.type === 'arch')!;
    expect(r.editable).toContain('outer.apex');
    expect(r.editable).not.toContain('outer.terminal');
    expect(r.editable).not.toContain('outer.tail'); // hidden inside the stem
    const n = base.byName.n.parts.find((x) => x.type === 'arch')!;
    expect(n.editable).toContain('outer.apex.out');
    expect(r.editable).not.toContain('outer.apex.out'); // a cut part's handles follow the cut
  });
});

describe('reset', () => {
  it('removes one node edit, a whole part, or everything a letter carries', () => {
    let p = apexEdit();
    p = storeNodeDelta(p, { scope: 'part', part: 'arch', node: 'inner.join' }, { dx: 0.01, dy: 0 });
    p = storeNodeDelta(p, { scope: 'letter', letter: 'm', key: 'arch', node: 'outer.apex' }, { dx: 0.01, dy: 0 });
    p = storeLetterOffset(p, 'm', 'arch.width', -40);
    p = storeSideOffset(p, 'letter', 'm', 'left', 3);
    expect(storeNodeDelta(p, { scope: 'part', part: 'arch', node: 'inner.join' }, undefined).parts.arch!.nodes).toEqual({ 'outer.apex': { dx: 0.05, dy: 0.02 } });
    expect(resetPartShape(p, 'arch').parts.arch).toBeUndefined();
    expect(resetLetter(p, 'm').letters.m).toBeUndefined();
    expect(resetPartShape(resetLetter(p, 'm'), 'arch')).toEqual(defaultProject());
  });
});
