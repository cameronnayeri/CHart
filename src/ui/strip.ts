// The word strip: a line of text drawn from the current letters, on screen at all
// times. Click a letter to put it in the editor.
//
// Sidebearings live here (phase 2). Hover the white beside a letter to see its side,
// drag sideways to change it:
//   drag              the side class: every letter whose side is built from the same part
//   Alt-drag          this letter only
//   double-click      back to automatic (Alt: remove this letter's own offset)
// Dragging away from the letter opens the space, towards it closes it.
//
// Kerning lives here too (phase 8). Hold Shift and the join between two letters is the
// target:
//   Shift-drag              the pair of their kerning groups (side classes, kerning.ts)
//   Shift-Alt-drag          these two glyphs only, an exception to the groups
//   Shift-double-click      remove the pair (Alt: remove the exception)
// The line is set with its kerning, so the pair moves under the cursor.

import { pt, translate } from '../core/geometry.ts';
import type { Letter, Model } from '../core/assemble.ts';
import type { Project } from '../core/project.ts';
import { type KernScope, kernBetween, kernKey, kernSource } from '../core/kerning.ts';
import type { Side } from '../core/spacing.ts';
import { colours, hLine, prepare, shapePath, shadeDeepWhite, vLine } from './draw.ts';
import type { SideHover, State } from './state.ts';

export interface Slot {
  char: string;
  x: number;
  advance: number;
  /** Present when the letter exists. */
  letter?: Letter;
}

export interface StripGeometry {
  scale: number;
  originX: number;
  baseY: number;
  xHeight: number;
  slots: { char: string; x: number; advance: number; lsb: number; width: number; known: boolean }[];
}

export interface StripActions {
  select(letter: string): void;
  text(text: string): void;
  /** Store a side offset. undefined removes it. */
  side(scope: 'class' | 'letter', letter: string, side: Side, offset: number | undefined, done: boolean): void;
  status(text: string): void;
  /** Hover moved, so the rhythm strip can mark the same gap. */
  hover(h: SideHover | null): void;
  /** Store a kerning pair under a key (kerning.ts). undefined or 0 removes it. */
  kern(key: string, value: number | undefined): void;
  /** A drag starts and ends: one step of undo. */
  begin(): void;
  end(): void;
}

/** One line for the status bar about the kerning between two glyphs. */
export function describeKern(project: Project, model: Model, a: string, b: string): string {
  const value = kernBetween(project, model, a, b);
  const from = kernSource(project, model, a, b);
  const where = !from ? 'no pair' : from.includes('@') ? `from ${from.replace('|', ' with ')}` : `${a} with ${b} only`;
  return `kern ${a}${b} ${value}  ·  ${where}  ·  Shift-drag: groups ${kernKey(model, a, b, 'group').replace('|', ' with ')}, Shift-Alt-drag: ${a}${b} only, Shift-double-click: remove`;
}

/** The offset a drag or reset in this scope works on. A unique side keeps it on the letter. */
export function offsetIn(letter: Letter, side: Side, scope: 'class' | 'letter'): number {
  const s = letter.sides[side];
  return scope === 'class' && s.members.length > 1 ? s.classOffset : s.letterOffset;
}

export function describeSide(letter: Letter, side: Side): string {
  const s = letter.sides[side];
  const value = side === 'left' ? letter.lsb : letter.rsb;
  const sign = (n: number) => (n >= 0 ? `+${n}` : String(n));
  const cls = s.members.length > 1
    ? `${s.classLabel} ${side} class (${s.members.join(' ')}, measured on ${s.measuredOn}) ${sign(s.classOffset)}`
    : `unique side`;
  return `${letter.name} ${side} ${Math.round(value)}  ·  auto ${s.auto.toFixed(1)}  ·  ${cls}  ·  ${letter.name} only ${sign(s.letterOffset)}`;
}

