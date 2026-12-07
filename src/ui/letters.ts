// The letter grid: every letter that exists, live, then the capitals and the figures
// (phase 7). Click to select.
// A dark border marks the letters the last edit changed (in shape or spacing). An
// orange name marks a letter that carries its own offsets.

import { pt } from '../core/geometry.ts';
import { colours, prepare, shapePath } from './draw.ts';
import type { State } from './state.ts';

export function createLetters(root: HTMLElement, getState: () => State, onSelect: (letter: string) => void) {
  const cells = new Map<string, { button: HTMLButtonElement; canvas: HTMLCanvasElement }>();

  const ensure = (name: string) => {
    let cell = cells.get(name);
    if (cell) return cell;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.dataset.letter = name;
    button.title = `Edit ${name}`;
    const canvas = document.createElement('canvas');
    const label = document.createElement('span');
    label.textContent = name;
    button.append(canvas, label);
    button.addEventListener('click', () => onSelect(name));
    root.append(button);
    cell = { button, canvas };
    cells.set(name, cell);
    return cell;
  };

  const draw = () => {
    const { model, selected, affected, project } = getState();
    const c = colours();
    const m = model.metrics;
    for (const letter of model.glyphs) {
      const { button, canvas } = ensure(letter.name);
      button.classList.toggle('selected', letter.name === selected);
      button.classList.toggle('affected', affected.has(letter.name));
      const own = project.letters[letter.name];
      const carries = !!own && (Object.keys(own.offsets ?? {}).length > 0 || Object.keys(own.spacing ?? {}).length > 0 || Object.keys(own.nodes ?? {}).length > 0);
      button.classList.toggle('offsets', carries);
      button.title = carries ? `Edit ${letter.name}. Carries its own offsets.` : `Edit ${letter.name}`;
      const { ctx, w, h } = prepare(canvas);
      // One scale for every cell, from the ascender and descender, so a change to the
      // capitals does not redraw the lowercase. A capital taller than the ascender runs
      // into the cell's margin (the editor shows it whole).
      const top = Math.max(m.ascender, m.xHeight + m.overshoot), bottom = Math.min(m.descender, -m.overshoot);
      const scale = Math.min((h - 8) / (top - bottom), (w - 8) / letter.advance);
      const ox = (w - letter.advance * scale) / 2, oy = 4 + top * scale + (h - 8 - (top - bottom) * scale) / 2;
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = c.fg;
      ctx.fill(shapePath(letter.contours, (p) => pt(ox + p.x * scale, oy - p.y * scale)), 'nonzero');
    }
  };

  return { draw };
}
