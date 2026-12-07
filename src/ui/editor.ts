// The editor: the selected letter, large, with metric lines, nodes and handles.
//
// Phase 4: nodes and handles can be dragged (PLAN.md, "Hand refinement").
//   drag             edits the part: every letter using it follows
//   Alt-drag         edits this letter only
//   double-click     removes the edit (Alt: this letter's edit)
// A drag stores how far the node moved as a share of the part's width and height, so
// the edit survives later changes to the parameters. Edited nodes are orange; an edit
// made when the part was much larger or smaller gets a ring.
//
// M mirrors the letter to show its asymmetry (no editing while mirrored). The status
// line names what is under the cursor and measures it: the node, the part, or the
// width of the black or white run at that height.

import { type Pt, flatten, pt, winding } from '../core/geometry.ts';
import type { Letter, PartInstance } from '../core/assemble.ts';
import { scanRows } from '../core/spacing.ts';
import { PART_INFO, type PNode } from '../core/parts/index.ts';
import { overlayFor } from '../core/recipes.ts';
import type { NodeDelta, NodeTarget } from '../core/project.ts';
import { colours, hLine, prepare, shadeDeepWhite, shapePath, snap, vLine } from './draw.ts';
import type { State } from './state.ts';

/** A node, or one of its handles (`which`). */
interface Target {
  part: PartInstance;
  node: PNode;
  which: 'at' | 'in' | 'out';
}

const targetName = (t: Target) => (t.which === 'at' ? t.node.name : `${t.node.name}.${t.which}`);

export interface EditorActions {
  status(text: string): void;
  /** Store a hand edit. `gesture` is true for every move of one drag after the first. */
  edit(target: NodeTarget, delta: NodeDelta | undefined): void;
  begin(): void;
  end(): void;
}

