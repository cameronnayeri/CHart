// Phase 10, in the core: what the letter editor is built on.
//
// Done when:
//   a whole part moved in a letter moves only that part, only in that letter, and
//     survives a change of weight; the Light and Bold stay compatible with the Regular
//   several nodes and parts move together as one change
//   a point dragged near a metric line or another node's x lands on it exactly
//   the handles of a smooth node stay in line
//   a sketch, locked and hidden layers and the reference font are kept apart from the
//     project: no outline, spacing or exported byte changes with them
//
// The gestures themselves are checked on screen in tests/app-editor.test.ts.

import { describe, expect, it } from 'vitest';
import { parse } from 'opentype.js';
import { buildModel, toFontSource, type Model, type PartInstance } from '../src/core/assemble.ts';
import {
  defaultProject, sanitizeProject, serializeProject, storeEdits, storeNodeDelta, storePartMove, resetLetter, countChanges, type Project,
} from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { bounds, toSvgPath, translate, pt } from '../src/core/geometry.ts';
import { masterProject, storeMasterEdit } from '../src/core/masters.ts';
import { compatibility, masterSources } from '../src/core/variable.ts';
import { buildOtf } from '../src/core/otf.ts';
import {
  boxOf, constrainAngle, constrainAxis, edgeAt, emptySelection, findNode, isSmooth, moveEdits, movingPoints, nodeAt, nodeId, nodesInBox,
  oppositeHandle, outlinePairs, partAt, selectionBox, startMove,
} from '../src/core/editing.ts';
import { letterTargets, metricTargets, ownNodeTargets, snapMove } from '../src/core/snap.ts';
import {
  addStroke, clearSketch, defaultAids, eraseAt, eraseStrokes, isHidden, isLocked, readAids, referenceFileName, sanitizeAids, serializeAids,
  setLayerFlag, simplify, sketchOf,
} from '../src/core/aids.ts';
import { readReference, referenceScale, referenceShape } from '../src/core/reference.ts';
import { checkLetter } from './part-checks.ts';
import { nodeEngine } from './helpers.ts';

/** A letter's outline from the left edge of its black, so spacing does not show. */
const shape = (m: Model, l: string) => toSvgPath(translate(m.byName[l].contours, -m.byName[l].lsb, 0));
const part = (m: Model, l: string, key: string): PartInstance => m.byName[l].parts.find((p) => p.key === key)!;
/** A part's box in the letter's own frame, which spacing does not move. */
const own = (m: Model, l: string, key: string) => {
  const b = boxOf(part(m, l, key)), s = m.byName[l].shift;
  return { x0: b.x0 - s, x1: b.x1 - s, y0: b.y0, y1: b.y1 };
};

const base = buildModel(defaultProject());

