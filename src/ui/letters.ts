// The letter grid: every letter that exists, live, then the capitals and the figures
// (phase 7), then the marks, punctuation and symbols and the accented letters (phase 8).
// Click to select.
// A dark border marks the letters the last edit changed (in shape or spacing). An
// orange name marks a letter that carries its own offsets.
//
// Phase 8: over two hundred cells do not all fit in a frame, and most are scrolled out of
// sight. The lowercase, capitals and figures are drawn on every change, as before; the
// other glyphs are drawn when their cell is on screen (or about to be), and a cell out of
// sight is drawn when it scrolls in. The model builds those glyphs only when they are
// drawn (assemble.ts).

import { pt } from '../core/geometry.ts';
import { CAPS, FIGURES, LETTERS } from '../core/assemble.ts';
import { ACCENTED } from '../core/accents.ts';
import { colours, prepare, shapePath } from './draw.ts';
import type { State } from './state.ts';

const ALWAYS = new Set<string>([...LETTERS, ...CAPS, ...FIGURES]);

export function createLetters(root: HTMLElement, getState: () => State, onSelect: (letter: string) => void) {
  const cells = new Map<string, { button: HTMLButtonElement; canvas: HTMLCanvasElement }>();
  /** Cells on screen, or within a few rows of it. */
  const visible = new Set<string>();
  /** Cells whose drawing is out of date because they were out of sight. */
  const stale = new Set<string>();
  const started = { symbols: false, accented: false };

  const heading = (text: string) => {
    const h = document.createElement('div');
    h.className = 'cell-group';
    h.textContent = text;
    root.append(h);
  };

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const name = (e.target as HTMLElement).dataset.letter!;
      if (e.isIntersecting) visible.add(name);
      else visible.delete(name);
    }
    for (const name of [...stale]) if (visible.has(name)) paint(name);
  }, { rootMargin: '300px 0px' });

  const ensure = (name: string) => {
    let cell = cells.get(name);
    if (cell) return cell;
    if (!ALWAYS.has(name) && !ACCENTED[name] && !started.symbols) {
      started.symbols = true;
      heading('Marks, punctuation, symbols');
    }
    if (ACCENTED[name] && !started.accented) {
      started.accented = true;
      heading('Accented');
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cell';
    button.dataset.letter = name;
    button.title = `Edit ${name}`;
    const canvas = document.createElement('canvas');
    const label = document.createElement('span');
    // The capital marks have names, not characters: the name is shown short.
    label.textContent = name.endsWith('.case') ? `${name.slice(0, -5).replace(/comb$/, '')}.c` : name;
    button.append(canvas, label);
    button.addEventListener('click', () => onSelect(name));
    root.append(button);
    io.observe(button);
    cell = { button, canvas };
    cells.set(name, cell);
    return cell;
  };

  const paint = (name: string) => {
    stale.delete(name);
    const { model } = getState();
    const letter = model.byName[name];
    const { canvas } = ensure(name);
    const c = colours();
    const m = model.metrics;
    const { ctx, w, h } = prepare(canvas);
    // One scale for every cell, from the ascender and descender, so a change to the
    // capitals does not redraw the lowercase. A capital taller than the ascender runs
    // into the cell's margin (the editor shows it whole). A mark has no advance: it is
    // drawn at its place over x = 0, in the middle of the cell.
    const top = Math.max(m.ascender, m.xHeight + m.overshoot), bottom = Math.min(m.descender, -m.overshoot);
    const scale = Math.min((h - 8) / (top - bottom), letter.advance > 0 ? (w - 8) / letter.advance : Infinity);
    const ox = (w - letter.advance * scale) / 2, oy = 4 + top * scale + (h - 8 - (top - bottom) * scale) / 2;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = c.fg;
    ctx.fill(shapePath(letter.contours, (p) => pt(ox + p.x * scale, oy - p.y * scale)), 'nonzero');
  };

  const draw = () => {
    const { model, selected, affected, project } = getState();
    for (const name of model.names) {
      const { button } = ensure(name);
      button.classList.toggle('selected', name === selected);
      button.classList.toggle('affected', affected.has(name));
      const own = project.letters[name];
      const carries = !!own && (Object.keys(own.offsets ?? {}).length > 0 || Object.keys(own.spacing ?? {}).length > 0 || Object.keys(own.nodes ?? {}).length > 0);
      button.classList.toggle('offsets', carries);
      button.title = carries ? `Edit ${name}. Carries its own offsets.` : `Edit ${name}`;
      if (ALWAYS.has(name) || visible.has(name)) paint(name);
      else stale.add(name);
    }
  };

  return {
    draw,
    /** Names of the cells on screen or about to be. */
    visible: () => visible,
  };
}
