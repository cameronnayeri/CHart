import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { loadBooleanEngine, type BooleanEngine } from '../src/core/boolean.ts';
import { type Shape, bounds, pt, reverse, signedArea } from '../src/core/geometry.ts';

export const repoRoot = fileURLToPath(new URL('..', import.meta.url));

let engine: Promise<BooleanEngine> | null = null;
export function nodeEngine(): Promise<BooleanEngine> {
  return (engine ??= loadBooleanEngine({
    wasmBinary: readFileSync(join(repoRoot, 'node_modules/pathkit-wasm/bin/pathkit.wasm')),
  }));
}

/** Python from the fontmake virtual environment, if it has been set up. */
export const venvPython = [join(repoRoot, '.venv/bin/python'), join(repoRoot, '.venv/Scripts/python.exe')].find(existsSync) ?? null;

export interface FontReport {
  path: string;
  ok: boolean;
  problems: string[];
  tables: string[];
  names: Record<string, string | null>;
  cmap: Record<string, string>;
  unitsPerEm: number;
  glyphs: Record<string, { advance: number; area: number; bounds: number[] | null; contours: number }>;
  ots: { ok: boolean | null; log: string };
  /** Phase 6: facts an installer and a font menu read (check_font.py, install_checks). */
  install: { fsType: number; weightClass: number; fsSelection: number; macStyle: number; winAscent: number; winDescent: number; yMax: number; yMin: number; version: number };
  warnings: string[];
}

/** Runs scripts/check_font.py (fontTools + OTS) on compiled fonts. */
export function checkFonts(...paths: string[]): FontReport[] {
  if (!venvPython) throw new Error('No .venv. Run npm run setup:fontmake');
  let out: string;
  try {
    out = execFileSync(venvPython, [join(repoRoot, 'scripts/check_font.py'), ...paths], { encoding: 'utf8' });
  } catch (e) {
    out = (e as { stdout: string }).stdout; // exit code 1 still prints the report
  }
  return JSON.parse(out);
}

/** Playwright, when it is installed globally or in the project. Optional. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tryPlaywright(): any {
  for (const base of [join(repoRoot, 'package.json'), '/usr/lib/node_modules/', '/usr/local/lib/node_modules/']) {
    try {
      return createRequire(base)('playwright');
    } catch {
      // not here
    }
  }
  try {
    return createRequire(import.meta.url)('playwright');
  } catch {
    return null;
  }
}

/**
 * The n counter measured with boolean operations instead of rows: the white between
 * the stems, from the baseline to the x-height, keeping only the piece that opens onto
 * the baseline (the notch where the arch leaves the stem is a separate piece).
 * Used to check the spacing engine, which measures it another way.
 */
export function nCounterByBooleans(n: Shape, xHeight: number, engine: BooleanEngine): number {
  const ink = engine.union(n);
  const b = bounds(ink);
  const rect = (x0: number, y0: number, x1: number, y1: number) => ({
    start: pt(x0, y0),
    segs: [{ kind: 'line' as const, to: pt(x1, y0) }, { kind: 'line' as const, to: pt(x1, y1) }, { kind: 'line' as const, to: pt(x0, y1) }, { kind: 'line' as const, to: pt(x0, y0) }],
  });
  // Everything that is not ink: a large rectangle with the ink reversed into it.
  const paper: Shape = [rect(b.xMin - 100, b.yMin - 100, b.xMax + 100, b.yMax + 100), ...ink.map(reverse)];
  const white = engine.intersect([rect(b.xMin, 0, b.xMax, xHeight)], paper);
  // Pieces of white inside the box: the side spaces reach the box edges, the counter
  // sits on the baseline between them.
  const pieces = white.filter((c) => signedArea(c) > 0).map((c) => ({ c, box: bounds([c]) }));
  const counter = pieces.find((p) => p.box.yMin < 1 && p.box.xMin > b.xMin + 1 && p.box.xMax < b.xMax - 1);
  if (!counter) throw new Error('no counter found');
  return signedArea(counter.c);
}