export function createEditor(canvas: HTMLCanvasElement, getState: () => State, actions: EditorActions) {
  let hover: { part: PartInstance | null; target: Target | null; at: Pt | null } = { part: null, target: null, at: null };
  let drag: { target: Target; scope: 'part' | 'letter'; sx: number; sy: number; from: NodeDelta; scale: number; moved: boolean } | null = null;

  /** Font units to canvas pixels: descender to ascender with room for labels. */
  const layout = () => {
    const { model, selected, view } = getState();
    const letter = model.byName[selected];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const top = Math.max(model.metrics.ascender, model.metrics.xHeight + model.metrics.overshoot) + 60;
    const bottom = Math.min(model.metrics.descender, -model.metrics.overshoot) - 60;
    const widest = view.overlay ? Math.max(...stacked().map((l) => model.byName[l].advance)) : letter.advance;
    const left = -160, right = widest + 160;
    const scale = drag ? drag.scale : Math.min(w / (right - left), h / (top - bottom));
    const ox = (w - (right + left) * scale) / 2;
    const oy = (h + (top + bottom) * scale) / 2;
    // Mirrored: the letter flipped within its own advance.
    const fx = (x: number) => (view.mirror ? letter.advance - x : x);
    return {
      letter, scale,
      toScreen: (p: Pt) => pt(ox + fx(p.x) * scale, oy - p.y * scale),
      toFont: (x: number, y: number) => pt(fx((x - ox) / scale), (oy - y) / scale),
    };
  };

  /** Letters stacked by the overlay view: the selected one first. */
  const stacked = () => {
    const { model, selected } = getState();
    return overlayFor(selected, (l) => !!model.byName[l]);
  };

  const isEditable = (t: Target) => t.part.editable.includes(targetName(t));

  const draw = () => {
    const { model, view } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const { letter, toScreen } = layout();
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.font = c.font;
    const m = model.metrics;
    const x0 = toScreen(pt(0, 0)).x, x1 = toScreen(pt(letter.advance, 0)).x;
    const xl = Math.min(x0, x1), xr = Math.max(x0, x1);
    const yBase = toScreen(pt(0, 0)).y, yX = toScreen(pt(0, m.xHeight)).y;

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
    ctx.fill(shapePath(letter.contours, toScreen), 'nonzero');

    // Each part on its own, so the overlap between parts is visible.
    for (const part of letter.parts) {
      ctx.strokeStyle = part === hover.part ? c.select : c.fg;
      ctx.stroke(shapePath(part.shape.contours, toScreen));
    }

    // Handles, then nodes on top. Edited ones are orange; nodes a cut made are hollow.
    const visible = (part: PartInstance) => part.shape.edges.flatMap((e) => e.nodes.filter((n) => !n.hidden));
    const isHover = (part: PartInstance, n: PNode, which: Target['which']) =>
      hover.target?.part.key === part.key && hover.target.node.name === n.name && hover.target.which === which;
    for (const part of letter.parts) {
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
          ctx.fillStyle = isHover(part, n, which) ? c.select : c.bg;
          ctx.fillRect(Math.round(s.x) - 2, Math.round(s.y) - 2, 5, 5);
          ctx.strokeStyle = edited ? c.changed : c.muted;
          ctx.strokeRect(Math.round(s.x) - 1.5, Math.round(s.y) - 1.5, 4, 4);
        }
      }
    }
    for (const part of letter.parts) {
      for (const n of visible(part)) {
        const s = toScreen(n.at);
        const own = part.editable.includes(n.name);
        ctx.fillStyle = isHover(part, n, 'at') ? c.select : part.edited[n.name] ? c.changed : c.fg;
        if (own) ctx.fillRect(Math.round(s.x) - 3, Math.round(s.y) - 3, 6, 6);
        else {
          ctx.strokeStyle = ctx.fillStyle;
          ctx.strokeRect(Math.round(s.x) - 2.5, Math.round(s.y) - 2.5, 5, 5);
        }
        if (part.far.includes(n.name)) {
          ctx.strokeStyle = c.changed;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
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

  const status = () => {
    const { model, selected, view } = getState();
    const letter = model.byName[selected];
    const prefix = `${view.overlay ? `overlay ${stacked().join(' ')}  ·  ` : ''}${view.mirror ? 'mirrored  ·  ' : ''}`;
    const say = (t: string) => actions.status(prefix + t);
    if (!hover.at) {
      say(`${letter.name}  ·  width ${fmt(letter.width)}  ·  advance ${fmt(letter.advance)}  ·  drag a node to edit its part, Alt for ${letter.name} only  ·  W white  ·  O overlay  ·  M mirror  ·  B snapshot  ·  Space filled  ·  G guides  ·  R rhythm`);
      return;
    }
    const where = `x ${Math.round(hover.at.x)}  y ${Math.round(hover.at.y)}`;
    const t = hover.target;
    if (t) {
      const name = targetName(t);
      const p = t.which === 'at' ? t.node.at : t.node[t.which]!;
      const edit = t.part.edited[name];
      const note = !isEditable(t)
        ? t.part.shape.variant ? '  ·  set by the cut' : '  ·  not editable'
        : edit ? `  ·  edited (${edit === 'both' ? 'part and letter' : edit})${t.part.far.includes(t.node.name) ? ', made at a very different size' : ''}` : '';
      say(`${t.part.type}.${name}  ${fmt(p.x - letter.lsb)}, ${fmt(p.y)}${note}  ·  ${where}`);
    } else if (hover.part) {
      const info = PART_INFO[hover.part.type];
      say(`${hover.part.type}  ·  ${hover.part.measure}  ·  ${runAt(letter, hover.at)}  ·  designed on ${info.designedOn}, inherited by ${info.inheritedBy}`);
    } else {
      const run = runAt(letter, hover.at);
      say(run ? `${run}  ·  ${where}` : where);
    }
  };

  /** Outline of a part as flattened contours, for hit testing. */
  const polys = (part: PartInstance) => part.shape.contours.map((c) => flatten(c, 16));

  /** The node or handle within 6 px of a point. Handles first: they sit on top of nothing else. */
  const targetAt = (letter: Letter, f: Pt, scale: number): Target | null => {
    let best: Target | null = null, bestD = 6;
    for (const part of letter.parts) {
      for (const node of part.shape.edges.flatMap((e) => e.nodes)) {
        if (node.hidden) continue;
        for (const which of ['at', 'in', 'out'] as const) {
          const p = which === 'at' ? node.at : node[which];
          if (!p) continue;
          const d = Math.hypot(p.x - f.x, p.y - f.y) * scale - (which === 'at' ? 0.5 : 0);
          if (d < bestD) {
            bestD = d;
            best = { part, node, which };
          }
        }
      }
    }
    return best;
  };

  const pointer = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return layout().toFont(e.clientX - r.left, e.clientY - r.top);
  };

  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const { target, scope, sx, sy, from, scale } = drag;
      if (!drag.moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 2) return;
      drag.moved = true;
      // Screen movement to font units, then into the part's own frame (turned parts run backwards).
      const dx = ((e.clientX - sx) / scale) * target.part.orient.x;
      const dy = (-(e.clientY - sy) / scale) * target.part.orient.y;
      const { w, h } = target.part.frame;
      actions.edit(nodeTarget(target, scope), { dx: from.dx + dx / w, dy: from.dy + dy / h, w, h });
      return;
    }
    const { letter, scale } = layout();
    const f = pointer(e);
    const { view } = getState();
    hover = { at: f, target: null, part: null };
    if (!view.white && !view.filled) hover.target = targetAt(letter, f, scale);
    // Later parts are drawn on top, so they win where two overlap.
    for (let i = letter.parts.length - 1; i >= 0 && !hover.part; i--) {
      if (winding(polys(letter.parts[i]), f) !== 0) hover.part = letter.parts[i];
    }
    if (hover.target) hover.part = hover.target.part;
    canvas.style.cursor = hover.target && isEditable(hover.target) && !view.mirror ? 'move' : '';
    status();
    draw();
  });

  const nodeTarget = (t: Target, scope: 'part' | 'letter'): NodeTarget =>
    scope === 'part'
      ? { scope: 'part', part: t.part.type, node: targetName(t) }
      : { scope: 'letter', letter: getState().selected, key: t.part.key, node: targetName(t) };

  /** The edit stored for a target in one scope. */
  const storedDelta = (t: Target, scope: 'part' | 'letter'): NodeDelta => {
    const { project, selected } = getState();
    const d = scope === 'part' ? project.parts[t.part.type]?.nodes[targetName(t)] : project.letters[selected]?.nodes?.[`${t.part.key}.${targetName(t)}`];
    return d ?? { dx: 0, dy: 0 };
  };

  canvas.addEventListener('pointerdown', (e) => {
    // Clicking the letter leaves any field being typed in, so the view keys work again.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const { view } = getState();
    if (e.button !== 0 || view.mirror || view.white || view.filled) return;
    const { letter, scale } = layout();
    const t = targetAt(letter, pointer(e), scale);
    if (!t || !isEditable(t)) return;
    const scope = e.altKey ? 'letter' : 'part';
    drag = { target: t, scope, sx: e.clientX, sy: e.clientY, from: storedDelta(t, scope), scale, moved: false };
    canvas.setPointerCapture(e.pointerId);
    actions.begin();
    e.preventDefault();
  });

  const endDrag = (e: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    actions.end();
    draw();
    status();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('dblclick', (e) => {
    const { view } = getState();
    if (view.mirror) return;
    const { letter, scale } = layout();
    const t = targetAt(letter, pointer(e), scale);
    if (!t || !isEditable(t)) return;
    actions.edit(nodeTarget(t, e.altKey ? 'letter' : 'part'), undefined);
  });

  canvas.addEventListener('pointerleave', () => {
    if (drag) return;
    hover = { part: null, target: null, at: null };
    canvas.style.cursor = '';
    status();
    draw();
  });

  new ResizeObserver(() => draw()).observe(canvas);

  return {
    draw: () => {
      // The model was rebuilt, so hovered and dragged objects are stale. Find them again by name.
      const { model, selected } = getState();
      const letter = model.byName[selected];
      const refind = (t: Target | null): Target | null => {
        if (!t) return null;
        const part = letter.parts.find((p) => p.key === t.part.key);
        const node = part?.shape.edges.flatMap((e) => e.nodes).find((n) => n.name === t.node.name);
        return part && node ? { part, node, which: t.which } : null;
      };
      if (hover.part) hover.part = letter.parts.find((p) => p.key === hover.part!.key) ?? null;
      hover.target = refind(hover.target);
      if (drag) {
        const t = refind(drag.target);
        if (t) drag.target = t;
      }
      draw();
      status();
    },
    /** Screen position, in canvas pixels, of a node or handle (`name.in`) of the selected letter. For tests. */
    pointOf(key: string, name: string): Pt | null {
      const { letter, toScreen } = layout();
      const part = letter.parts.find((p) => p.key === key);
      const m = /^(.*?)(?:\.(in|out))?$/.exec(name)!;
      const node = part?.shape.edges.flatMap((e) => e.nodes).find((n) => n.name === m[1]);
      const p = node ? (m[2] ? node[m[2] as 'in' | 'out'] : node.at) : undefined;
      return p ? toScreen(p) : null;
    },
    /** Screen position of a point in font units. For tests. */
    pointAt: (x: number, y: number) => layout().toScreen(pt(x, y)),
  };
}