describe('a whole part moved in one letter', () => {
  const moved = storePartMove(defaultProject(), 'n', 'arch', { dx: 30, dy: -12 });
  const m = buildModel(moved);

  it('is stored on the letter, by part instance, in font units', () => {
    expect(moved.letters.n).toEqual({ moves: { arch: { dx: 30, dy: -12 } } });
    expect(part(m, 'n', 'arch').moved).toEqual({ dx: 30, dy: -12 });
  });

  it('moves that part and leaves the letter\'s other parts where they were', () => {
    const a = own(m, 'n', 'arch'), b = own(base, 'n', 'arch');
    expect(a.x0 - b.x0).toBeCloseTo(30, 6);
    expect(a.x1 - b.x1).toBeCloseTo(30, 6);
    expect(a.y1 - b.y1).toBeCloseTo(-12, 6);
    expect(own(m, 'n', 'stem')).toEqual(own(base, 'n', 'stem'));
  });

  it('does not carry what was built from the part: the n arch stays when its stem moves', () => {
    const s = buildModel(storePartMove(defaultProject(), 'n', 'stem', { dx: -40, dy: 0 }));
    expect(own(s, 'n', 'stem').x0 - own(base, 'n', 'stem').x0).toBeCloseTo(-40, 6);
    expect(own(s, 'n', 'arch')).toEqual(own(base, 'n', 'arch'));
  });

  it('changes no other letter', () => {
    for (const l of base.letters.map((x) => x.name)) {
      if (l === 'n') expect(shape(m, l)).not.toBe(shape(base, l));
      else expect(shape(m, l), l).toBe(shape(base, l));
    }
  });

  it('reaches a letter that is turned over, on the page as it was dragged', () => {
    // The u is the n turned 180 degrees: its parts run backwards, a move does not.
    const u = buildModel(storePartMove(defaultProject(), 'u', 'arch', { dx: 25, dy: 10 }));
    const a = own(u, 'u', 'arch'), b = own(base, 'u', 'arch');
    // Its own frame starts at the letter's left edge, which the move may have pushed out.
    const stemShift = own(u, 'u', 'stem').x0 - own(base, 'u', 'stem').x0;
    expect(a.x0 - b.x0 - stemShift).toBeCloseTo(25, 6);
    expect(a.y0 - b.y0).toBeCloseTo(10, 6);
  });

  it('stays the same distance when the weight changes afterwards', () => {
    for (const stem of [40, 120, 200]) {
      const plain = buildModel(setValue(defaultProject(), 'weight.stem', stem));
      const heavy = buildModel(setValue(moved, 'weight.stem', stem));
      expect(own(heavy, 'n', 'arch').x1 - own(plain, 'n', 'arch').x1, `stem ${stem}`).toBeCloseTo(30, 6);
      expect(own(heavy, 'n', 'arch').y1 - own(plain, 'n', 'arch').y1, `stem ${stem}`).toBeCloseTo(-12, 6);
    }
  });

  it('keeps the letter sound, and spaced on itself', () => {
    expect(checkLetter(m.byName.n)).toEqual([]);
    expect(m.byName.n.sides.left.measuredOn).toBe('n');
    expect(m.byName.n.sides.right.measuredOn).toBe('n');
    // The white beside the n is measured again, so the advance follows the wider letter.
    expect(m.byName.n.advance).toBeGreaterThan(base.byName.n.advance);
  });

  it('is put back by a zero move, and by reset letter', () => {
    expect(serializeProject(storePartMove(moved, 'n', 'arch', { dx: 0, dy: 0 }))).toBe(serializeProject(defaultProject()));
    expect(serializeProject(storePartMove(moved, 'n', 'arch', undefined))).toBe(serializeProject(defaultProject()));
    expect(serializeProject(resetLetter(moved, 'n'))).toBe(serializeProject(defaultProject()));
  });

  it('is read back from a file, counted as a change, and dropped when it is not a move', () => {
    expect(sanitizeProject(JSON.parse(serializeProject(moved)))).toEqual(moved);
    expect(countChanges(moved)).toBe(1);
    const bad = { ...defaultProject(), letters: { n: { moves: { arch: { dx: 'far', dy: 2 }, stem: { dx: 0, dy: 0 }, dot: 4 } } } };
    expect(sanitizeProject(bad).letters).toEqual({});
  });

  it('reaches accented letters through their base', () => {
    const acc = buildModel(moved);
    expect(shape(acc, 'ñ')).not.toBe(shape(base, 'ñ'));
    expect(shape(acc, 'é')).toBe(shape(base, 'é'));
  });

  it('is in the exported font and nowhere else', async () => {
    const engine = await nodeEngine();
    const read = (p: Project) => parse(buildOtf(toFontSource(buildModel(p)), engine));
    const a = read(defaultProject()), b = read(moved);
    // The outline from the left edge of its black: a letter that shares a side with the n
    // is spaced on the next letter of its class once the n has a shape of its own (phase 5),
    // which can move it a few units along.
    const outline = (f: ReturnType<typeof read>, c: string) => {
      const g = f.charToGlyph(c), x = g.getBoundingBox().x1;
      return g.path.commands.map((k) => [k.type, k.x1 === undefined ? '' : k.x1 - x, k.y1 ?? '', k.x2 === undefined ? '' : k.x2 - x, k.y2 ?? '', k.x === undefined ? '' : k.x - x, k.y ?? ''].join(' ')).join('|');
    };
    expect(outline(b, 'n')).not.toBe(outline(a, 'n'));
    for (const c of ['h', 'm', 'u', 'o', 'H']) expect(outline(b, c), c).toBe(outline(a, c));
  });
});

