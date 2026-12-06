// The word strip: a line of text drawn from the current letters, on screen at all
// times. Click a letter to put it in the editor.
//
// Sidebearings live here (phase 2). Hover the white beside a letter to see its side,
// drag sideways to change it:
//   drag              the side class: every letter whose side is built from the same part
//   Alt-drag          this letter only
//   double-click      back to automatic (Alt: remove this letter's own offset)
// Dragging away from the letter opens the space, towards it closes it.

import { pt, translate } from '../core/geometry.ts';
import type { Letter, Model } from '../core/assemble.ts';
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

  const layout = (model: Model, text: string) => {
    slots = [];
    let x = 0;
    for (const char of text) {
      const letter = model.byName[char];
      // A letter that does not exist yet keeps its place, at the width of a space.
      const advance = letter ? letter.advance : model.space;
      slots.push({ char, x, advance, letter });
      x += advance;
    }
    return x;
  };

  const draw = () => {
    const { model, view, selected, text } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const m = model.metrics;
    const total = layout(model, text);
    const pad = 12;
    const top = Math.max(m.ascender, m.xHeight + m.overshoot), bottom = Math.min(m.descender, -m.overshoot);
    // While dragging, the scale stays put so the letters do not slide under the cursor.
    scale = drag ? drag.scale : Math.min((h - 2 * pad) / (top - bottom), total > 0 ? (w - 2 * pad) / total : 1);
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
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const h = sideAt(toFontX(e.clientX));
    if (!h) return;
    const letter = slots[h.index].letter!;
    const scope = e.altKey ? 'letter' : 'class';
    drag = { index: h.index, side: h.side, scope, startX: e.clientX, from: offsetIn(letter, h.side, scope), scale, moved: false };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  const endDrag = (e: PointerEvent) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const letter = slots[d.index]?.letter;
    if (d.moved && letter) actions.side(d.scope, letter.name, d.side, offsetIn(letter, d.side, d.scope), true);
    draw();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('dblclick', (e) => {
    const h = sideAt(toFontX(e.clientX));
    const letter = h ? slots[h.index].letter : undefined;
    if (!h || !letter) return;
    actions.side(e.altKey ? 'letter' : 'class', letter.name, h.side, undefined, true);
    statusFor(h);
  });

  canvas.addEventListener('click', (e) => {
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
