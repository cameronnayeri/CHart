// Test shapes for the boolean spike. Each case names the operation, the expected
// filled area (exact where geometry allows, otherwise measured by grid sampling)
// and the expected number of contours after the operation.

import { type Shape, type Contour, pt, line, cubic, reverse, sampledArea, shapeArea, flatten, winding, bounds } from '../../src/core/geometry.ts';
import { nStem, nArch } from '../../src/core/font.ts';

export interface Case {
  name: string;
  op: 'union' | 'intersect';
  a: Shape;
  b?: Shape;
  /** Expected filled area of the result. */
  area: number;
  /** How the expected area was found. Sampled areas carry a small grid error. */
  areaSource: 'exact' | 'sampled';
  /** Accepted contour counts. */
  contours: number[];
}

const K = 0.5522847498; // cubic circle constant

export function rect(x0: number, y0: number, x1: number, y1: number): Contour {
  return { start: pt(x0, y0), segs: [line(x1, y0), line(x1, y1), line(x0, y1), line(x0, y0)] };
}

/** Counter-clockwise ellipse from four cubics, nodes at the extremes. */
export function ellipse(cx: number, cy: number, rx: number, ry: number): Contour {
  const kx = rx * K, ky = ry * K;
  return {
    start: pt(cx + rx, cy),
    segs: [
      cubic(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
      cubic(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
      cubic(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
      cubic(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
    ],
  };
}

/** Deterministic pseudo-random numbers so the stress case is the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const circleArea = (r: number) => shapeArea([ellipse(0, 0, r, r)]);

export function buildCases(): Case[] {
  const cases: Case[] = [];
  const sampled = (s: Shape) => sampledArea(s, 0.5);

  cases.push({ name: 'Overlapping rectangles', op: 'union', a: [rect(0, 0, 100, 100), rect(50, 0, 150, 100)], area: 15000, areaSource: 'exact', contours: [1] });

  cases.push({ name: 'Rectangles sharing an edge', op: 'union', a: [rect(0, 0, 100, 100), rect(100, 0, 200, 100)], area: 20000, areaSource: 'exact', contours: [1] });

  cases.push({ name: 'Shape inside another', op: 'union', a: [rect(0, 0, 300, 300), ellipse(150, 150, 60, 40)], area: 90000, areaSource: 'exact', contours: [1] });

  const n: Shape = [nStem, nArch];
  cases.push({ name: 'n: stem plus arch', op: 'union', a: n, area: sampled(n), areaSource: 'sampled', contours: [1] });

  const twoCircles: Shape = [ellipse(0, 0, 100, 100), ellipse(120, 0, 100, 100)];
  cases.push({ name: 'Overlapping circles', op: 'union', a: twoCircles, area: sampled(twoCircles), areaSource: 'sampled', contours: [1] });

  const tangent: Shape = [ellipse(0, 0, 100, 100), ellipse(200, 0, 100, 100)];
  cases.push({ name: 'Circles touching at one point', op: 'union', a: tangent, area: 2 * circleArea(100), areaSource: 'exact', contours: [1, 2] });

  const dup: Shape = [ellipse(0, 0, 100, 100), ellipse(0.001, 0, 100, 100)];
  cases.push({ name: 'Near-duplicate circles (0.001 apart)', op: 'union', a: dup, area: circleArea(100), areaSource: 'exact', contours: [1] });

  const exact: Shape = [ellipse(0, 0, 100, 100), ellipse(0, 0, 100, 100)];
  cases.push({ name: 'Identical circles', op: 'union', a: exact, area: circleArea(100), areaSource: 'exact', contours: [1] });

  // An e: round with a counter (hole), crossbar across the counter splits it in two.
  const eShape: Shape = [ellipse(250, 250, 250, 260), reverse(ellipse(250, 250, 170, 185)), rect(70, 230, 430, 290)];
  cases.push({ name: 'e: round with counter plus crossbar', op: 'union', a: eShape, area: sampled(eShape), areaSource: 'sampled', contours: [3] });

  // A curve passing exactly through a rectangle corner.
  const corner: Shape = [rect(0, 0, 100, 100), ellipse(100 + 100, 100, 100, 100)];
  cases.push({ name: 'Circle through a rectangle corner', op: 'union', a: corner, area: sampled(corner), areaSource: 'sampled', contours: [1, 2] });

  // Figure-of-eight contour: one contour crossing itself.
  const eight: Contour = { start: pt(0, 0), segs: [line(100, 100), line(100, 0), line(0, 100), line(0, 0)] };
  cases.push({ name: 'Self-crossing contour', op: 'union', a: [eight], area: 5000, areaSource: 'exact', contours: [2] });

  // 40 random ellipses, some overlapping, with a few reversed to make holes.
  const r = rng(7);
  const blobs: Shape = [];
  for (let i = 0; i < 40; i++) {
    const e = ellipse(r() * 600, r() * 600, 20 + r() * 80, 20 + r() * 80);
    blobs.push(e);
  }
  cases.push({ name: '40 random overlapping ellipses', op: 'union', a: blobs, area: sampledArea(blobs, 1), areaSource: 'sampled', contours: [] });

  // Two shapes sharing one identical curved edge: a circle and the right half of the same circle.
  const full = ellipse(0, 0, 100, 100);
  const half: Contour = { start: pt(0, -100), segs: [full.segs[3], full.segs[0], line(0, -100)] };
  cases.push({ name: 'Shared curved edge', op: 'union', a: [full, half], area: circleArea(100), areaSource: 'exact', contours: [1] });

  // Overlap of only 0.01 units.
  cases.push({ name: 'Sliver overlap (0.01 units)', op: 'union', a: [rect(0, 0, 100, 100), rect(99.99, 0, 200, 100)], area: 20000, areaSource: 'exact', contours: [1] });

  // The same n stacked ten times, as repeated parts would be.
  const stack: Shape = Array.from({ length: 10 }, () => [nStem, nArch]).flat();
  cases.push({ name: 'Ten identical copies of the n', op: 'union', a: stack, area: sampled(n), areaSource: 'sampled', contours: [1] });

  // A hairline 0.05 units wide crossing a stem.
  cases.push({ name: 'Hairline 0.05 units wide', op: 'union', a: [rect(0, 0, 100, 100), rect(-50, 50, 150, 50.05)], area: 10000 + 100 * 0.05, areaSource: 'exact', contours: [1] });

  // Spacing primitive: the part of the n inside a vertical strip at its left edge.
  const strip = [rect(0, -10, 120, 510)];
  const nStrip = sampledArea([rect(70, 0, 120, 500)], 0.5); // only the stem reaches x < 120
  cases.push({ name: 'n intersected with a strip', op: 'intersect', a: n, b: strip, area: nStrip, areaSource: 'sampled', contours: [1] });

  const lens = [ellipse(0, 0, 100, 100)], lens2 = [ellipse(120, 0, 100, 100)];
  cases.push({ name: 'Circle intersected with circle', op: 'intersect', a: lens, b: lens2, area: sampledIntersection(lens[0], lens2[0]), areaSource: 'sampled', contours: [1] });

  return cases;
}

/** Area inside both contours, by grid sampling. */
function sampledIntersection(a: Contour, b: Contour): number {
  const pa = [flatten(a, 64)], pb = [flatten(b, 64)];
  const box = bounds([a]);
  let n = 0;
  for (let y = box.yMin + 0.25; y < box.yMax; y += 0.5)
    for (let x = box.xMin + 0.25; x < box.xMax; x += 0.5)
      if (winding(pa, pt(x, y)) !== 0 && winding(pb, pt(x, y)) !== 0) n++;
  return n * 0.25;
}