describe('a moved part in the Light and the Bold', () => {
  const moved = storePartMove(defaultProject(), 'n', 'arch', { dx: 30, dy: -12 });

  it('is inherited by both masters', () => {
    for (const id of ['light', 'bold'] as const) {
      const p = masterProject(moved, id);
      expect(p.letters.n.moves, id).toEqual({ arch: { dx: 30, dy: -12 } });
      expect(part(buildModel(p), 'n', 'arch').moved, id).toEqual({ dx: 30, dy: -12 });
    }
  });

  it('can be the Bold\'s own, and is saved with it', () => {
    const bold = storePartMove(masterProject(moved, 'bold'), 'n', 'arch', { dx: 44, dy: -12 });
    const p = storeMasterEdit(moved, 'bold', bold);
    expect(masterProject(p, 'bold').letters.n.moves).toEqual({ arch: { dx: 44, dy: -12 } });
    expect(masterProject(p, 'regular').letters.n.moves).toEqual({ arch: { dx: 30, dy: -12 } });
    expect(masterProject(p, 'light').letters.n.moves).toEqual({ arch: { dx: 30, dy: -12 } });
    expect(sanitizeProject(JSON.parse(serializeProject(p)))).toEqual(p);
  });

  it('leaves the three masters compatible, so the variable font still builds', () => {
    expect(compatibility(masterSources(moved))).toEqual([]);
  });
});

describe('one gesture, several things', () => {
  it('stores node edits and part moves together, each where it belongs', () => {
    const p = storeEdits(defaultProject(), [
      { kind: 'node', target: { scope: 'letter', letter: 'n', key: 'arch', node: 'outer.apex' }, delta: { dx: 0.05, dy: 0.02 } },
      { kind: 'node', target: { scope: 'part', part: 'stem', node: 'outer.topLeft' }, delta: { dx: -0.1, dy: 0 } },
      { kind: 'move', letter: 'n', key: 'stem', move: { dx: 4, dy: 0 } },
    ]);
    expect(p.letters.n).toEqual({ nodes: { 'arch.outer.apex': { dx: 0.05, dy: 0.02 } }, moves: { stem: { dx: 4, dy: 0 } } });
    expect(p.parts.stem!.nodes).toEqual({ 'outer.topLeft': { dx: -0.1, dy: 0 } });
  });

  it('is the same as storing them one at a time, and nothing at all when empty', () => {
    const one = storePartMove(storeNodeDelta(defaultProject(), { scope: 'letter', letter: 'm', key: 'arch2', node: 'inner.apex' }, { dx: 0, dy: 0.1 }), 'm', 'arch', { dx: 1, dy: 2 });
    const both = storeEdits(defaultProject(), [
      { kind: 'node', target: { scope: 'letter', letter: 'm', key: 'arch2', node: 'inner.apex' }, delta: { dx: 0, dy: 0.1 } },
      { kind: 'move', letter: 'm', key: 'arch', move: { dx: 1, dy: 2 } },
    ]);
    expect(serializeProject(both)).toBe(serializeProject(one));
    const p = defaultProject();
    expect(storeEdits(p, [])).toBe(p);
  });
});

