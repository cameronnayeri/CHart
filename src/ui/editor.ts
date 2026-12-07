// The editor: the selected letter, large, with metric lines, nodes and handles.
//
// Phase 4: nodes and handles can be dragged (PLAN.md, "Hand refinement"). A drag stores
// how far the node moved as a share of the part's width and height, so the edit survives
// later changes to the parameters. Edited nodes are orange; an edit made when the part
// was much larger or smaller gets a ring.
//
// Phase 10: the editor proper.
//   Each part of the letter is a layer: it can be selected, locked or hidden (layers.ts).
//   Click a node, an edge (its two nodes) or a whole part. Shift-click adds or removes.
//   A drag on empty ground draws a marquee. A drag on anything selected moves all of it;
//   arrow keys nudge it. A whole part moves in this letter only, and nothing follows it.
//   A drag edits this letter only, unless the scope is set to the shared part.
//   The two handles of a smooth node stay in line; Alt breaks them. Shift holds a
//   movement to one axis, and a handle to 45 degrees.
//   What moves snaps to metric lines, to nodes that stay and to the middles of parts,
//   with a guide through the two. Ctrl or Cmd leaves snapping off for one drag.
//   The view zooms and pans. Until it is, it fits the letter as it always has.
//   A pencil and an eraser draw on a sketch layer that is no part of the letter, and a
//   reference font can sit behind it (core/aids.ts, core/reference.ts).
//
// The view, snapping and the sketch are held in the letter's own frame (Letter.shift):
// spacing places a letter again after every edit, and in that frame nothing but what
// was dragged moves.
//
// M mirrors the letter to show its asymmetry (no editing while mirrored). The status
// line names what is under the cursor and measures it: the node, the part, or the
// width of the black or white run at that height.

import { type Pt, type Shape, pt, translate } from '../core/geometry.ts';
import type { Letter, PartInstance } from '../core/assemble.ts';
import { scanRows } from '../core/spacing.ts';
import { PART_INFO, type PNode } from '../core/parts/index.ts';
import { overlayFor } from '../core/recipes.ts';
import type { ShapeEdit } from '../core/project.ts';
import { ACCENTED } from '../core/accents.ts';
import {
  type EdgeHit, type EditScope, type MoveStart, type Selection, type Target,
  boxOf, constrainAngle, constrainAxis, edgeAt, edgePoints, emptySelection, findNode, isEditable, isSmooth, moveEdits, movedDelta, movingPoints,
  nodeAt, nodeId, nodeTargetOf, nodesInBox, oppositeHandle, partAt, selectionBox, selectionSize, splitNodeId, startMove, storedDelta, targetName,
} from '../core/editing.ts';
import { type SnapGuide, letterTargets, ownNodeTargets, snapMove } from '../core/snap.ts';
import { type Aids, type Stroke, addStroke, eraseAt, isHidden, isLocked, sketchOf } from '../core/aids.ts';
import { type ReferenceFont, referenceShape } from '../core/reference.ts';
import { colours, css, hLine, prepare, shadeDeepWhite, shapePath, snap, vLine } from './draw.ts';
import type { State } from './state.ts';

export type Tool = 'select' | 'pencil' | 'eraser';

export interface EditorActions {
  status(text: string): void;
  /** Store what a gesture changed: hand edits and part moves, together. */
  edit(edits: ShapeEdit[]): void;
  begin(): void;
  end(): void;
  /** The drawing aids: sketches, locked and hidden layers, the reference font's settings. */
  aids(): Aids;
  /** Change the aids. `new` is one step of undo, `same` joins the step before it (a gesture), `none` is a setting and is not undone. */
  setAids(next: Aids, step: 'new' | 'same' | 'none'): void;
  /** The reference font, once it has been read. */
  reference(): ReferenceFont | null;
  /** The selection, the tool, the scope, snapping or the zoom changed: the bar and the layer list follow. */
  changed(): void;
}

/** Font units to canvas pixels, in the letter's own frame. */
interface ViewBox {
  k: number;
  ox: number;
  oy: number;
}

/** Pixels the pointer may be from a node, a handle or an edge and still take it. */
const NODE_REACH = 6, EDGE_REACH = 5, SNAP_REACH = 6, ERASER_RADIUS = 10;
/** How far the view zooms, as a multiple of the fitted size. */
const ZOOM_MIN = 0.2, ZOOM_MAX = 60;

type Gesture =
  | { kind: 'move'; sx: number; sy: number; start: MoveStart | null; shift0: number; moved: boolean; collapse: (() => void) | null; grab: Target | null; refine: boolean }
  | { kind: 'handle'; sx: number; sy: number; target: Target; moved: boolean; startAt: Pt; nodeAt: Pt; other: { which: 'in' | 'out'; at: Pt } | null; shift0: number }
  | { kind: 'marquee'; sx: number; sy: number; from: Pt; to: Pt; base: Selection; moved: boolean }
  | { kind: 'pan'; sx: number; sy: number; from: ViewBox; moved: boolean }
  | { kind: 'pencil'; pts: number[] }
  | { kind: 'eraser'; first: boolean };

