// The editor: the selected letter, large, with metric lines, nodes and handles.
// Phase 1 shows the nodes. Dragging them arrives in phase 4.

import { type Pt, flatten, pt, winding } from '../core/geometry.ts';
import type { PartInstance } from '../core/assemble.ts';
import { PART_INFO, type PNode } from '../core/parts/index.ts';
import { overlayFor } from '../core/recipes.ts';
import { colours, hLine, prepare, shadeDeepWhite, shapePath, snap, vLine } from './draw.ts';
import type { State } from './state.ts';

interface Hover {
  part: PartInstance | null;
  node: { part: PartInstance; node: PNode } | null;
  at: Pt | null;
}

export function createEditor(canvas: HTMLCanvasElement, getState: () => State, onStatus: (text: string) => void) {
  const hover: Hover = { part: null, node: null, at: null };

  /** Font units to canvas pixels: descender to ascender with room for labels. */
  const layout = () => {
    const { model, selected } = getState();
    const letter = model.byName[selected];
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const top = Math.max(model.metrics.ascender, model.metrics.xHeight + model.metrics.overshoot) + 60;
    const bottom = Math.min(model.metrics.descender, -model.metrics.overshoot) - 60;
    const { view } = getState();
    const widest = view.overlay ? Math.max(...stacked().map((l) => model.byName[l].advance)) : letter.advance;
    const left = -160, right = widest + 160;
    const scale = Math.min(w / (right - left), h / (top - bottom));
    const ox = (w - (right + left) * scale) / 2;
    const oy = (h + (top + bottom) * scale) / 2;
    return {
      letter, scale,
      toScreen: (p: Pt) => pt(ox + p.x * scale, oy - p.y * scale),
      toFont: (x: number, y: number) => pt((x - ox) / scale, (oy - y) / scale),
    };
  };

  /** Letters stacked by the overlay view: the selected one first. */
  const stacked = () => {
    const { model, selected } = getState();
    return overlayFor(selected, (l) => !!model.byName[l]);
  };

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
    const yBase = toScreen(pt(0, 0)).y, yX = toScreen(pt(0, m.xHeight)).y;

    if (view.white) {
      // The white of the letter as solid shapes: counter and side spaces, between the
      // baseline and the x-height, with the letter cut out of it.
      // White deeper than the spacing depth is shaded: the engine does not count it.
      ctx.fillStyle = c.fg;
      ctx.fillRect(x0, yX, x1 - x0, yBase - yX);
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
      vLine(ctx, x0, 0, h);
      vLine(ctx, x1, 0, h);
      // Spacing numbers sit on the descender line, clear of overshoots and handles.
      const yLabel = snap(toScreen(pt(0, m.descender)).y) - 2;
      ctx.fillText(`advance ${Math.round(letter.advance)}`, snap(x1) + 6, yLabel);
      ctx.textAlign = 'right';
      ctx.fillText(`left ${Math.round(letter.lsb)}  right ${Math.round(letter.rsb)}`, snap(x1) - 6, yLabel);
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

    // Handles, then nodes on top.
    const visible = (part: PartInstance) => part.shape.edges.flatMap((e) => e.nodes.filter((n) => !n.hidden));
    ctx.strokeStyle = c.muted;
    for (const part of letter.parts) {
      for (const n of visible(part)) {
        const at = toScreen(n.at);
        for (const handle of [n.in, n.out]) {
          if (!handle) continue;
          const s = toScreen(handle);
          ctx.beginPath();
          ctx.moveTo(at.x, at.y);
          ctx.lineTo(s.x, s.y);
          ctx.stroke();
          ctx.fillStyle = c.bg;
          ctx.fillRect(Math.round(s.x) - 2, Math.round(s.y) - 2, 5, 5);
          ctx.strokeRect(Math.round(s.x) - 1.5, Math.round(s.y) - 1.5, 4, 4);
        }
      }
    }
    for (const part of letter.parts) {
      for (const n of visible(part)) {
        const s = toScreen(n.at);
        ctx.fillStyle = hover.node?.node === n ? c.select : c.fg;
        ctx.fillRect(Math.round(s.x) - 3, Math.round(s.y) - 3, 6, 6);
      }
    }
  };

  const fmt = (n: number) => String(Math.round(n * 10) / 10);

  const status = () => {
    const { model, selected, view } = getState();
    const letter = model.byName[selected];
    const overlay = view.overlay ? `overlay ${stacked().join(' ')}  ·  ` : '';
    const say = (t: string) => onStatus(overlay + t);
    if (!hover.at) {
      say(`${letter.name}  ·  width ${fmt(letter.width)}  ·  advance ${fmt(letter.advance)}  ·  W white shapes  ·  O overlay  ·  Space filled  ·  G guides  ·  R rhythm`);
      return;
    }
    const where = `x ${Math.round(hover.at.x)}  y ${Math.round(hover.at.y)}`;
    if (hover.node) {
      const { part, node } = hover.node;
      say(`${part.type}.${node.name}  ${fmt(node.at.x - letter.lsb)}, ${fmt(node.at.y)}  ·  ${where}`);
    } else if (hover.part) {
      const info = PART_INFO[hover.part.type];
      say(`${hover.part.type}  ·  ${hover.part.measure}  ·  designed on ${info.designedOn}, inherited by ${info.inheritedBy}  ·  ${where}`);
    } else say(where);
  };

  /** Outline of a part as flattened contours, for hit testing. */
  const polys = (part: PartInstance) => part.shape.contours.map((c) => flatten(c, 16));

  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    const { letter, scale, toFont } = layout();
    const f = toFont(e.clientX - r.left, e.clientY - r.top);
    hover.at = f;
    hover.node = null;
    hover.part = null;
    const { view } = getState();
    if (!view.white && !view.filled) {
      for (const part of letter.parts) {
        for (const edge of part.shape.edges) {
          for (const node of edge.nodes) {
            if (!node.hidden && Math.hypot(node.at.x - f.x, node.at.y - f.y) * scale < 6) hover.node = { part, node };
          }
        }
      }
    }
    // Later parts are drawn on top, so they win where two overlap.
    for (let i = letter.parts.length - 1; i >= 0 && !hover.part; i--) {
      if (winding(polys(letter.parts[i]), f) !== 0) hover.part = letter.parts[i];
    }
    if (hover.node) hover.part = hover.node.part;
    status();
    draw();
  });

  canvas.addEventListener('mouseleave', () => {
    hover.at = null;
    hover.node = null;
    hover.part = null;
    status();
    draw();
  });

  new ResizeObserver(() => draw()).observe(canvas);

  return {
    draw: () => {
      // The model was rebuilt, so hovered objects are stale. Find them again by name.
      const { model, selected } = getState();
      const letter = model.byName[selected];
      if (hover.part) hover.part = letter.parts.find((p) => p.key === hover.part!.key) ?? null;
      if (hover.node) {
        const part = letter.parts.find((p) => p.key === hover.node!.part.key);
        const node = part?.shape.edges.flatMap((e) => e.nodes).find((n) => n.name === hover.node!.node.name);
        hover.node = part && node ? { part, node } : null;
      }
      draw();
      status();
    },
  };
}
