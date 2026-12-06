// Canvas helpers shared by the editor, the word strip and the letter cells.

import type { Pt, Shape } from '../core/geometry.ts';

export type Map = (p: Pt) => Pt;

/** A theme colour or font setting, read from the same CSS variables the page uses. */
export const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export interface Colours {
  fg: string;
  bg: string;
  line: string;
  muted: string;
  fill: string;
  select: string;
  changed: string;
  font: string;
}

export function colours(): Colours {
  return {
    fg: css('--fg'), bg: css('--bg'), line: css('--line'), muted: css('--muted'), fill: css('--fill'),
    select: css('--select'), changed: css('--changed'), font: `${css('--size')} ${css('--mono')}`,
  };
}

/** Size the backing store to the element and the screen's pixel ratio. Returns CSS pixel size. */
export function prepare(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

export function shapePath(s: Shape, map: Map): Path2D {
  const path = new Path2D();
  for (const c of s) {
    const a = map(c.start);
    path.moveTo(a.x, a.y);
    for (const seg of c.segs) {
      const to = map(seg.to);
      if (seg.kind === 'line') path.lineTo(to.x, to.y);
      else {
        const c1 = map(seg.c1), c2 = map(seg.c2);
        path.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y);
      }
    }
    path.closePath();
  }
  return path;
}

/** Crisp 1 px lines sit on half pixels. */
export const snap = (v: number) => Math.round(v) + 0.5;

export function hLine(ctx: CanvasRenderingContext2D, y: number, x0: number, x1: number) {
  ctx.beginPath();
  ctx.moveTo(x0, snap(y));
  ctx.lineTo(x1, snap(y));
  ctx.stroke();
}

export function vLine(ctx: CanvasRenderingContext2D, x: number, y0: number, y1: number) {
  ctx.beginPath();
  ctx.moveTo(snap(x), y0);
  ctx.lineTo(snap(x), y1);
  ctx.stroke();
}
