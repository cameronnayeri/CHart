// The word strip: a line of text drawn from the current letters, on screen at all
// times. Click a letter to put it in the editor. Sidebearing handles and the rhythm
// strip arrive in phase 2.

import { pt, translate } from '../core/geometry.ts';
import { colours, hLine, prepare, shapePath } from './draw.ts';
import type { State } from './state.ts';

interface Slot {
  char: string;
  x: number;
  advance: number;
  known: boolean;
}

export function createStrip(canvas: HTMLCanvasElement, input: HTMLInputElement, getState: () => State, onSelect: (letter: string) => void, onText: (text: string) => void) {
  let slots: Slot[] = [];
  let scale = 1, originX = 0;

  const layout = () => {
    const { model, text } = getState();
    slots = [];
    let x = 0;
    for (const char of text) {
      const letter = model.byName[char];
      // A letter that does not exist yet keeps its place, at the width of a space.
      const advance = letter ? letter.advance : model.space;
      slots.push({ char, x, advance, known: !!letter });
      x += advance;
    }
    return x;
  };

  const draw = () => {
    const { model, view, selected } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const m = model.metrics;
    const total = layout();
    const pad = 12;
    const top = Math.max(m.ascender, m.xHeight + m.overshoot), bottom = Math.min(m.descender, -m.overshoot);
    scale = Math.min((h - 2 * pad) / (top - bottom), total > 0 ? (w - 2 * pad) / total : 1);
    originX = pad;
    const baseY = pad + top * scale + (h - 2 * pad - (top - bottom) * scale) / 2;
    const map = (p: { x: number; y: number }) => pt(originX + p.x * scale, baseY - p.y * scale);

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;
    ctx.font = c.font;

    if (view.white && total > 0) {
      const a = map(pt(0, m.xHeight)), b = map(pt(total, 0));
      ctx.fillStyle = c.fg;
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    if (view.guides) {
      ctx.strokeStyle = c.line;
      hLine(ctx, baseY, 0, w);
      hLine(ctx, baseY - m.xHeight * scale, 0, w);
    }
    for (const slot of slots) {
      const letter = model.byName[slot.char];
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
      if (slot.char === selected) {
        ctx.strokeStyle = c.select;
        const y = baseY + Math.max(m.overshoot * scale, 0) + 5;
        hLine(ctx, y, map(pt(slot.x + letter.lsb, 0)).x, map(pt(slot.x + letter.lsb + letter.width, 0)).x);
      }
    }
  };

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const fx = (e.clientX - r.left - originX) / scale;
    const hit = slots.find((s) => s.known && fx >= s.x && fx < s.x + s.advance);
    if (hit) onSelect(hit.char);
  });
  input.addEventListener('input', () => onText(input.value));
  new ResizeObserver(() => draw()).observe(canvas);

  return {
    draw,
    setText: (text: string) => {
      if (input.value !== text) input.value = text;
    },
  };
}
