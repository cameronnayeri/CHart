// Three boolean engines behind one interface, for the phase 0 spike.
// Each converts our Shape to its own path type, runs the operation and converts back.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
/// <reference types="paper" />
import paperCore from 'paper/dist/paper-core.js';
import CanvasKitInit from 'canvaskit-wasm/bin/canvaskit.js';
import { type Shape, type Contour, pt } from '../../src/core/geometry.ts';
import { type BooleanEngine, loadBooleanEngine, toSkiaCmds, fromSkiaCmds, tidyShape } from '../../src/core/boolean.ts';

const pkg = (p: string) => fileURLToPath(new URL(`../../node_modules/${p}`, import.meta.url));

export type { BooleanEngine };

export async function pathkitEngine(): Promise<BooleanEngine> {
  return loadBooleanEngine({ wasmBinary: readFileSync(pkg('pathkit-wasm/bin/pathkit.wasm')) });
}

export async function canvaskitEngine(): Promise<BooleanEngine> {
  const CK = await CanvasKitInit({ wasmBinary: readFileSync(pkg('canvaskit-wasm/bin/canvaskit.wasm')) });
  const make = (s: Shape) => {
    const p = CK.Path.MakeFromCmds(toSkiaCmds(s).flat())!;
    p.setFillType(CK.FillType.Winding);
    return p;
  };
  return {
    name: 'CanvasKit (Skia PathOps)',
    union(s) {
      const p = make(s);
      // 0.42 ships the binding as _makeSimplified without the public wrapper
      const r = (p.makeSimplified ?? p._makeSimplified).call(p);
      const out = r ? fromSkiaCmds(Array.from(r.toCmds() as Float32Array) as number[]) : [];
      p.delete();
      r?.delete();
      return out;
    },
    intersect(a, b) {
      const pa = make(a), pb = make(b);
      const r = CK.Path.MakeFromOp(pa, pb, CK.PathOp.Intersect);
      const out = r ? fromSkiaCmds(Array.from(r.toCmds() as Float32Array) as number[]) : [];
      pa.delete();
      pb.delete();
      r?.delete();
      return out;
    },
  };
}

// ---------- paper.js ----------

export async function paperEngine(): Promise<BooleanEngine> {
  const pp = paperCore as unknown as typeof paper;
  (paperCore as unknown as paper.PaperScope).setup(new pp.Size(1, 1));
  const P = (x: number, y: number) => new pp.Point(x, y);

  const toPaper = (s: Shape): paper.CompoundPath => {
    const children = s.map((c) => {
      const path = new pp.Path({ insert: false });
      path.moveTo(P(c.start.x, c.start.y));
      for (const seg of c.segs) {
        if (seg.kind === 'line') path.lineTo(P(seg.to.x, seg.to.y));
        else path.cubicCurveTo(P(seg.c1.x, seg.c1.y), P(seg.c2.x, seg.c2.y), P(seg.to.x, seg.to.y));
      }
      // paper keeps the closing point as a duplicate segment: merge it into the first
      const first = path.firstSegment, last = path.lastSegment;
      if (path.segments.length > 1 && first.point.getDistance(last.point) < 1e-9) {
        first.handleIn = last.handleIn;
        last.remove();
      }
      path.closed = true;
      return path;
    });
    return new pp.CompoundPath({ children, fillRule: 'nonzero', insert: false });
  };

  const fromPaper = (item: paper.PathItem): Shape => {
    const paths: paper.Path[] = item instanceof pp.CompoundPath ? (item.children as paper.Path[]) : [item as paper.Path];
    const out: Contour[] = [];
    for (const path of paths) {
      const segs = path.segments;
      if (segs.length < 2) continue;
      const c: Contour = { start: pt(segs[0].point.x, segs[0].point.y), segs: [] };
      for (let i = 0; i < segs.length; i++) {
        const a = segs[i], b = segs[(i + 1) % segs.length];
        const straight = a.handleOut.isZero() && b.handleIn.isZero();
        if (straight) c.segs.push({ kind: 'line', to: pt(b.point.x, b.point.y) });
        else
          c.segs.push({
            kind: 'cubic',
            c1: pt(a.point.x + a.handleOut.x, a.point.y + a.handleOut.y),
            c2: pt(b.point.x + b.handleIn.x, b.point.y + b.handleIn.y),
            to: pt(b.point.x, b.point.y),
          });
      }
      out.push(c);
    }
    return tidyShape(out);
  };

  return {
    name: 'paper.js',
    union(s) {
      // Uniting with an empty path resolves the compound path's own overlaps under its fill rule.
      const r = toPaper(s).unite(new pp.Path({ insert: false }), { insert: false });
      return fromPaper(r);
    },
    intersect(a, b) {
      return fromPaper(toPaper(a).intersect(toPaper(b), { insert: false }));
    },
  };
}

export async function allEngines(): Promise<BooleanEngine[]> {
  return [await pathkitEngine(), await canvaskitEngine(), await paperEngine()];
}
