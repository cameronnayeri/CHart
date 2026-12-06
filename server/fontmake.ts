// Finds and runs fontmake for release builds.
// fontmake lives in a Python virtual environment at .venv (see scripts/setup-fontmake.sh),
// or wherever the FONTMAKE environment variable points.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface FontmakeInfo {
  available: boolean;
  path: string | null;
  version: string | null;
}

export async function findFontmake(repoRoot: string): Promise<FontmakeInfo> {
  const candidates = [
    process.env.FONTMAKE,
    join(repoRoot, '.venv', 'bin', 'fontmake'),
    join(repoRoot, '.venv', 'Scripts', 'fontmake.exe'),
    'fontmake',
  ].filter((c): c is string => !!c);
  for (const path of candidates) {
    if (path !== 'fontmake' && !existsSync(path)) continue;
    try {
      const { stdout } = await run(path, ['--version'], { timeout: 30_000 });
      return { available: true, path, version: stdout.trim() };
    } catch {
      // try the next one
    }
  }
  return { available: false, path: null, version: null };
}

export interface BuildResult {
  ok: boolean;
  outputs: string[];
  log: string;
}

/**
 * Compile a UFO to OTF and TTF with overlaps removed by Skia PathOps,
 * the same engine the app uses for its live font.
 */
export async function buildWithFontmake(fontmake: string, ufoPath: string, outDir: string): Promise<BuildResult> {
  const args = ['-u', ufoPath, '-o', 'otf', 'ttf', '--output-dir', outDir, '--overlaps-backend', 'pathops'];
  try {
    const { stdout, stderr } = await run(fontmake, args, { timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
    const outputs = existsSync(outDir) ? readdirSync(outDir).filter((f) => /\.(otf|ttf)$/.test(f)).map((f) => join(outDir, f)) : [];
    return { ok: true, outputs, log: (stdout + stderr).trim() };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    return { ok: false, outputs: [], log: [err.message, err.stdout, err.stderr].filter(Boolean).join('\n') };
  }
}