describe('what is under the pointer', () => {
  const n = base.byName.n;
  const arch = part(base, 'n', 'arch'), stem = part(base, 'n', 'stem');
  const apex = findNode(arch, 'outer.apex')!;

  it('finds a node within reach, and a handle on its own', () => {
    expect(nodeAt(n, pt(apex.at.x + 3, apex.at.y - 2), { reach: 6 })).toMatchObject({ part: { key: 'arch' }, node: { name: 'outer.apex' }, which: 'at' });
    expect(nodeAt(n, pt(apex.out!.x + 1, apex.out!.y), { reach: 6 })).toMatchObject({ node: { name: 'outer.apex' }, which: 'out' });
    expect(nodeAt(n, pt(apex.out!.x + 1, apex.out!.y), { reach: 6, handles: false })).toBeNull();
    expect(nodeAt(n, pt(apex.at.x + 40, apex.at.y + 40), { reach: 6 })).toBeNull();
    expect(nodeAt(n, apex.at, { reach: 6, skip: (p) => p.key === 'arch' })).toBeNull();
  });

  it('finds the edge between two nodes: the stem\'s left side', () => {
    const b = boxOf(stem);
    const hit = edgeAt(n, pt(b.x0 + 2, (b.y0 + b.y1) / 2), { reach: 5 })!;
    expect(hit.part.key).toBe('stem');
    expect(new Set([hit.a.at.x, hit.b.at.x])).toEqual(new Set([b.x0]));
    expect(edgeAt(n, pt(b.x0 - 30, (b.y0 + b.y1) / 2), { reach: 5 })).toBeNull();
  });

  it('follows an outline all the way round, once', () => {
    for (const p of n.parts) {
      const pairs = outlinePairs(p);
      const nodes = p.shape.edges.flatMap((e) => e.nodes);
      expect(pairs.length, p.key).toBe(nodes.length);
      for (const node of nodes) expect(pairs.filter(([a]) => a === node).length, `${p.key}.${node.name}`).toBe(1);
    }
  });

  it('finds the part whose black holds a point: the top one where two overlap', () => {
    const b = boxOf(stem);
    expect(partAt(n, pt((b.x0 + b.x1) / 2, 40))!.key).toBe('stem');
    const a = boxOf(arch);
    expect(partAt(n, pt(a.x1 - 10, 40))!.key).toBe('arch');
    expect(partAt(n, pt((b.x1 + a.x1) / 2 - 20, 40))).toBeNull(); // the counter
    // Where the arch leaves the stem the two overlap: the arch is drawn later, so it is on top.
    const join = findNode(arch, 'inner.join')!.at;
    expect(partAt(n, pt(join.x - 4, join.y))!.key).toBe('arch');
    expect(partAt(n, pt(join.x - 4, join.y), (p) => p.key === 'arch')!.key).toBe('stem');
  });

  it('gathers the nodes in a marquee, whichever corner it was drawn from', () => {
    const b = boxOf(stem);
    const top = nodesInBox(n, pt(b.x1 + 4, b.y1 + 4), pt(b.x0 - 4, b.y1 - 4));
    expect(top.filter((id) => id.startsWith('stem|')).sort()).toEqual([nodeId('stem', 'outer.topLeft'), nodeId('stem', 'outer.topRight')].sort());
    expect(nodesInBox(n, pt(b.x0 - 4, b.y1 - 4), pt(b.x1 + 4, b.y1 + 4)).sort()).toEqual(top.sort());
    expect(nodesInBox(n, pt(b.x0 - 4, b.y1 - 4), pt(b.x1 + 4, b.y1 + 4), (p) => p.key === 'stem').some((id) => id.startsWith('stem|'))).toBe(false);
  });
});

