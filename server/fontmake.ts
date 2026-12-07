// Finds and runs fontmake for release builds.
// fontmake lives in a Python virtual environment at .venv (see scripts/setup-fontmake.sh),
// or wherever the FONTMAKE environment variable points.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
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

/**
 * Compile a designspace to a variable TTF (phase 9). Overlaps stay, as variable fonts
 * keep them, flagged so renderers fill them as one shape. The file is named from the
 * designspace: `<name>.designspace` gives `<name>-VF.ttf`.
 */
export async function buildVariableWithFontmake(fontmake: string, designspacePath: string, outDir: string): Promise<BuildResult> {
  const args = ['-m', designspacePath, '-o', 'variable', '--output-dir', outDir];
  const name = basename(designspacePath).replace(/\.designspace$/, '') + '-VF.ttf';
  try {
    const { stdout, stderr } = await run(fontmake, args, { timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });
    const outputs = existsSync(join(outDir, name)) ? [join(outDir, name)] : [];
    return { ok: outputs.length > 0, outputs, log: (stdout + stderr).trim() };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    return { ok: false, outputs: [], log: [err.message, err.stdout, err.stderr].filter(Boolean).join('\n') };
  }
}

export interface CheckResult {
  path: string;
  ok: boolean;
  problems: string[];
  warnings: string[];
}

/**
 * Run scripts/check_font.py (fontTools and OTS, with the install checks of phase 6)
 * on compiled fonts, with the Python next to fontmake. Null when there is none.
 */
export async function checkReleaseFonts(repoRoot: string, paths: string[]): Promise<CheckResult[] | null> {
  const python = [join(repoRoot, '.venv', 'bin', 'python'), join(repoRoot, '.venv', 'Scripts', 'python.exe')].find(existsSync);
  if (!python || !paths.length) return null;
  let stdout: string;
  try {
    ({ stdout } = await run(python, [join(repoRoot, 'scripts', 'check_font.py'), ...paths], { timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }));
  } catch (e) {
    stdout = (e as { stdout?: string }).stdout ?? '[]'; // exit code 1 still prints the report
  }
  try {
    return (JSON.parse(stdout) as CheckResult[]).map((r) => ({ path: r.path, ok: r.ok, problems: r.problems, warnings: r.warnings ?? [] }));
  } catch {
    return null;
  }
}
