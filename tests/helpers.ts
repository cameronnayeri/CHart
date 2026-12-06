import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { loadBooleanEngine, type BooleanEngine } from '../src/core/boolean.ts';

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