export function createEditor(canvas: HTMLCanvasElement, getState: () => State, actions: EditorActions) {
  let hover: { part: PartInstance | null; target: Target | null; edge: EdgeHit | null; at: Pt | null } = { part: null, target: null, edge: null, at: null };
  let gesture: Gesture | null = null;
  let sel: Selection = emptySelection();
  let tool: Tool = 'select';
  let scope: EditScope = 'letter';
  let snapping = true;
  /** The view once it has been zoomed or panned. Null: it fits the letter. */
  let manual: ViewBox | null = null;
  /** The view held still while something is dragged. */
  let frozen: ViewBox | null = null;
  let guides: SnapGuide[] = [];
  let spaceDown = false, spacePanned = false;
  let lastLetter = '';
  /** A layer row the pointer is over (layers.ts). */
  let hoverLayer: string | null = null;

  const letterNow = () => getState().model.byName[getState().selected];

  /** Letters stacked by the overlay view: the selected one first. */
  const stacked = () => {
    const { model, selected } = getState();
    return overlayFor(selected, (l) => !!model.byName[l]);
  };

  /**
   * The view that fits the letter: descender to ascender with room for labels, as from
   * phase 1. It is worked out when the letter, the canvas or anything outside the editor
   * changes, and kept while the editor's own edits are made, so the letter does not
   * slide under the pointer as its advance changes.
   */
  let fitKept: { key: string; v: ViewBox } | null = null;
  /** True while a change the editor itself made is being drawn. */
  let ownEdit = false;
  const fitView = (): ViewBox => {
    const { model, view } = getState();
    const letter = letterNow();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const top = Math.max(model.metrics.ascender, model.metrics.xHeight + model.metrics.overshoot) + 60;
    const bottom = Math.min(model.metrics.descender, -model.metrics.overshoot) - 60;
    const key = [letter.name, w, h, top, bottom, view.overlay].join('|');
    if (fitKept?.key === key) return fitKept.v;
    const widest = view.overlay ? Math.max(...stacked().map((l) => model.byName[l].advance)) : letter.advance;
    const left = -160, right = widest + 160;
    const k = Math.min(w / (right - left), h / (top - bottom));
    fitKept = { key, v: { k, ox: (w - (right + left) * k) / 2 + letter.shift * k, oy: (h + (top + bottom) * k) / 2 } };
    return fitKept.v;
  };
  /** Store edits the editor made: the fitted view stays where it is. */
  const commit = (edits: ShapeEdit[]) => {
    ownEdit = true;
    try {
      actions.edit(edits);
    } finally {
      ownEdit = false;
    }
  };
  const viewBox = (): ViewBox => frozen ?? manual ?? fitView();

  const layout = () => {
    const { view } = getState();
    const letter = letterNow();
    const v = viewBox();
    // Mirrored: the letter flipped within its own advance.
    const fx = (x: number) => (view.mirror ? letter.advance - x : x);
    return {
      letter, scale: v.k, v,
      /** Glyph coordinates to the canvas. */
      toScreen: (p: Pt) => pt(v.ox + (fx(p.x) - letter.shift) * v.k, v.oy - p.y * v.k),
      toFont: (x: number, y: number) => pt(fx((x - v.ox) / v.k + letter.shift), (v.oy - y) / v.k),
      /** The letter's own frame to the canvas, and back. */
      ownToScreen: (p: Pt) => pt(v.ox + p.x * v.k, v.oy - p.y * v.k),
      toOwn: (x: number, y: number) => pt((x - v.ox) / v.k, (v.oy - y) / v.k),
    };
  };

  // ---------- layers: what can be touched ----------

  const locked = (p: PartInstance) => isLocked(actions.aids(), getState().selected, p.key);
  const hidden = (p: PartInstance) => isHidden(actions.aids(), getState().selected, p.key);
  /** An accented letter is its base and its marks: those are edited, not this. */
  const composed = () => !!ACCENTED[getState().selected];
  /** Parts the pointer passes through. */
  const untouchable = (p: PartInstance) => composed() || locked(p) || hidden(p);
  const editing = () => {
    const { view } = getState();
    return !view.mirror && !view.white && !view.filled;
  };

  // ---------- drawing ----------

  const draw = () => {
    const { model, view } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const guideColour = css('--guide') || c.changed;
    const { letter, toScreen, ownToScreen, scale } = layout();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.font = c.font;
    const m = model.metrics;
    const x0 = toScreen(pt(0, 0)).x, x1 = toScreen(pt(letter.advance, 0)).x;
    const xl = Math.min(x0, x1), xr = Math.max(x0, x1);
    const yBase = toScreen(pt(0, 0)).y, yX = toScreen(pt(0, m.xHeight)).y;
    const aids = actions.aids();
    const shownParts = letter.parts.filter((p) => !hidden(p));
    const anyHidden = shownParts.length !== letter.parts.length;
    /** The black on screen: the letter, or what is left of it when layers are hidden. */
    const black = (): Shape => {
      if (!anyHidden) return letter.contours;
      const comps = (letter.components ?? []).flatMap((k) => translate(model.byName[k.name].contours, k.dx, k.dy));
      return [...shownParts.flatMap((p) => p.shape.contours), ...comps];
    };

    if (view.white) {
      // The white of the letter as solid shapes: counter and side spaces, between the
      // baseline and the x-height, with the letter cut out of it.
      // White deeper than the spacing depth is shaded: the engine does not count it.
      ctx.fillStyle = c.fg;
      ctx.fillRect(xl, yX, xr - xl, yBase - yX);
      for (const side of ['left', 'right'] as const) shadeDeepWhite(ctx, letter.sides[side].measure, 0, toScreen, m.xHeight, c.muted);
      ctx.fillStyle = c.bg;
      ctx.fill(shapePath(letter.contours, toScreen), 'nonzero');
    }

    if (view.guides) {
      const lines: [string, number][] = [
        ['ascender', m.ascender], ['x-height', m.xHeight], ['baseline', 0], ['descender', m.descender],
      ];
      ctx.strokeStyle = c.line;
      ctx.fillStyle = c.muted;
      ctx.textBaseline = 'bottom';
      for (const [label, y] of lines) {
        const sy = toScreen(pt(0, y)).y;
        hLine(ctx, sy, 0, w);
        ctx.fillText(`${label} ${Math.round(y)}`, 8, snap(sy) - 2);
      }
      vLine(ctx, xl, 0, h);
      vLine(ctx, xr, 0, h);
      // Spacing numbers sit on the descender line, clear of overshoots and handles.
      const yLabel = snap(toScreen(pt(0, m.descender)).y) - 2;
      ctx.fillText(`advance ${Math.round(letter.advance)}${view.mirror ? '  ·  mirrored' : ''}`, snap(xr) + 6, yLabel);
      ctx.textAlign = 'right';
      ctx.fillText(`left ${Math.round(letter.lsb)}  right ${Math.round(letter.rsb)}`, snap(xr) - 6, yLabel);
      ctx.textAlign = 'left';
    }

    if (view.overlay && !view.white) {
      // Related letters at their own spacing, from the same origin, as 1 px outlines.
      ctx.strokeStyle = c.changed;
      for (const other of stacked().slice(1)) ctx.stroke(shapePath(model.byName[other].contours, toScreen));
    }

    if (view.white) return;
    if (view.filled) {
      ctx.fillStyle = c.fg;
      ctx.fill(shapePath(letter.contours, toScreen), 'nonzero');
      return;
    }

    ctx.fillStyle = c.fill;
    ctx.fill(shapePath(black(), toScreen), 'nonzero');

    // The reference font, over the letter's grey so both can be seen where they differ.
    const ref = actions.reference();
    if (ref && aids.reference?.show && letter.unicode !== undefined && !view.mirror) {
      const shape = referenceShape(ref, String.fromCodePoint(letter.unicode), { upm: m.upm, xHeight: m.xHeight, capHeight: m.capHeight }, aids.reference.fit, letter.lsb);
      if (shape) {
        const path = shapePath(shape.contours, toScreen);
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = c.fg;
        ctx.fill(path, 'nonzero');
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = c.muted;
        ctx.stroke(path);
        ctx.restore();
      }
    }

    // The sketch: pencil strokes over the letter, under its outline and nodes.
    if (aids.sketch.show && !view.mirror) {
      const strokes: Stroke[] = [...sketchOf(aids, letter.name)];
      if (gesture?.kind === 'pencil') strokes.push({ size: aids.sketch.size, pts: gesture.pts });
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = c.fg;
      ctx.fillStyle = c.fg;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of strokes) {
        ctx.lineWidth = Math.max(1, s.size * scale);
        ctx.beginPath();
        for (let i = 0; i < s.pts.length; i += 2) {
          const q = ownToScreen(pt(s.pts[i], s.pts[i + 1]));
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 1;
    }

    // Each part on its own, so the overlap between parts is visible. A locked part is grey.
    for (const part of shownParts) {
      const lit = part === hover.part || part.key === hoverLayer || sel.parts.has(part.key);
      ctx.strokeStyle = lit ? c.select : locked(part) ? c.muted : c.fg;
      ctx.stroke(shapePath(part.shape.contours, toScreen));
    }
    // The edge under the pointer: a click takes its two nodes.
    if (hover.edge && !hover.target && tool === 'select' && !gesture) {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 2;
      ctx.beginPath();
      edgePoints(hover.edge.a, hover.edge.b, 24).forEach((p, i) => {
        const q = toScreen(p);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    // A part selected whole: the box around it.
    for (const part of shownParts) {
      if (!sel.parts.has(part.key)) continue;
      const b = boxOf(part);
      const a = toScreen(pt(b.x0, b.y1)), z = toScreen(pt(b.x1, b.y0));
      ctx.strokeStyle = c.select;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(snap(Math.min(a.x, z.x)) - 4, snap(Math.min(a.y, z.y)) - 4, Math.abs(z.x - a.x) + 8, Math.abs(z.y - a.y) + 8);
      ctx.setLineDash([]);
    }

    // Handles, then nodes on top. Edited ones are orange; nodes a cut made are hollow.
    // A locked part shows its outline only.
    const open = shownParts.filter((p) => !locked(p));
    const visible = (part: PartInstance) => part.shape.edges.flatMap((e) => e.nodes.filter((n) => !n.hidden));
    const isHover = (part: PartInstance, n: PNode, which: Target['which']) =>
      hover.target?.part.key === part.key && hover.target.node.name === n.name && hover.target.which === which;
    const picked = (part: PartInstance, n: PNode) => sel.nodes.has(nodeId(part.key, n.name));
    const pickedHandle = (part: PartInstance, n: PNode, which: 'in' | 'out') => sel.handle?.key === part.key && sel.handle.node === n.name && sel.handle.which === which;
    for (const part of open) {
      for (const n of visible(part)) {
        const at = toScreen(n.at);
        for (const which of ['in', 'out'] as const) {
          const handle = n[which];
          if (!handle) continue;
          const s = toScreen(handle);
          const edited = part.edited[`${n.name}.${which}`];
          ctx.strokeStyle = c.muted;
          ctx.beginPath();
          ctx.moveTo(at.x, at.y);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
          ctx.fillStyle = isHover(part, n, which) || pickedHandle(part, n, which) ? c.select : c.bg;
          ctx.fillRect(Math.round(s.x) - 2, Math.round(s.y) - 2, 5, 5);
          ctx.strokeStyle = edited ? c.changed : c.muted;
          ctx.strokeRect(Math.round(s.x) - 1.5, Math.round(s.y) - 1.5, 4, 4);
        }
      }
    }
    for (const part of open) {
      for (const n of visible(part)) {
        const s = toScreen(n.at);
        const own = part.editable.includes(n.name);
        const on = picked(part, n);
        ctx.fillStyle = isHover(part, n, 'at') || on ? c.select : part.edited[n.name] ? c.changed : c.fg;
        if (own) ctx.fillRect(Math.round(s.x) - 3, Math.round(s.y) - 3, 6, 6);
        else {
          ctx.strokeStyle = ctx.fillStyle;
          ctx.strokeRect(Math.round(s.x) - 2.5, Math.round(s.y) - 2.5, 5, 5);
        }
        if (on) {
          ctx.strokeStyle = c.select;
          ctx.strokeRect(Math.round(s.x) - 5.5, Math.round(s.y) - 5.5, 11, 11);
        }
        if (part.far.includes(n.name)) {
          ctx.strokeStyle = c.changed;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Snapping guides: a line through what moved and what it met.
    if (guides.length) {
      ctx.strokeStyle = guideColour;
      ctx.fillStyle = guideColour;
      ctx.textBaseline = 'bottom';
      for (const g of guides) {
        if (g.axis === 'y') {
          const y = ownToScreen(pt(0, g.value)).y;
          const a = Number.isFinite(g.from) ? ownToScreen(pt(g.from, 0)).x - 8 : 0, b = Number.isFinite(g.to) ? ownToScreen(pt(g.to, 0)).x + 8 : w;
          hLine(ctx, y, a, b);
          // At the right end, clear of the metric line's own label on the left.
          ctx.textAlign = 'right';
          ctx.fillText(g.label, Math.min(w - 8, Math.max(a, b)) - 4, snap(y) - 2);
          ctx.textAlign = 'left';
        } else {
          const x = ownToScreen(pt(g.value, 0)).x;
          const a = Number.isFinite(g.to) ? ownToScreen(pt(0, g.to)).y - 8 : 0, b = Number.isFinite(g.from) ? ownToScreen(pt(0, g.from)).y + 8 : h;
          vLine(ctx, x, a, b);
          ctx.fillText(g.label, snap(x) + 4, Math.max(14, Math.min(a, b) + 14));
        }
      }
    }

    if (gesture?.kind === 'marquee' && gesture.moved) {
      const a = toScreen(gesture.from), b = toScreen(gesture.to);
      ctx.strokeStyle = c.select;
      ctx.strokeRect(snap(Math.min(a.x, b.x)), snap(Math.min(a.y, b.y)), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = c.select;
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.restore();
    }

    // The eraser's reach.
    if (tool === 'eraser' && hover.at && editing()) {
      const s = toScreen(hover.at);
      ctx.strokeStyle = c.muted;
      ctx.beginPath();
      ctx.arc(s.x, s.y, ERASER_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  const fmt = (n: number) => String(Math.round(n * 10) / 10);

  /** Width of the black or white run under a point, at its height. */
  const runAt = (letter: Letter, p: Pt): string => {
    const r = scanRows(letter.contours, [p.y])[0];
    if (!r.length) return '';
    if (p.x < r[0]) return `left space ${fmt(r[0])} to the ink`;
    if (p.x >= r[r.length - 1]) return `right space ${fmt(letter.advance - r[r.length - 1])} to the advance`;
    for (let i = 0; i + 1 < r.length; i++) {
      if (p.x >= r[i] && p.x < r[i + 1]) return `${i % 2 === 0 ? 'stroke' : 'white'} ${fmt(r[i + 1] - r[i])} at y ${Math.round(p.y)}`;
    }
    return '';
  };

  const scopeWords = () => (scope === 'letter' ? `${getState().selected} only` : 'every letter using the part');

  const status = () => {
    const { view } = getState();
    const letter = letterNow();
    const prefix = `${view.overlay ? `overlay ${stacked().join(' ')}  ·  ` : ''}${view.mirror ? 'mirrored  ·  ' : ''}`;
    const say = (t: string) => actions.status(prefix + t);
    if (gesture?.kind === 'move' && gesture.moved && guides.length) return say(`snapped to ${guides.map((g) => g.label).join(' and ')}  ·  Ctrl or Cmd leaves snapping off`);
    if (!hover.at) {
      const n = selectionSize(sel);
      const picked = n ? `  ·  ${describeSelection()}` : '';
      const how = tool === 'select'
        ? composed()
          ? `made of ${ACCENTED[letter.name].base} and its mark: edit those`
          : `drag a point, an edge or a shape: ${scopeWords()}  ·  Shift-click adds  ·  arrows nudge`
        : tool === 'pencil' ? 'pencil: draw on the sketch layer, which is no part of the letter' : 'eraser: rub out the sketch';
      say(`${letter.name}  ·  width ${fmt(letter.width)}  ·  advance ${fmt(letter.advance)}${picked}  ·  ${how}  ·  V select  ·  P pencil  ·  E eraser  ·  W white  ·  O overlay  ·  M mirror  ·  B snapshot  ·  Space filled  ·  G guides  ·  R rhythm`);
      return;
    }
    const where = `x ${Math.round(hover.at.x)}  y ${Math.round(hover.at.y)}`;
    if (tool !== 'select') return say(`${tool === 'pencil' ? 'pencil' : 'eraser'}  ·  ${sketchOf(actions.aids(), letter.name).length} stroke${sketchOf(actions.aids(), letter.name).length === 1 ? '' : 's'} on ${letter.name}  ·  ${where}`);
    const t = hover.target;
    if (t) {
      const name = targetName(t);
      const p = t.which === 'at' ? t.node.at : t.node[t.which]!;
      const edit = t.part.edited[name];
      const note = !isEditable(t)
        ? t.part.shape.variant ? '  ·  set by the cut' : '  ·  not editable'
        : edit ? `  ·  edited (${edit === 'both' ? 'part and letter' : edit})${t.part.far.includes(t.node.name) ? ', made at a very different size' : ''}` : '';
      say(`${t.part.type}.${name}  ${fmt(p.x - letter.lsb)}, ${fmt(p.y)}${note}  ·  a drag edits ${scopeWords()}  ·  ${where}`);
    } else if (hover.part) {
      const info = PART_INFO[hover.part.type];
      const moved = hover.part.moved ? `  ·  moved ${fmt(hover.part.moved.dx)}, ${fmt(hover.part.moved.dy)} in ${letter.name}` : '';
      say(`${hover.part.type}  ·  ${hover.part.measure}  ·  ${runAt(letter, hover.at)}${moved}  ·  designed on ${info.designedOn}, inherited by ${info.inheritedBy}`);
    } else {
      const run = runAt(letter, hover.at);
      say(run ? `${run}  ·  ${where}` : where);
    }
  };

  /** What is selected, in words. */
  const describeSelection = (): string => {
    const bits: string[] = [];
    if (sel.parts.size) bits.push(sel.parts.size === 1 ? `${[...sel.parts][0]} selected` : `${sel.parts.size} shapes selected`);
    if (sel.nodes.size) bits.push(`${sel.nodes.size} point${sel.nodes.size === 1 ? '' : 's'} selected`);
    if (sel.handle) bits.push(`${sel.handle.node}.${sel.handle.which} selected`);
    return bits.join(', ');
  };

  // ---------- selection ----------

  const setSelection = (next: Selection) => {
    sel = next;
    actions.changed();
  };
  const cloneSel = (s: Selection): Selection => ({ nodes: new Set(s.nodes), parts: new Set(s.parts), handle: s.handle });
  const only = (change: (s: Selection) => void): Selection => {
    const s = emptySelection();
    change(s);
    return s;
  };

  /** Keep only what still exists and can still be touched, after the letter changed or a layer was locked. */
  const prune = () => {
    const letter = letterNow();
    const parts = new Map(letter.parts.map((p) => [p.key, p]));
    const ok = (key: string) => {
      const p = parts.get(key);
      return !!p && !untouchable(p);
    };
    const next = emptySelection();
    for (const id of sel.nodes) {
      const { key, node } = splitNodeId(id);
      if (ok(key) && parts.get(key)!.editable.includes(node)) next.nodes.add(id);
    }
    for (const key of sel.parts) if (ok(key)) next.parts.add(key);
    if (sel.handle && ok(sel.handle.key) && parts.get(sel.handle.key)!.editable.includes(`${sel.handle.node}.${sel.handle.which}`)) next.handle = sel.handle;
    if (selectionSize(next) !== selectionSize(sel)) sel = next;
  };

  // ---------- pointer ----------

  const pointer = (e: PointerEvent | MouseEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return layout().toFont(e.clientX - r.left, e.clientY - r.top);
  };

  /** What a click at a point takes: a node or handle that can be dragged, an edge, a part. */
  const hitAt = (f: Pt): { target: Target | null; edge: EdgeHit | null; part: PartInstance | null } => {
    const { letter, scale } = layout();
    const o = { skip: untouchable };
    const raw = nodeAt(letter, f, { ...o, reach: NODE_REACH / scale });
    const target = raw && isEditable(raw) ? raw : null;
    let edge: EdgeHit | null = null;
    if (!target) {
      const e = edgeAt(letter, f, { ...o, reach: EDGE_REACH / scale });
      if (e && (e.part.editable.includes(e.a.name) || e.part.editable.includes(e.b.name))) edge = e;
    }
    const part = target?.part ?? edge?.part ?? partAt(letter, f, untouchable);
    return { target, edge, part };
  };

  const setCursor = () => {
    const { view } = getState();
    if (gesture?.kind === 'pan') canvas.style.cursor = 'grabbing';
    else if (spaceDown) canvas.style.cursor = 'grab';
    else if (tool !== 'select') canvas.style.cursor = editing() ? 'crosshair' : '';
    else {
      const over = !!hover.target && isEditable(hover.target) && !untouchable(hover.target.part);
      const grab = over || (!!hover.edge && !hover.target) || (!!hover.part && !untouchable(hover.part) && sel.parts.has(hover.part.key));
      canvas.style.cursor = grab && !view.mirror ? 'move' : '';
    }
  };

  /** Refresh what is under the pointer. */
  const hoverAt = (f: Pt) => {
    const { letter, scale } = layout();
    hover = { at: f, target: null, edge: null, part: null };
    if (tool === 'select') {
      // Hidden layers are not there to be pointed at; locked ones can still be read.
      const seen = (p: PartInstance) => hidden(p);
      if (editing()) {
        hover.target = nodeAt(letter, f, { reach: NODE_REACH / scale, skip: (p) => seen(p) || locked(p) });
        if (!hover.target) hover.edge = hitAt(f).edge;
      }
      // Later parts are drawn on top, so they win where two overlap.
      hover.part = hover.target?.part ?? hover.edge?.part ?? partAt(letter, f, seen);
    }
  };

  const beginPan = (e: PointerEvent) => {
    gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, from: { ...viewBox() }, moved: false };
    canvas.setPointerCapture(e.pointerId);
    setCursor();
    e.preventDefault();
  };

  canvas.addEventListener('pointerdown', (e) => {
    // Clicking the letter leaves any field being typed in, so the view keys work again.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (e.button === 1 || (e.button === 0 && spaceDown)) return beginPan(e);
    if (e.button !== 0 || !editing()) return;
    const f = pointer(e);
    const { letter, toOwn } = layout();
    const r = canvas.getBoundingClientRect();
    if (tool === 'pencil') {
      const q = toOwn(e.clientX - r.left, e.clientY - r.top);
      gesture = { kind: 'pencil', pts: [q.x, q.y] };
      frozen = { ...viewBox() };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      draw();
      return;
    }
    if (tool === 'eraser') {
      gesture = { kind: 'eraser', first: true };
      frozen = { ...viewBox() };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      erase(e);
      return;
    }
    const hit = hitAt(f);
    const base = { sx: e.clientX, sy: e.clientY, moved: false };
    if (hit.target && hit.target.which !== 'at') {
      // A handle is dragged on its own.
      const t = hit.target;
      const which = t.which as 'in' | 'out';
      const otherWhich = which === 'in' ? 'out' : 'in';
      const otherAt = t.node[otherWhich];
      const smooth = isSmooth(t.node) && !!otherAt && t.part.editable.includes(`${t.node.name}.${otherWhich}`);
      setSelection(only((s) => (s.handle = { key: t.part.key, node: t.node.name, which })));
      gesture = { kind: 'handle', ...base, target: t, startAt: t.node[which]!, nodeAt: t.node.at, other: smooth ? { which: otherWhich, at: otherAt! } : null, shift0: letter.shift };
    } else if (hit.target || hit.edge || hit.part) {
      let collapse: (() => void) | null = null;
      let drag = true;
      if (hit.target || hit.edge) {
        const part = (hit.target?.part ?? hit.edge!.part);
        const names = hit.target ? [hit.target.node.name] : [hit.edge!.a.name, hit.edge!.b.name].filter((n) => part.editable.includes(n));
        const ids = names.map((n) => nodeId(part.key, n));
        // A node of a part that is selected whole counts as selected: a drag on it moves the part.
        const all = ids.every((id) => sel.nodes.has(id)) || sel.parts.has(part.key);
        const exactly = !sel.parts.size && !sel.handle && sel.nodes.size === ids.length && ids.every((id) => sel.nodes.has(id));
        if (e.shiftKey) {
          const next = cloneSel(sel);
          next.handle = null;
          for (const id of ids) {
            if (all) next.nodes.delete(id);
            else next.nodes.add(id);
          }
          setSelection(next);
          drag = !all;
        } else if (!all) setSelection(only((s) => ids.forEach((id) => s.nodes.add(id))));
        else if (!exactly) collapse = () => setSelection(only((s) => ids.forEach((id) => s.nodes.add(id))));
      } else {
        const key = hit.part!.key;
        const had = sel.parts.has(key);
        if (e.shiftKey) {
          const next = cloneSel(sel);
          next.handle = null;
          if (had) next.parts.delete(key);
          else next.parts.add(key);
          setSelection(next);
          drag = !had;
        } else if (!had) setSelection(only((s) => s.parts.add(key)));
        else if (selectionSize(sel) > 1) collapse = () => setSelection(only((s) => s.parts.add(key)));
      }
      if (!drag) {
        draw();
        status();
        return;
      }
      gesture = { kind: 'move', ...base, start: null, shift0: letter.shift, collapse, grab: hit.target, refine: true };
    } else {
      // Empty ground: a marquee. Shift keeps what was selected.
      const kept = e.shiftKey ? cloneSel(sel) : emptySelection();
      kept.handle = null;
      if (!e.shiftKey && selectionSize(sel)) setSelection(emptySelection());
      gesture = { kind: 'marquee', ...base, from: f, to: f, base: kept };
    }
    frozen = { ...viewBox() };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
    draw();
    status();
  });

  /**
   * Move what a movement carries by `d` from where it started, then see that it got there.
   * A part built from another follows it (an arch leaves its stem where the stem's foot
   * is), so when nodes of both are moved together the second is carried twice, or not at
   * all. What is left over is measured on the rebuilt letter and put right, so every
   * point that was dragged ends where the drag put it. Returns false when a correction
   * did not help (a cut part, whose end the cut decides): the caller stops asking.
   */
  const applyMove = (start: MoveStart, d: Pt, shift0: number, refine = true): boolean => {
    commit(moveEdits(letterNow(), start, d, scope));
    if (!refine) return false;
    let before = Infinity;
    for (let pass = 0; pass < 4; pass++) {
      const letter = letterNow();
      const project = getState().project;
      const edits: ShapeEdit[] = [];
      const done = new Set<string>();
      let worst = 0;
      for (const n of start.nodes) {
        const part = letter.parts.find((p) => p.key === n.key);
        const node = part && findNode(part, n.node);
        if (!part || !node) continue;
        const rx = n.at.x - shift0 + d.x - (node.at.x - letter.shift), ry = n.at.y + d.y - node.at.y;
        const off = Math.max(Math.abs(rx), Math.abs(ry));
        if (off < 0.02) continue;
        const target = nodeTargetOf(letter.name, part, n.node, scope);
        const id = JSON.stringify(target);
        if (done.has(id)) continue;
        done.add(id);
        worst = Math.max(worst, off);
        edits.push({ kind: 'node', target, delta: movedDelta(part, storedDelta(project, letter.name, part, n.node, scope), pt(rx, ry)) });
      }
      for (const p of start.parts) {
        const part = letter.parts.find((q) => q.key === p.key);
        if (!part) continue;
        // The middle of its box, kept as the last of its points.
        const was = p.points[p.points.length - 1], b = boxOf(part);
        const rx = was.x - shift0 + d.x - ((b.x0 + b.x1) / 2 - letter.shift), ry = was.y + d.y - (b.y0 + b.y1) / 2;
        const off = Math.max(Math.abs(rx), Math.abs(ry));
        if (off < 0.02) continue;
        worst = Math.max(worst, off);
        const now = project.letters[letter.name]?.moves?.[p.key] ?? { dx: 0, dy: 0 };
        edits.push({ kind: 'move', letter: letter.name, key: p.key, move: { dx: now.dx + rx, dy: now.dy + ry } });
      }
      if (!edits.length) return true;
      if (worst > before * 0.9) return false;
      before = worst;
      commit(edits);
    }
    return true;
  };

  /** A movement of the pointer in font units on the page, since the gesture began. */
  const dragged = (e: PointerEvent, g: { sx: number; sy: number }): Pt => {
    const k = viewBox().k;
    return pt((e.clientX - g.sx) / k, -(e.clientY - g.sy) / k);
  };

  /** What a moving point may line up with: everything in the letter that stays. */
  const targetsFor = (movingNode: (p: PartInstance, n: string) => boolean, movingPart: (p: PartInstance) => boolean) =>
    letterTargets(letterNow(), getState().model.metrics, { movingNode, movingPart, skip: hidden });

  const erase = (e: PointerEvent) => {
    if (gesture?.kind !== 'eraser') return;
    const { toOwn, scale } = layout();
    const r = canvas.getBoundingClientRect();
    const q = toOwn(e.clientX - r.left, e.clientY - r.top);
    const before = actions.aids();
    const next = eraseAt(before, getState().selected, q.x, q.y, ERASER_RADIUS / scale);
    if (next === before) return draw();
    actions.setAids(next, gesture.first ? 'new' : 'same');
    gesture.first = false;
  };

  canvas.addEventListener('pointermove', (e) => {
    const g = gesture;
    if (g?.kind === 'pan') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 2) return;
      g.moved = true;
      if (spaceDown) spacePanned = true;
      manual = { k: g.from.k, ox: g.from.ox + (e.clientX - g.sx), oy: g.from.oy + (e.clientY - g.sy) };
      actions.changed();
      draw();
      return;
    }
    if (g?.kind === 'pencil') {
      const { toOwn } = layout();
      const r = canvas.getBoundingClientRect();
      const q = toOwn(e.clientX - r.left, e.clientY - r.top);
      const n = g.pts.length;
      if (Math.hypot(q.x - g.pts[n - 2], q.y - g.pts[n - 1]) * viewBox().k >= 1) g.pts.push(q.x, q.y);
      hover.at = pointer(e);
      draw();
      return;
    }
    if (g?.kind === 'eraser') {
      hover.at = pointer(e);
      erase(e);
      draw();
      return;
    }
    if (g?.kind === 'marquee') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
      g.moved = true;
      g.to = pointer(e);
      const next = cloneSel(g.base);
      for (const id of nodesInBox(letterNow(), g.from, g.to, untouchable)) next.nodes.add(id);
      setSelection(next);
      draw();
      status();
      return;
    }
    if (g?.kind === 'move') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 2) return;
      const letter = letterNow();
      if (!g.moved) {
        g.moved = true;
        g.start = startMove(getState().project, letter, sel, scope, untouchable);
        actions.begin();
      }
      const start = g.start!;
      let d = dragged(e, g);
      if (e.shiftKey) d = constrainAxis(d);
      guides = [];
      if (snapping && !e.ctrlKey && !e.metaKey) {
        const nodes = new Set(start.nodes.map((n) => nodeId(n.key, n.node)));
        const parts = new Set(start.parts.map((p) => p.key));
        // In part scope the same node moves in every instance of the part: none of them stays.
        const names = new Set(start.nodes.map((n) => `${letter.parts.find((p) => p.key === n.key)?.type}|${n.node}`));
        const targets = targetsFor((p, n) => nodes.has(nodeId(p.key, n)) || (scope === 'part' && names.has(`${p.type}|${n}`)), (p) => parts.has(p.key));
        const own = movingPoints(start).map((p) => pt(p.x - g.shift0, p.y));
        const res = snapMove(own, d, e.shiftKey ? targets.filter((t) => (d.x === 0 ? t.axis === 'y' : t.axis === 'x')) : targets, SNAP_REACH / viewBox().k);
        d = res.d;
        guides = res.guides;
      }
      g.refine = applyMove(start, d, g.shift0, g.refine);
      return;
    }
    if (g?.kind === 'handle') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 2) return;
      const letter = letterNow();
      const t = g.target;
      const which = t.which as 'in' | 'out';
      const name = `${t.node.name}.${which}`;
      if (!g.moved) {
        g.moved = true;
        actions.begin();
      }
      let d = dragged(e, g);
      let at = pt(g.startAt.x + d.x, g.startAt.y + d.y);
      if (e.shiftKey) at = constrainAngle(g.nodeAt, at);
      guides = [];
      if (snapping && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const own = (p: Pt) => pt(p.x - g.shift0, p.y);
        const targets = [...ownNodeTargets(own(g.nodeAt), `${t.part.key}.${t.node.name}`), ...targetsFor((p, n) => p.key === t.part.key && n === t.node.name, () => false)];
        const res = snapMove([own(g.startAt)], pt(at.x - g.startAt.x, at.y - g.startAt.y), targets, SNAP_REACH / viewBox().k);
        at = pt(g.startAt.x + res.d.x, g.startAt.y + res.d.y);
        guides = res.guides;
      }
      d = pt(at.x - g.startAt.x, at.y - g.startAt.y);
      const project = getState().project;
      const part = letter.parts.find((p) => p.key === t.part.key) ?? t.part;
      // The stored edit when the drag began is the one before this gesture's first change.
      const from = (n: string) => handleFrom.get(n) ?? handleFrom.set(n, storedDelta(project, letter.name, part, n, scope)).get(n)!;
      const edits: ShapeEdit[] = [{ kind: 'node', target: nodeTargetOf(letter.name, part, name, scope), delta: movedDelta(part, from(name), d) }];
      // A smooth node stays smooth: its other handle turns to stay opposite. Alt lets go of it.
      if (g.other && !e.altKey) {
        const o = oppositeHandle(g.nodeAt, at, g.other.at);
        const on = `${t.node.name}.${g.other.which}`;
        edits.push({ kind: 'node', target: nodeTargetOf(letter.name, part, on, scope), delta: movedDelta(part, from(on), pt(o.x - g.other.at.x, o.y - g.other.at.y)) });
      } else if (g.other) {
        // Let go of: back to where it was when the drag began.
        const on = `${t.node.name}.${g.other.which}`;
        edits.push({ kind: 'node', target: nodeTargetOf(letter.name, part, on, scope), delta: movedDelta(part, from(on), pt(0, 0)) });
      }
      commit(edits);
      return;
    }
    if (spaceDown) return;
    hoverAt(pointer(e));
    setCursor();
    status();
    draw();
  });

  /** The hand edits two handles carried when a handle drag began. */
  const handleFrom = new Map<string, { dx: number; dy: number }>();

  const endGesture = (e: PointerEvent) => {
    const g = gesture;
    if (!g) return;
    gesture = null;
    frozen = null;
    guides = [];
    handleFrom.clear();
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (g.kind === 'pencil') {
      const aids = actions.aids();
      actions.setAids(addStroke(aids, getState().selected, { size: aids.sketch.size, pts: g.pts }), 'new');
    } else if (g.kind === 'move' || g.kind === 'handle') {
      if (g.moved) actions.end();
      else if (g.kind === 'move') g.collapse?.();
    }
    if (e.type !== 'pointercancel') hoverAt(pointer(e));
    // What was just dragged stays named in the status line until the pointer moves, even
    // where snapping left it a few pixels from the pointer.
    const grabbed = g.kind === 'handle' ? g.target : g.kind === 'move' && g.moved ? g.grab : null;
    if (grabbed && !hover.target) {
      const part = letterNow().parts.find((p) => p.key === grabbed.part.key);
      const node = part ? findNode(part, grabbed.node.name) : undefined;
      if (part && node) hover = { at: hover.at, target: { part, node, which: grabbed.which }, edge: null, part };
    }
    setCursor();
    draw();
    status();
    actions.changed();
  };
  canvas.addEventListener('pointerup', endGesture);
  canvas.addEventListener('pointercancel', endGesture);

  canvas.addEventListener('dblclick', (e) => {
    if (!editing() || tool !== 'select') return;
    const { letter } = layout();
    const hit = hitAt(pointer(e));
    if (hit.target) {
      // A double-click removes the edit, in the scope that is set.
      commit([{ kind: 'node', target: nodeTargetOf(letter.name, hit.target.part, targetName(hit.target), scope), delta: undefined }]);
    } else if (hit.part && !hit.edge && hit.part.moved) {
      // On a shape that was moved: back where its recipe puts it.
      commit([{ kind: 'move', letter: letter.name, key: hit.part.key, move: undefined }]);
    }
  });

  // Ctrl-click is the context menu on a Mac: here Ctrl held through a drag leaves snapping off.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerleave', () => {
    if (gesture) return;
    hover = { part: null, target: null, edge: null, at: null };
    canvas.style.cursor = '';
    status();
    draw();
  });

  // ---------- zoom and pan ----------

  /** Zoom by a factor about a point of the canvas (its middle when none is given). */
  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    const v = viewBox(), fit = fitView();
    const k = Math.min(fit.k * ZOOM_MAX, Math.max(fit.k * ZOOM_MIN, v.k * factor));
    const c = at ?? { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
    // The font point under `c` stays under it.
    manual = { k, ox: c.x - ((c.x - v.ox) / v.k) * k, oy: c.y + ((v.oy - c.y) / v.k) * k };
    actions.changed();
    draw();
  };

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (gesture) return;
    const r = canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      // A pinch on a trackpad arrives as a wheel with Ctrl held.
      zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.01)), { x: e.clientX - r.left, y: e.clientY - r.top });
    } else {
      const v = viewBox();
      const unit = e.deltaMode === 1 ? 16 : 1;
      manual = { k: v.k, ox: v.ox - e.deltaX * unit, oy: v.oy - e.deltaY * unit };
      actions.changed();
      draw();
    }
  }, { passive: false });

  // ---------- moving the selection without the pointer ----------

  /** Move the selection by `d` font units, as one change. */
  const moveBy = (d: Pt): boolean => {
    if (!editing() || composed()) return false;
    const letter = letterNow();
    const project = getState().project;
    const edits: ShapeEdit[] = [];
    if (sel.handle) {
      const part = letter.parts.find((p) => p.key === sel.handle!.key);
      const name = `${sel.handle.node}.${sel.handle.which}`;
      if (part && !untouchable(part) && part.editable.includes(name)) {
        edits.push({ kind: 'node', target: nodeTargetOf(letter.name, part, name, scope), delta: movedDelta(part, storedDelta(project, letter.name, part, name, scope), d) });
      }
    }
    const start = startMove(project, letter, sel, scope, untouchable);
    if (!edits.length && !start.nodes.length && !start.parts.length) return false;
    // One step of undo, however many corrections it takes to land (applyMove).
    actions.begin();
    if (edits.length) commit(edits);
    if (start.nodes.length || start.parts.length) applyMove(start, d, letter.shift);
    actions.end();
    return true;
  };

  /** Where the selection is, in the letter's own frame: the box around it. */
  const selectionInfo = () => {
    const letter = letterNow();
    const b = selectionBox(letter, sel);
    if (!b) return null;
    return { x: b.x0 - letter.shift, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, count: selectionSize(sel), label: describeSelection() };
  };

  const selectAll = () => {
    const letter = letterNow();
    const next = emptySelection();
    for (const p of letter.parts) {
      if (untouchable(p)) continue;
      for (const n of p.shape.edges.flatMap((x) => x.nodes)) if (!n.hidden && p.editable.includes(n.name)) next.nodes.add(nodeId(p.key, n.name));
    }
    setSelection(next);
    draw();
    status();
  };

  /** Remove the hand edits of what is selected, in the scope that is set, and put moved parts back. */
  const resetSelection = (): boolean => {
    const letter = letterNow();
    const edits: ShapeEdit[] = [];
    for (const id of sel.nodes) {
      const { key, node } = splitNodeId(id);
      const part = letter.parts.find((p) => p.key === key);
      if (!part || untouchable(part)) continue;
      for (const name of [node, `${node}.in`, `${node}.out`]) edits.push({ kind: 'node', target: nodeTargetOf(letter.name, part, name, scope), delta: undefined });
    }
    if (sel.handle) {
      const part = letter.parts.find((p) => p.key === sel.handle!.key);
      if (part && !untouchable(part)) edits.push({ kind: 'node', target: nodeTargetOf(letter.name, part, `${sel.handle.node}.${sel.handle.which}`, scope), delta: undefined });
    }
    for (const key of sel.parts) {
      const part = letter.parts.find((p) => p.key === key);
      if (part && !untouchable(part)) edits.push({ kind: 'move', letter: letter.name, key, move: undefined });
    }
    if (!edits.length) return false;
    commit(edits);
    return true;
  };

  const setTool = (t: Tool) => {
    if (t === tool) return;
    tool = t;
    hover = { part: null, target: null, edge: null, at: hover.at };
    if (t !== 'select' && !actions.aids().sketch.show) actions.setAids({ ...actions.aids(), sketch: { ...actions.aids().sketch, show: true } }, 'none');
    setCursor();
    actions.changed();
    draw();
    status();
  };

  /**
   * Keys of the editor, tried before the view keys. True when the key was taken.
   * Arrows nudge, Escape lets go, Backspace removes edits, V P E choose a tool, S the
   * scope, N snapping, + and - zoom, Shift+1 fits, Cmd or Ctrl+A selects every point.
   */
  const key = (e: KeyboardEvent): boolean => {
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (mod) {
      if (k === 'a' && !e.altKey && !e.shiftKey && tool === 'select' && editing()) {
        selectAll();
        return true;
      }
      return false;
    }
    if (e.altKey) return false;
    const arrows: Record<string, Pt> = { ArrowLeft: pt(-1, 0), ArrowRight: pt(1, 0), ArrowUp: pt(0, 1), ArrowDown: pt(0, -1) };
    if (arrows[e.key]) {
      if (tool !== 'select' || !selectionSize(sel)) return false;
      const step = e.shiftKey ? 10 : 1;
      moveBy(pt(arrows[e.key].x * step, arrows[e.key].y * step));
      return true;
    }
    if (e.key === 'Escape') {
      if (tool !== 'select') setTool('select');
      else if (selectionSize(sel)) {
        setSelection(emptySelection());
        draw();
        status();
      } else return false;
      return true;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') return selectionSize(sel) > 0 && tool === 'select' && resetSelection();
    if (e.code === 'Digit1' && e.shiftKey) {
      api.fit();
      return true;
    }
    if (e.shiftKey && k !== '+') return false;
    if (k === 'v') setTool('select');
    else if (k === 'p') setTool('pencil');
    else if (k === 'e') setTool('eraser');
    else if (k === 's') api.setScope(scope === 'letter' ? 'part' : 'letter');
    else if (k === 'n') api.setSnapping(!snapping);
    else if (k === '+' || k === '=') zoomBy(1.25);
    else if (k === '-') zoomBy(0.8);
    else return false;
    return true;
  };

  new ResizeObserver(() => draw()).observe(canvas);

  const api = {
    draw: () => {
      // Anything but the editor's own edit may have changed the letter's size: fit it again.
      if (!ownEdit) fitKept = null;
      // The model was rebuilt, so hovered and dragged objects are stale. Find them again by name.
      const letter = letterNow();
      if (letter.name !== lastLetter) {
        // Another letter: its parts are other parts.
        lastLetter = letter.name;
        sel = emptySelection();
        hover = { part: null, target: null, edge: null, at: null };
        actions.changed();
      }
      prune();
      const refind = (t: Target | null): Target | null => {
        if (!t) return null;
        const part = letter.parts.find((p) => p.key === t.part.key);
        const node = part ? findNode(part, t.node.name) : undefined;
        return part && node ? { part, node, which: t.which } : null;
      };
      if (hover.part) hover.part = letter.parts.find((p) => p.key === hover.part!.key) ?? null;
      hover.target = refind(hover.target);
      if (hover.edge) {
        const part = letter.parts.find((p) => p.key === hover.edge!.part.key);
        const a = part && findNode(part, hover.edge.a.name), b = part && findNode(part, hover.edge.b.name);
        hover.edge = part && a && b ? { part, a, b } : null;
      }
      if (gesture?.kind === 'handle') {
        const t = refind(gesture.target);
        if (t) gesture.target = t;
      }
      draw();
      status();
    },
    key,
    /** Space is held: a drag pans. Letting go says whether one did, so a tap can still mean "filled". */
    holdSpace(down: boolean): boolean {
      if (down) {
        if (!spaceDown) spacePanned = false;
        spaceDown = true;
        setCursor();
        return false;
      }
      spaceDown = false;
      setCursor();
      return spacePanned;
    },
    tool: () => tool,
    setTool,
    scope: () => scope,
    setScope(s: EditScope) {
      scope = s;
      actions.changed();
      status();
    },
    snapping: () => snapping,
    setSnapping(on: boolean) {
      snapping = on;
      actions.changed();
    },
    /** The zoom, as a multiple of the size that fits the letter. */
    zoom: () => viewBox().k / fitView().k,
    fitted: () => manual === null,
    zoomBy,
    fit() {
      manual = null;
      fitKept = null;
      actions.changed();
      draw();
    },
    selection: () => ({ nodes: [...sel.nodes].sort(), parts: [...sel.parts].sort(), handle: sel.handle ? `${sel.handle.key}|${sel.handle.node}.${sel.handle.which}` : null }),
    selectedParts: () => sel.parts,
    /** Select a whole part, from the layer list. `add` keeps what is selected and takes it off when it was on. */
    selectPart(partKey: string, add: boolean) {
      const part = letterNow().parts.find((p) => p.key === partKey);
      if (!part || untouchable(part)) return;
      const next = add ? cloneSel(sel) : emptySelection();
      next.handle = null;
      if (add && sel.parts.has(partKey)) next.parts.delete(partKey);
      else next.parts.add(partKey);
      setSelection(next);
      draw();
      status();
    },
    clearSelection() {
      if (!selectionSize(sel)) return;
      setSelection(emptySelection());
      draw();
      status();
    },
    selectionInfo,
    /** Put the selection's box at x or y, in the letter's own frame. */
    moveSelectionTo(to: { x?: number; y?: number }): boolean {
      const info = selectionInfo();
      if (!info) return false;
      return moveBy(pt(to.x === undefined ? 0 : to.x - info.x, to.y === undefined ? 0 : to.y - info.y));
    },
    moveBy,
    /** A layer row is under the pointer: its part lights up. */
    hoverLayer(partKey: string | null) {
      if (hoverLayer === partKey) return;
      hoverLayer = partKey;
      draw();
    },
    /** The guides of the drag in progress. For tests. */
    guides: () => guides.map((g) => ({ ...g })),
    /** Screen position, in canvas pixels, of a node or handle (`name.in`) of the selected letter. For tests. */
    pointOf(partKey: string, name: string): Pt | null {
      const { letter, toScreen } = layout();
      const part = letter.parts.find((p) => p.key === partKey);
      const m = /^(.*?)(?:\.(in|out))?$/.exec(name)!;
      const node = part ? findNode(part, m[1]) : undefined;
      const p = node ? (m[2] ? node[m[2] as 'in' | 'out'] : node.at) : undefined;
      return p ? toScreen(p) : null;
    },
    /** Screen position of a point in font units. For tests. */
    pointAt: (x: number, y: number) => layout().toScreen(pt(x, y)),
    /** Screen position of a point in the letter's own frame, and the point under a screen position. For tests. */
    pointAtOwn: (x: number, y: number) => layout().ownToScreen(pt(x, y)),
    ownAt: (x: number, y: number) => layout().toOwn(x, y),
  };
  return api;
}