export function createStrip(canvas: HTMLCanvasElement, input: HTMLInputElement, getState: () => State, actions: StripActions) {
  let slots: Slot[] = [];
  let scale = 1, originX = 0, baseY = 0;
  let hover: SideHover | null = null;
  let drag: { index: number; side: Side; scope: 'class' | 'letter'; startX: number; from: number; scale: number; moved: boolean } | null = null;
  /** A kerning drag: the join after slot `index`, and the key it stores under. */
  let kernDrag: { index: number; key: string; startX: number; from: number; scale: number; moved: boolean } | null = null;
  /** The join under the cursor while Shift is held. */
  let seamHover: number | null = null;

  const layout = (model: Model, text: string, project: Project) => {
    slots = [];
    let x = 0;
    let prev: Letter | undefined;
    for (const char of text) {
      const letter = model.byName[char];
      // The pair's kerning, between two glyphs that exist.
      if (letter && prev) x += kernBetween(project, model, prev.name, letter.name);
      // A letter that does not exist yet keeps its place, at the width of a space.
      const advance = letter ? letter.advance : model.space;
      slots.push({ char, x, advance, letter });
      x += advance;
      prev = letter;
    }
    return x;
  };

  const draw = () => {
    const { model, view, selected, text, project } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const m = model.metrics;
    const total = layout(model, text, project);
    const pad = 12;
    const top = Math.max(m.ascender, m.xHeight + m.overshoot), bottom = Math.min(m.descender, -m.overshoot);
    // While dragging, the scale stays put so the letters do not slide under the cursor.
    scale = drag ? drag.scale : kernDrag ? kernDrag.scale : Math.min((h - 2 * pad) / (top - bottom), total > 0 ? (w - 2 * pad) / total : 1);
    originX = pad;
    baseY = pad + top * scale + (h - 2 * pad - (top - bottom) * scale) / 2;
    const map = (p: { x: number; y: number }) => pt(originX + p.x * scale, baseY - p.y * scale);

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.font = c.font;

    if (view.white && total > 0) {
      // White shapes: the band between baseline and x-height is solid, the letters are
      // cut out of it, and the white the spacing engine does not count (deeper than the
      // depth) is shaded. Thin gaps separate one letter's sides from the next.
      const a = map(pt(0, m.xHeight)), b = map(pt(total, 0));
      ctx.fillStyle = c.fg;
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      for (const slot of slots) {
        if (!slot.letter) continue;
        for (const side of ['left', 'right'] as const) shadeDeepWhite(ctx, slot.letter.sides[side].measure, slot.x, map, m.xHeight, c.muted);
      }
    }
    if (view.guides) {
      ctx.strokeStyle = c.line;
      hLine(ctx, baseY, 0, w);
      hLine(ctx, baseY - m.xHeight * scale, 0, w);
    }
    for (const [i, slot] of slots.entries()) {
      const letter = slot.letter;
      if (!letter) {
        if (slot.char.trim() && !view.white) {
          ctx.fillStyle = c.muted;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(slot.char, map(pt(slot.x + slot.advance / 2, 0)).x, baseY - 4);
          ctx.textAlign = 'left';
        }
        continue;
      }
      ctx.fillStyle = view.white ? c.bg : c.fg;
      ctx.fill(shapePath(translate(letter.contours, slot.x, 0), map), 'nonzero');
      if (view.white) {
        ctx.strokeStyle = c.bg;
        const yTop = map(pt(0, m.xHeight)).y, yBase = map(pt(0, 0)).y;
        vLine(ctx, map(pt(slot.x, 0)).x, yTop, yBase);
      }
      if (slot.char === selected) {
        ctx.strokeStyle = c.select;
        const y = baseY + Math.max(m.overshoot * scale, 0) + 5;
        hLine(ctx, y, map(pt(slot.x + letter.lsb, 0)).x, map(pt(slot.x + letter.lsb + letter.width, 0)).x);
      }
      // The side under the cursor: its space from the sidebearing line to the ink, and the number.
      if (hover && hover.index === i) {
        const x0 = hover.side === 'left' ? slot.x : slot.x + letter.lsb + letter.width;
        const x1 = hover.side === 'left' ? slot.x + letter.lsb : slot.x + letter.advance;
        const a = map(pt(Math.min(x0, x1), m.xHeight)), b = map(pt(Math.max(x0, x1), 0));
        ctx.strokeStyle = c.select;
        ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.max(1, Math.round(b.x - a.x)), Math.round(b.y - a.y));
        ctx.fillStyle = c.select;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const value = hover.side === 'left' ? letter.lsb : letter.rsb;
        ctx.fillText(String(Math.round(value)), (a.x + b.x) / 2, a.y - 3);
        ctx.textAlign = 'left';
      }
    }
    // The join being kerned: a line at the second letter's origin, and the pair's value.
    const seam = kernDrag ? kernDrag.index : seamHover;
    if (seam !== null && slots[seam + 1]?.letter && slots[seam]?.letter) {
      const a = slots[seam], b = slots[seam + 1];
      const x = map(pt(b.x, 0)).x;
      ctx.strokeStyle = c.select;
      vLine(ctx, x, map(pt(0, m.xHeight)).y, baseY);
      ctx.fillStyle = c.select;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(String(kernBetween(project, model, a.letter!.name, b.letter!.name)), x, map(pt(0, m.xHeight)).y - 3);
      ctx.textAlign = 'left';
    }
  };

  /** The join nearest a point, between two glyphs that exist: slot i and slot i + 1. */
  const seamAt = (fx: number): number | null => {
    let best: number | null = null, dist = Infinity;
    for (let i = 0; i + 1 < slots.length; i++) {
      const a = slots[i], b = slots[i + 1];
      if (!a.letter || !b.letter) continue;
      const d = Math.abs(fx - b.x);
      // Within half a letter of the join.
      if (d < Math.min(a.advance, b.advance) / 2 && d < dist) [best, dist] = [i, d];
    }
    return best;
  };

  const kernStatus = (i: number | null) => {
    if (i === null) return;
    const { project, model } = getState();
    actions.status(describeKern(project, model, slots[i].letter!.name, slots[i + 1].letter!.name));
  };

  const setSeamHover = (i: number | null) => {
    if (i === seamHover) return;
    seamHover = i;
    canvas.classList.toggle('kern', i !== null);
    draw();
  };

  const toFontX = (clientX: number) => (clientX - canvas.getBoundingClientRect().left - originX) / scale;

  /** The side space under a point: the white from the letter's ink to the shared boundary with its neighbour. */
  const sideAt = (fx: number): SideHover | null => {
    // A side is never less than 4 px wide to the pointer, even when the sidebearing is tiny.
    const min = 4 / scale;
    for (const [i, s] of slots.entries()) {
      if (!s.letter) continue;
      const start = s.x, end = s.x + s.advance;
      const inkL = start + s.letter.lsb, inkR = inkL + s.letter.width;
      if (fx >= start && fx < Math.max(inkL, start + min)) return { index: i, side: 'left' };
      if (fx >= Math.min(inkR, end - min) && fx < end) return { index: i, side: 'right' };
    }
    return null;
  };

  const sameHover = (a: SideHover | null, b: SideHover | null) => a?.index === b?.index && a?.side === b?.side;

  const setHover = (h: SideHover | null) => {
    if (sameHover(h, hover)) return;
    hover = h;
    canvas.classList.toggle('side', !!h);
    actions.hover(h);
    draw();
  };

  const statusFor = (h: SideHover | null) => {
    const letter = h ? slots[h.index]?.letter : undefined;
    if (!h || !letter) return;
    actions.status(`${describeSide(letter, h.side)}  ·  drag: class, Alt-drag: ${letter.name} only, double-click: reset`);
  };

  canvas.addEventListener('pointermove', (e) => {
    if (kernDrag) {
      if (!kernDrag.moved && Math.abs(e.clientX - kernDrag.startX) < 2) return;
      kernDrag.moved = true;
      const value = Math.round(kernDrag.from + (e.clientX - kernDrag.startX) / kernDrag.scale);
      actions.kern(kernDrag.key, value);
      kernStatus(kernDrag.index);
      return;
    }
    if (e.shiftKey) {
      const i = seamAt(toFontX(e.clientX));
      if (hover) setHover(null);
      setSeamHover(i);
      kernStatus(i);
      return;
    }
    if (seamHover !== null) setSeamHover(null);
    if (drag) {
      const slot = slots[drag.index];
      const letter = slot.letter!;
      const dx = (e.clientX - drag.startX) / drag.scale;
      if (!drag.moved && Math.abs(e.clientX - drag.startX) < 2) return;
      drag.moved = true;
      const offset = Math.round(drag.from + (drag.side === 'right' ? dx : -dx));
      actions.side(drag.scope, letter.name, drag.side, offset, false);
      statusFor(hover);
      return;
    }
    const h = sideAt(toFontX(e.clientX));
    setHover(h);
    statusFor(h);
  });

  canvas.addEventListener('pointerleave', () => {
    if (!drag) setHover(null);
    if (!kernDrag) setSeamHover(null);
  });

  const kernTarget = (i: number, alt: boolean) => {
    const { project, model } = getState();
    const a = slots[i].letter!.name, b = slots[i + 1].letter!.name;
    const scope: KernScope = alt ? 'glyph' : 'group';
    const key = kernKey(model, a, b, scope);
    // A new exception starts from the kerning the pair has now, so nothing jumps.
    const from = project.kerning?.[key] ?? (scope === 'glyph' ? kernBetween(project, model, a, b) : 0);
    return { key, from };
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.shiftKey) {
      const i = seamAt(toFontX(e.clientX));
      if (i === null) return;
      const { key, from } = kernTarget(i, e.altKey);
      kernDrag = { index: i, key, startX: e.clientX, from, scale, moved: false };
      canvas.setPointerCapture(e.pointerId);
      actions.begin();
      e.preventDefault();
      // The text box gives up the keyboard, so the next undo undoes the kerning, not the typing.
      if (document.activeElement === input) input.blur();
      return;
    }
    const h = sideAt(toFontX(e.clientX));
    if (!h) return;
    const letter = slots[h.index].letter!;
    const scope = e.altKey ? 'letter' : 'class';
    drag = { index: h.index, side: h.side, scope, startX: e.clientX, from: offsetIn(letter, h.side, scope), scale, moved: false };
    canvas.setPointerCapture(e.pointerId);
    actions.begin();
    e.preventDefault();
  });

  const endDrag = (e: PointerEvent) => {
    if (kernDrag) {
      kernDrag = null;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      actions.end();
      draw();
      return;
    }
    if (!drag) return;
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    actions.end();
    draw();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('dblclick', (e) => {
    if (e.shiftKey) {
      const i = seamAt(toFontX(e.clientX));
      if (i === null) return;
      actions.kern(kernTarget(i, e.altKey).key, undefined);
      kernStatus(i);
      return;
    }
    const h = sideAt(toFontX(e.clientX));
    const letter = h ? slots[h.index].letter : undefined;
    if (!h || !letter) return;
    actions.side(e.altKey ? 'letter' : 'class', letter.name, h.side, undefined, true);
    statusFor(h);
  });

  canvas.addEventListener('click', (e) => {
    if (e.shiftKey) return;
    const fx = toFontX(e.clientX);
    const hit = slots.find((s) => s.letter && fx >= s.x && fx < s.x + s.advance);
    if (hit) actions.select(hit.char);
  });
  input.addEventListener('input', () => actions.text(input.value));
  new ResizeObserver(() => draw()).observe(canvas);

  return {
    draw,
    setText: (text: string) => {
      if (input.value !== text) input.value = text;
    },
    /** Where everything is, in CSS pixels and font units. For the rhythm strip and for tests. */
    geometry: (): StripGeometry => ({
      scale, originX, baseY, xHeight: getState().model.metrics.xHeight,
      slots: slots.map((s) => ({ char: s.char, x: s.x, advance: s.advance, lsb: s.letter?.lsb ?? 0, width: s.letter?.width ?? 0, known: !!s.letter })),
    }),
    slots: () => slots,
  };
}