describe('moving a selection', () => {
  const n = base.byName.n;

  it('moves every selected node by the same distance on the page, in this letter only', () => {
    const sel = emptySelection();
    sel.nodes.add(nodeId('arch', 'outer.apex'));
    sel.nodes.add(nodeId('stem', 'outer.topLeft'));
    const start = startMove(defaultProject(), n, sel, 'letter');
    expect(movingPoints(start)).toHaveLength(2);
    const p = storeEdits(defaultProject(), moveEdits(n, start, pt(12, -7), 'letter'));
    expect(Object.keys(p.letters.n.nodes!).sort()).toEqual(['arch.outer.apex', 'stem.outer.topLeft']);
    expect(p.parts).toEqual({});
    const m = buildModel(p);
    for (const [key, name] of [['arch', 'outer.apex'], ['stem', 'outer.topLeft']] as const) {
      const a = findNode(part(m, 'n', key), name)!.at, b = findNode(part(base, 'n', key), name)!.at;
      // A hand edit is stored to six places as a share of the part, so to about a thousandth of a unit.
      expect(a.x - m.byName.n.shift - (b.x - n.shift), name).toBeCloseTo(12, 2);
      expect(a.y - b.y, name).toBeCloseTo(-7, 2);
    }
    for (const l of ['h', 'm', 'r', 'u']) expect(shape(m, l), l).toBe(shape(base, l));
  });

  it('in shared scope stores the edit on the part, once for both arches of the m', () => {
    const mm = base.byName.m;
    const sel = emptySelection();
    sel.nodes.add(nodeId('arch', 'outer.apex'));
    sel.nodes.add(nodeId('arch2', 'outer.apex'));
    const edits = moveEdits(mm, startMove(defaultProject(), mm, sel, 'part'), pt(10, 0), 'part');
    expect(edits).toHaveLength(1);
    const p = storeEdits(defaultProject(), edits);
    expect(Object.keys(p.parts.arch!.nodes)).toEqual(['outer.apex']);
    expect(p.letters).toEqual({});
    const m = buildModel(p);
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(shape(m, l), l).not.toBe(shape(base, l));
  });

  it('moves a part selected whole as a part, and leaves its nodes to it', () => {
    const sel = emptySelection();
    sel.parts.add('stem');
    sel.nodes.add(nodeId('stem', 'outer.topLeft'));
    const start = startMove(defaultProject(), n, sel, 'part');
    expect(start.nodes).toHaveLength(0);
    // Where a part sits belongs to the letter, whatever the scope.
    expect(moveEdits(n, start, pt(5, 6), 'part')).toEqual([{ kind: 'move', letter: 'n', key: 'stem', move: { dx: 5, dy: 6 } }]);
  });

  it('starts from what is stored, so a second drag adds to the first', () => {
    const first = storeEdits(defaultProject(), [{ kind: 'move', letter: 'n', key: 'stem', move: { dx: 5, dy: 6 } }]);
    const sel = emptySelection();
    sel.parts.add('stem');
    const m = buildModel(first);
    const p = storeEdits(first, moveEdits(m.byName.n, startMove(first, m.byName.n, sel, 'letter'), pt(1, 1), 'letter'));
    expect(p.letters.n.moves).toEqual({ stem: { dx: 6, dy: 7 } });
  });

  it('leaves out locked parts and nodes that cannot be dragged', () => {
    const c = base.byName.c;
    const round = part(base, 'c', 'round');
    const cut = round.shape.edges.flatMap((e) => e.nodes).find((x) => !x.hidden && !round.editable.includes(x.name))!;
    const sel = emptySelection();
    sel.nodes.add(nodeId('round', cut.name));
    expect(startMove(defaultProject(), c, sel, 'letter').nodes).toHaveLength(0);
    const all = emptySelection();
    all.parts.add('stem');
    all.nodes.add(nodeId('arch', 'outer.apex'));
    const start = startMove(defaultProject(), n, all, 'letter', (p) => p.key === 'stem');
    expect(start.parts).toHaveLength(0);
    expect(start.nodes).toHaveLength(1);
  });

  it('measures the box around what is selected', () => {
    const sel = emptySelection();
    expect(selectionBox(n, sel)).toBeNull();
    sel.parts.add('stem');
    expect(selectionBox(n, sel)).toEqual(boxOf(part(base, 'n', 'stem')));
    sel.nodes.add(nodeId('arch', 'outer.apex'));
    const apex = findNode(part(base, 'n', 'arch'), 'outer.apex')!.at;
    expect(selectionBox(n, sel)!.x1).toBeCloseTo(apex.x, 6);
  });
});

