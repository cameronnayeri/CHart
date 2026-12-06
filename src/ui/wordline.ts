// A line of real words under the rhythm strip, drawn from the current letters and
// filtered to the letters that exist (PLAN.md, "Working with it"). With only n and o
// it reads "no on noon". Click a letter to select it.

import { pt, translate } from '../core/geometry.ts';
import { wordsFor } from '../core/words.ts';
import { colours, prepare, shapePath } from './draw.ts';
import type { State } from './state.ts';

export function createWordLine(canvas: HTMLCanvasElement, getState: () => State, onSelect: (letter: string) => void) {
  let placed: { char: string; x: number; advance: number }[] = [];
  let scale = 1, originX = 0;

  /** Words for the letters that exist, repeated in list order until the line is full. */
  const words = () => wordsFor(getState().model.letters.map((l) => l.name));

  const draw = () => {
    const { model } = getState();
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const m = model.metrics;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    placed = [];
    const list = words();
    if (!list.length) return;
    const pad = 10;
    const top = m.xHeight + m.overshoot, bottom = -m.overshoot;
    scale = (h - 2 * pad) / (top - bottom);
    originX = 12;
    const baseY = pad + top * scale;
    const room = (w - 2 * originX) / scale;
    let x = 0;
    outer: for (let k = 0; k < 400; k++) {
      const word = list[k % list.length];
      const width = [...word].reduce((s, ch) => s + model.byName[ch].advance, 0);
      if (x + width > room) break;
      for (const ch of word) {
        placed.push({ char: ch, x, advance: model.byName[ch].advance });
        x += model.byName[ch].advance;
      }
      x += model.space;
      if (x > room) break outer;
    }
    const map = (p: { x: number; y: number }) => pt(originX + p.x * scale, baseY - p.y * scale);
    ctx.fillStyle = c.fg;
    for (const p of placed) ctx.fill(shapePath(translate(model.byName[p.char].contours, p.x, 0), map), 'nonzero');
  };

  canvas.addEventListener('click', (e) => {
    const fx = (e.clientX - canvas.getBoundingClientRect().left - originX) / scale;
    const hit = placed.find((p) => fx >= p.x && fx < p.x + p.advance);
    if (hit) onSelect(hit.char);
  });
  new ResizeObserver(() => draw()).observe(canvas);

  return { draw, words };
}
