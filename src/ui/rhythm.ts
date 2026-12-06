// The rhythm strip, under the word strip and lined up with it (PLAN.md, "Working with it").
//
// Top row: a slice through the text at half the x-height. Stems and bowls are black
// bars, counters and gaps white, so uneven spacing shows as uneven bars without reading.
//
// Bottom row: the white between each pair of letters as the spacing engine counts it,
// as a bar whose height is that area. The line is the ideal (twice the target). A bar
// further from it than the gap tolerance is drawn in the colour for changed values:
// that is a gap someone has moved by hand, or a hold.

import { GAP_TOLERANCE, gapArea, inkRuns } from '../core/spacing.ts';
import type { Letter } from '../core/assemble.ts';
import { colours, hLine, prepare } from './draw.ts';
import type { SideHover, State } from './state.ts';
import type { StripGeometry, Slot } from './strip.ts';

export function createRhythm(canvas: HTMLCanvasElement, getState: () => State, getStrip: () => { geometry: StripGeometry; slots: Slot[] }) {
  // Slices are cached per letter object, so a rebuild recomputes only what changed.
  const slices = new WeakMap<Letter, [number, number][]>();
  let hover: SideHover | null = null;

  const slice = (l: Letter, y: number) => {
    let s = slices.get(l);
    if (!s) slices.set(l, (s = inkRuns(l.contours, y)));
    return s;
  };

  const draw = () => {
    const { model, view } = getState();
    canvas.classList.toggle('hidden', !view.rhythm);
    if (!view.rhythm) return;
    const { ctx, w, h } = prepare(canvas);
    const c = colours();
    const { geometry: g, slots } = getStrip();
    const X = (fx: number) => g.originX + fx * g.scale;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 1;

    // Slice at half the x-height.
    const sliceTop = 4, sliceH = 10;
    ctx.fillStyle = c.fg;
    for (const s of slots) {
      if (!s.letter) continue;
      for (const [a, b] of slice(s.letter, model.metrics.xHeight / 2)) {
        const x0 = X(s.x + a), x1 = X(s.x + b);
        ctx.fillRect(x0, sliceTop, Math.max(1, x1 - x0), sliceH);
      }
    }

    // White between letters, as bars. Full height is three times the ideal gap.
    const { zone, target } = model.spacing;
    const H = zone.top - zone.bottom;
    const ideal = 2 * target;
    const barBase = h - 3, barRoom = h - sliceTop - sliceH - 8;
    const unit = ideal > 0 ? barRoom / (1.5 * ideal) : 0;
    ctx.strokeStyle = c.line;
    hLine(ctx, barBase - ideal * unit, 0, w);
    for (let i = 0; i + 1 < slots.length; i++) {
      const a = slots[i], b = slots[i + 1];
      if (!a.letter || !b.letter) continue;
      const area = gapArea(a.letter.sides.right.measure, b.letter.sides.left.measure, a.advance);
      const off = Math.abs(area - ideal) / H > GAP_TOLERANCE;
      const hovered = hover && ((hover.index === i && hover.side === 'right') || (hover.index === i + 1 && hover.side === 'left'));
      const xa = X(a.x + a.letter.lsb + a.letter.width), xb = X(b.x + b.letter.lsb);
      const mid = (xa + xb) / 2, half = Math.max(2, Math.min(6, (xb - xa) / 2 - 1));
      const top = barBase - Math.max(0, area) * unit;
      ctx.fillStyle = hovered ? c.select : off ? c.changed : c.fg;
      ctx.fillRect(Math.round(mid - half), Math.round(top), Math.round(2 * half), Math.max(1, Math.round(barBase - top)));
    }
  };

  return {
    draw,
    setHover(h: SideHover | null) {
      hover = h;
      draw();
    },
  };
}