describe('snapping', () => {
  const metrics = base.metrics;

  it('lands a point on a metric line it comes within reach of, exactly', () => {
    const r = snapMove([pt(100, 480)], pt(3, 17), metricTargets(metrics), 5);
    expect(r.d).toEqual(pt(3, metrics.xHeight - 480));
    expect(r.guides).toEqual([{ axis: 'y', value: metrics.xHeight, from: -Infinity, to: Infinity, label: 'x-height' }]);
  });

  it('leaves a movement alone when nothing is within reach', () => {
    const r = snapMove([pt(100, 300)], pt(3, 17), metricTargets(metrics), 5);
    expect(r.d).toEqual(pt(3, 17));
    expect(r.guides).toEqual([]);
  });

  it('settles each axis on its own: the x-height and another node\'s x in one drag', () => {
    const targets = [...metricTargets(metrics), { axis: 'x' as const, value: 250, kind: 'node' as const, label: 'stem.outer.topRight', at: pt(250, 90) }];
    const r = snapMove([pt(240, 495)], pt(8, 3), targets, 5);
    expect(r.d).toEqual(pt(10, 5));
    expect(r.guides.map((g) => g.label).sort()).toEqual(['stem.outer.topRight', 'x-height']);
    // The guide runs from the node it met to the point that met it.
    const g = r.guides.find((x) => x.axis === 'x')!;
    expect([g.from, g.to]).toEqual([90, 500]);
  });

  it('takes the nearest line, and the metric line when two are as near', () => {
    const near = snapMove([pt(0, 0)], pt(0, 0), [{ axis: 'x', value: 4, kind: 'node', label: 'far', at: pt(4, 0) }, { axis: 'x', value: -2, kind: 'node', label: 'near', at: pt(-2, 0) }], 5);
    expect(near.d.x).toBe(-2);
    const tie = snapMove([pt(0, 497)], pt(0, 0), [{ axis: 'y', value: 494, kind: 'node', label: 'node', at: pt(9, 494) }, { axis: 'y', value: 500, kind: 'metric', label: 'x-height' }], 5);
    expect(tie.d.y).toBe(3);
  });

  it('lines up any one of several moving points, and moves them all alike', () => {
    const r = snapMove([pt(0, 0), pt(100, 0), pt(50, 30)], pt(1, 0), [{ axis: 'x', value: 103, kind: 'node', label: 'a', at: pt(103, 200) }], 5);
    expect(r.d).toEqual(pt(3, 0));
  });

  it('offers the nodes that stay and the middles of parts that stay, in the letter\'s own frame', () => {
    const n = base.byName.n;
    const moving = (p: PartInstance, node: string) => p.key === 'arch' && node === 'outer.apex';
    const t = letterTargets(n, metrics, { movingNode: moving });
    expect(t.some((x) => x.label === 'arch.outer.apex')).toBe(false);
    expect(t.some((x) => x.label === 'arch.inner.apex')).toBe(true);
    const topLeft = findNode(part(base, 'n', 'stem'), 'outer.topLeft')!.at;
    expect(t.find((x) => x.label === 'stem.outer.topLeft' && x.axis === 'x')!.value).toBeCloseTo(topLeft.x - n.shift, 9);
    // The stem stays whole, so its middle is offered; the arch has a node on the move, so its middle is not.
    expect(t.some((x) => x.label === 'middle of stem')).toBe(true);
    expect(t.some((x) => x.label === 'middle of arch')).toBe(false);
    expect(letterTargets(n, metrics, { movingPart: (p) => p.key === 'stem' }).some((x) => x.label.startsWith('stem'))).toBe(false);
    expect(letterTargets(n, metrics, { skip: (p) => p.key === 'stem' }).some((x) => x.label.startsWith('stem'))).toBe(false);
  });

  it('lines a handle up with its own node, ahead of a node that happens to be as near', () => {
    const at = pt(200, 500);
    const r = snapMove([pt(260, 496)], pt(0, 0), [...ownNodeTargets(at, 'arch.outer.apex'), { axis: 'y', value: 492, kind: 'node', label: 'other', at: pt(0, 492) }], 5);
    expect(r.d.y).toBe(4);
    expect(r.guides[0].label).toBe('arch.outer.apex');
  });
});

describe('handles', () => {
  it('knows a smooth node from a corner', () => {
    expect(isSmooth({ name: 'a', at: pt(0, 0), in: pt(-10, 0), out: pt(30, 0) })).toBe(true);
    expect(isSmooth({ name: 'a', at: pt(0, 0), in: pt(-10, 0), out: pt(30, 0.5) })).toBe(true);
    expect(isSmooth({ name: 'a', at: pt(0, 0), in: pt(-10, 0), out: pt(0, 30) })).toBe(false);
    expect(isSmooth({ name: 'a', at: pt(0, 0), in: pt(10, 0), out: pt(30, 0) })).toBe(false); // both on one side: a cusp
    expect(isSmooth({ name: 'a', at: pt(0, 0), out: pt(30, 0) })).toBe(false);
    const apex = findNode(part(base, 'n', 'arch'), 'outer.apex')!;
    expect(isSmooth(apex)).toBe(true);
  });

  it('keeps the other handle opposite the moved one, at its own length', () => {
    const o = oppositeHandle(pt(0, 0), pt(30, 40), pt(-10, 0));
    expect(o.x).toBeCloseTo(-6, 9);
    expect(o.y).toBeCloseTo(-8, 9);
    expect(isSmooth({ name: 'a', at: pt(0, 0), in: o, out: pt(30, 40) })).toBe(true);
    expect(oppositeHandle(pt(0, 0), pt(0, 0), pt(-10, 0))).toEqual(pt(-10, 0));
  });

  it('holds a movement to one axis, and a handle to 45 degrees', () => {
    expect(constrainAxis(pt(10, 3))).toEqual(pt(10, 0));
    expect(constrainAxis(pt(-2, 9))).toEqual(pt(0, 9));
    const h = constrainAngle(pt(100, 100), pt(150, 104));
    expect(h.y).toBeCloseTo(100, 9);
    expect(h.x).toBeCloseTo(100 + Math.hypot(50, 4), 9);
    const d = constrainAngle(pt(0, 0), pt(30, 26));
    expect(d.x).toBeCloseTo(d.y, 9);
  });
});

