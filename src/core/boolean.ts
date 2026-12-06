// Overlap removal and intersection, using Skia PathOps compiled to WebAssembly (PathKit).
// Chosen in the phase 0 spike: see DECISIONS.md and spikes/boolean/RESULTS.md.
// Skia PathOps is also what fontmake uses for release builds (--overlaps-backend pathops),
// so the live font and the release font remove overlaps with the same algorithm.

import PathKitInit from 'pathkit-wasm/bin/pathkit.js';
import { type Shape, type Contour, type Seg, pt, cleanup, orient } from './geometry.ts';

export interface BooleanEngine {
  name: string;
  /** Remove overlaps under the nonzero rule. Holes (clockwise contours) are kept. */
  union(s: Shape): Shape;
  /** Area shared by a and b. */
  intersect(a: Shape, b: Shape): Shape;
}

/** Tidy and orient whatever an engine returns. */
export function tidyShape(contours: Contour[]): Shape {
  const out: Shape = [];
  for (const c of contours) {
    const cc = cleanup(c);
    if (cc) out.push(cc);
  }
  return orient(out);
}

// ---------- Skia PathOps through PathKit and CanvasKit ----------

// Verb numbers shared by PathKit and CanvasKit command arrays.
const MOVE = 0, LINE = 1, QUAD = 2, CUBIC = 4, CLOSE = 5;

export function toSkiaCmds(s: Shape): number[][] {
  const cmds: number[][] = [];
  for (const c of s) {
    cmds.push([MOVE, c.start.x, c.start.y]);
    for (const seg of c.segs) {
      if (seg.kind === 'line') cmds.push([LINE, seg.to.x, seg.to.y]);
      else cmds.push([CUBIC, seg.c1.x, seg.c1.y, seg.c2.x, seg.c2.y, seg.to.x, seg.to.y]);
    }
    cmds.push([CLOSE]);
  }
  return cmds;
}

export function fromSkiaCmds(cmds: ArrayLike<number>[] | number[]): Shape {
  // Accepts nested arrays (PathKit) or one flat array (CanvasKit).
  const nested: number[][] = Array.isArray(cmds[0]) || (cmds as ArrayLike<number>[])[0] instanceof Float32Array
    ? (cmds as ArrayLike<number>[]).map((c) => Array.from(c))
    : unflatten(cmds as number[]);
  const out: Contour[] = [];
  let cur: Contour | null = null;
  let last = pt(0, 0);
  for (const c of nested) {
    switch (c[0]) {
      case MOVE:
        if (cur) out.push(cur);
        cur = { start: pt(c[1], c[2]), segs: [] };
        last = cur.start;
        break;
      case LINE:
        cur!.segs.push({ kind: 'line', to: pt(c[1], c[2]) });
        last = pt(c[1], c[2]);
        break;
      case QUAD: {
        // elevate to cubic
        const q = pt(c[1], c[2]), to = pt(c[3], c[4]);
        const seg: Seg = {
          kind: 'cubic',
          c1: pt(last.x + (2 / 3) * (q.x - last.x), last.y + (2 / 3) * (q.y - last.y)),
          c2: pt(to.x + (2 / 3) * (q.x - to.x), to.y + (2 / 3) * (q.y - to.y)),
          to,
        };
        cur!.segs.push(seg);
        last = to;
        break;
      }
      case CUBIC:
        cur!.segs.push({ kind: 'cubic', c1: pt(c[1], c[2]), c2: pt(c[3], c[4]), to: pt(c[5], c[6]) });
        last = pt(c[5], c[6]);
        break;
      case CLOSE:
        if (cur) out.push(cur);
        cur = null;
        break;
      default:
        throw new Error(`Unsupported path verb ${c[0]}`);
    }
  }
  if (cur) out.push(cur);
  return tidyShape(out);
}

function unflatten(flat: number[]): number[][] {
  const out: number[][] = [];
  const size: Record<number, number> = { [MOVE]: 3, [LINE]: 3, [QUAD]: 5, [CUBIC]: 7, [CLOSE]: 1, 3: 6 };
  for (let i = 0; i < flat.length; ) {
    const n = size[flat[i]];
    if (!n) throw new Error(`Unknown verb ${flat[i]}`);
    out.push(flat.slice(i, i + n));
    i += n;
  }
  return out;
}

export type PathKitSource =
  | { wasmBinary: ArrayBuffer | Uint8Array } // Node: pass the file contents
  | { locateFile: (file: string) => string }; // browser: pass the wasm URL

/** Load PathKit once and return the engine. PathKit objects are freed after each call. */
export async function loadBooleanEngine(source: PathKitSource): Promise<BooleanEngine> {
  const PK = await PathKitInit(source);
  const make = (s: Shape) => {
    const p = PK.FromCmds(toSkiaCmds(s));
    p.setFillType(PK.FillType.WINDING);
    return p;
  };
  return {
    name: 'PathKit (Skia PathOps)',
    union(s) {
      if (s.length === 0) return [];
      const p = make(s);
      try {
        p.simplify();
        return fromSkiaCmds(p.toCmds());
      } finally {
        p.delete();
      }
    },
    intersect(a, b) {
      if (a.length === 0 || b.length === 0) return [];
      const pa = make(a), pb = make(b);
      try {
        pa.op(pb, PK.PathOp.INTERSECT);
        return fromSkiaCmds(pa.toCmds());
      } finally {
        pa.delete();
        pb.delete();
      }
    },
  };
}