describe('the sketch layer', () => {
  const line = (x0: number, y0: number, x1: number, y1: number, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]).flat();

  it('keeps a stroke with fewer points and the same line', () => {
    expect(simplify(line(0, 0, 100, 50))).toEqual([0, 0, 100, 50]);
    const corner = simplify([...line(0, 0, 100, 0), ...line(100, 0, 100, 80)]);
    expect(corner).toEqual([0, 0, 100, 0, 100, 80]);
    const arc = Array.from({ length: 91 }, (_, i) => [100 * Math.cos((i * Math.PI) / 180), 100 * Math.sin((i * Math.PI) / 180)]).flat();
    const kept = simplify(arc);
    expect(kept.length).toBeLessThan(arc.length / 3);
    for (let i = 0; i < kept.length; i += 2) expect(Math.abs(Math.hypot(kept[i], kept[i + 1]) - 100)).toBeLessThan(0.2);
  });

  it('adds strokes to one letter, and clears them', () => {
    let a = addStroke(defaultAids(), 'n', { size: 6, pts: line(0, 0, 100, 50) });
    a = addStroke(a, 'n', { size: 12, pts: [5, 5] });
    expect(sketchOf(a, 'n')).toEqual([{ size: 6, pts: [0, 0, 100, 50] }, { size: 12, pts: [5, 5, 5, 5] }]);
    expect(sketchOf(a, 'o')).toEqual([]);
    expect(clearSketch(a, 'n').letters).toEqual({});
    expect(clearSketch(a, 'o')).toBe(a);
  });

  it('rubs out the middle of a stroke and keeps its two ends', () => {
    const strokes = [{ size: 2, pts: [0, 0, 100, 0] }, { size: 2, pts: [0, 50, 100, 50] }];
    const out = eraseStrokes(strokes, 50, 0, 9);
    expect(out).toEqual([{ size: 2, pts: [0, 0, 40, 0] }, { size: 2, pts: [60, 0, 100, 0] }, { size: 2, pts: [0, 50, 100, 50] }]);
    expect(eraseStrokes(strokes, 50, 200, 9)).toBe(strokes);
    // An end inside the circle is cut back to where the stroke leaves it.
    expect(eraseStrokes([{ size: 2, pts: [0, 0, 50, 0, 100, 0] }], 0, 0, 19)).toEqual([{ size: 2, pts: [20, 0, 50, 0, 100, 0] }]);
    // A stroke wholly inside is gone.
    expect(eraseStrokes([{ size: 2, pts: [0, 0, 4, 0] }], 2, 0, 10)).toEqual([]);
    const a = addStroke(defaultAids(), 'n', { size: 2, pts: [0, 0, 100, 0] });
    expect(sketchOf(eraseAt(a, 'n', 50, 0, 9), 'n')).toHaveLength(2);
    expect(eraseAt(a, 'n', 50, 300, 9)).toBe(a);
  });

  it('locks and hides layers by letter, and says so', () => {
    let a = setLayerFlag(defaultAids(), 'n', 'stem', 'locked', true);
    a = setLayerFlag(a, 'n', 'arch', 'hidden', true);
    expect(isLocked(a, 'n', 'stem')).toBe(true);
    expect(isLocked(a, 'm', 'stem')).toBe(false);
    expect(isHidden(a, 'n', 'arch')).toBe(true);
    expect(setLayerFlag(a, 'n', 'stem', 'locked', true)).toBe(a);
    a = setLayerFlag(setLayerFlag(a, 'n', 'stem', 'locked', false), 'n', 'arch', 'hidden', false);
    expect(a.letters).toEqual({});
  });

  it('reads back what it wrote, byte for byte, and drops what it does not know', () => {
    let a = addStroke(defaultAids(), 'n', { size: 6, pts: line(0, 0, 100, 50) });
    a = setLayerFlag(a, 'n', 'stem', 'locked', true);
    a = { ...a, reference: { file: 'reference/Some Font.otf', name: 'Some Font', show: true, fit: 'cap' } };
    expect(readAids(serializeAids(a))).toEqual(a);
    expect(serializeAids(readAids(serializeAids(a)))).toBe(serializeAids(a));
    expect(readAids('not json')).toEqual(defaultAids());
    const odd = sanitizeAids({
      letters: { n: { sketch: [{ size: 6, pts: [1, 2, 3] }, { pts: [1, 2, 3, 4] }, 7], locked: ['stem', 'stem', 4], hidden: 'arch' } },
      sketch: { show: 'yes', size: 5000 },
      reference: { file: '../../etc/passwd', show: true },
    });
    expect(odd.letters.n).toEqual({ sketch: [{ size: 6, pts: [1, 2, 3, 4] }], locked: ['stem'] });
    expect(odd.sketch).toEqual({ show: true, size: 200 });
    expect(odd.reference).toBeUndefined();
    expect(referenceFileName('My Font: Bold/Italic.otf')).toBe('reference/My Font_ Bold_Italic.otf');
    expect(sanitizeAids({ reference: { file: referenceFileName('../x.otf') } }).reference!.file).toBe('reference/_x.otf');
  });

  it('is no part of the font: the model and the exported bytes do not know it exists', async () => {
    // The aids live in their own file. Nothing that builds the font takes them: buildModel
    // and toFontSource are given the project alone, and the project has no place for them.
    const p = storeNodeDelta(defaultProject(), { scope: 'letter', letter: 'n', key: 'arch', node: 'outer.apex' }, { dx: 0.05, dy: 0 });
    const withAids = { ...p, sketch: [{ size: 6, pts: [0, 0, 9, 9] }], aids: defaultAids(), letters: { ...p.letters, o: { sketch: [{ size: 6, pts: [0, 0, 9, 9] }], locked: ['round'], hidden: ['round'] } } };
    expect(serializeProject(sanitizeProject(withAids))).toBe(serializeProject(p));
    const engine = await nodeEngine();
    const bytes = (q: Project) => Buffer.from(buildOtf(toFontSource(buildModel(q)), engine)).toString('base64');
    expect(bytes(sanitizeProject(withAids))).toBe(bytes(p));
  });
});

describe('a reference font', () => {
  it('reads a font, measures its x and H, and gives a glyph as contours', async () => {
    const engine = await nodeEngine();
    // Any font will do: this one is the default font as the app exports it.
    const model = buildModel(defaultProject());
    const otf = buildOtf(toFontSource(model), engine);
    const ref = readReference(otf);
    expect(ref.upm).toBe(1000);
    expect(ref.name).toContain('Untitled');
    expect(ref.xHeight).toBeCloseTo(model.metrics.xHeight, 0);
    expect(ref.capHeight).toBeCloseTo(model.metrics.capHeight, 0);
    const n = ref.glyph('n')!;
    expect(n.advance).toBe(model.byName.n.advance);
    const b = bounds(n.contours), ours = bounds(model.byName.n.contours);
    expect(b.xMin).toBeCloseTo(ours.xMin, 0);
    expect(b.xMax).toBeCloseTo(ours.xMax, 0);
    expect(b.yMax).toBeCloseTo(ours.yMax, 0);
    expect(ref.glyph('一')).toBeNull();
  });

  it('fits it by x-height, by cap height or unit for unit, with the left edges of the black together', async () => {
    const engine = await nodeEngine();
    const tall = setValue(setValue(defaultProject(), 'metrics.xHeight', 400), 'metrics.capHeight', 800);
    const ref = readReference(buildOtf(toFontSource(buildModel(tall)), engine));
    const ours = { upm: 1000, xHeight: 500, capHeight: 700 };
    expect(referenceScale(ref, ours, 'x')).toBeCloseTo(500 / ref.xHeight, 9);
    expect(referenceScale(ref, ours, 'cap')).toBeCloseTo(700 / ref.capHeight, 9);
    expect(referenceScale(ref, ours, 'em')).toBe(1);
    const x = referenceShape(ref, 'x', ours, 'x', 37)!;
    const b = bounds(x.contours);
    expect(b.xMin).toBeCloseTo(37, 6);
    expect(b.yMax).toBeCloseTo(500, 6);
    expect(bounds(referenceShape(ref, 'H', ours, 'cap', 0)!.contours).yMax).toBeCloseTo(700, 6);
    expect(referenceShape(ref, '一', ours, 'x', 0)).toBeNull();
  });

  it('refuses a file that is not a font', () => {
    expect(() => readReference(new TextEncoder().encode('not a font at all').buffer as ArrayBuffer)).toThrow();
  });
});
