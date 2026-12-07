// Local file server for the app. Reads and writes the project folder and runs release builds.
// Mounted inside the Vite dev server (see vite.config.ts) and also runnable on its own
// (server/index.ts). It only ever touches files inside the project folder.
//
// Phase 6: every font is a folder under the projects folder. The server has one open
// at a time; it can open another, create one, or save the open one as a copy, and it
// remembers the last one opened in `<projects folder>/.chart-last`.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { findFontmake, buildWithFontmake, buildVariableWithFontmake, checkReleaseFonts, type FontmakeInfo } from './fontmake.ts';

export interface ApiOptions {
  /** Folder holding project.json, snapshots/ and exports/: the one open at start. */
  projectDir: string;
  /** Folder holding every project folder. Without it, only projectDir can be open. */
  projectsRoot?: string;
  /** Repository root, used to find the fontmake virtual environment. */
  repoRoot: string;
}

type Next = (err?: unknown) => void;

/** Resolve a path inside the project folder, or null if it would escape it. */
export function safePath(projectDir: string, rel: string): string | null {
  const root = resolve(projectDir);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

function readBody(req: IncomingMessage, limit = 64 * 1024 * 1024): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        fail(new Error('Request body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

let tmpCounter = 0;

/** Write a file whole: to a temporary file first, then renamed over the old one. */
async function writeWhole(full: string, data: Buffer | string) {
  await mkdir(dirname(full), { recursive: true });
  const tmp = `${full}.tmp-${process.pid}-${++tmpCounter}`;
  try {
    await writeFile(tmp, data);
    await rename(tmp, full);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

async function writeInside(projectDir: string, rel: string, data: Buffer | string): Promise<string> {
  const full = safePath(projectDir, rel);
  if (!full) throw Object.assign(new Error(`Path is outside the project folder: ${rel}`), { status: 403 });
  await writeWhole(full, data);
  return full;
}

const LAST = '.chart-last';

/** A project folder name: starts with a letter or digit, then letters, digits, spaces, dots, hyphens and underscores, 64 at most. */
export const validProjectName = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z0-9][\w .-]{0,63}$/.test(name) && !name.endsWith(' ') && !name.endsWith('.');

/** The folder to open at start: the one asked for, else the last one opened, else `untitled`. */
export function initialProject(projectsRoot: string, asked: string | undefined): string {
  if (asked) return resolve(asked);
  try {
    const last = readFileSync(join(projectsRoot, LAST), 'utf8').trim();
    if (validProjectName(last) && existsSync(join(projectsRoot, last))) return resolve(projectsRoot, last);
  } catch {
    // none remembered
  }
  return resolve(projectsRoot, 'untitled');
}

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

export function createApi(opts: ApiOptions) {
  let projectDir = resolve(opts.projectDir);
  const projectsRoot = opts.projectsRoot ? resolve(opts.projectsRoot) : null;

  /** The folder for a project name, checked. */
  const folderOf = (name: unknown): string => {
    if (!projectsRoot) throw fail(400, 'No projects folder: only one project can be open');
    if (!validProjectName(name)) throw fail(400, `Not a usable folder name: ${JSON.stringify(name)}`);
    return join(projectsRoot, name);
  };
  const switchTo = async (dir: string) => {
    projectDir = dir;
    if (projectsRoot) await writeWhole(join(projectsRoot, LAST), basename(dir) + '\n');
  };
  const listProjects = async () => {
    if (!projectsRoot) return [{ name: basename(projectDir), family: null, modified: null }];
    const out: { name: string; family: string | null; modified: string | null }[] = [];
    for (const e of await readdir(projectsRoot, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || !validProjectName(e.name)) continue;
      const file = join(projectsRoot, e.name, 'project.json');
      try {
        const info = await stat(file);
        let family: string | null = null;
        try {
          family = JSON.parse(await readFile(file, 'utf8'))?.font?.family ?? null;
        } catch {
          // unreadable: still listed, the app opens it as far as it can
        }
        out.push({ name: e.name, family, modified: info.mtime.toISOString() });
      } catch {
        // no project.json: not a project folder
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  let fontmake: Promise<FontmakeInfo> | null = null;
  const getFontmake = () => (fontmake ??= findFontmake(opts.repoRoot));

  return async function api(req: IncomingMessage, res: ServerResponse, next?: Next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next ? next() : send(res, 404, { error: 'Not found' });
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'GET /api/status') {
        return send(res, 200, { projectDir, project: basename(projectDir), fontmake: await getFontmake() });
      }

      if (route === 'GET /api/projects') {
        return send(res, 200, { current: basename(projectDir), projects: await listProjects() });
      }

      // POST /api/projects/open { name }
      if (route === 'POST /api/projects/open') {
        const { name } = JSON.parse((await readBody(req)).toString('utf8'));
        const dir = folderOf(name);
        if (!existsSync(join(dir, 'project.json'))) throw fail(404, `No project called ${name}`);
        await switchTo(dir);
        return send(res, 200, { ok: true, current: name });
      }

      // POST /api/projects/create { name, project }: a new folder holding this project.json
      // POST /api/projects/save-as { name }: a copy of the open folder, without its exports
      if (route === 'POST /api/projects/create' || route === 'POST /api/projects/save-as') {
        const body = JSON.parse((await readBody(req)).toString('utf8'));
        const dir = folderOf(body.name);
        if (existsSync(dir)) throw fail(409, `${body.name} exists already`);
        if (route === 'POST /api/projects/create') {
          if (typeof body.project !== 'string') throw fail(400, 'No project to create');
          JSON.parse(body.project);
          await writeWhole(join(dir, 'project.json'), body.project);
        } else {
          await mkdir(dir, { recursive: true });
          for (const e of await readdir(projectDir, { withFileTypes: true })) {
            if (e.name === 'exports' || e.name.includes('.tmp-')) continue;
            await cp(join(projectDir, e.name), join(dir, e.name), { recursive: true });
          }
        }
        await switchTo(dir);
        return send(res, 200, { ok: true, current: body.name });
      }

      if (route === 'GET /api/project') {
        try {
          const text = await readFile(join(projectDir, 'project.json'), 'utf8');
          res.setHeader('Content-Type', 'application/json');
          return res.end(text);
        } catch {
          return send(res, 404, { error: 'No project.json yet' });
        }
      }

      if (route === 'PUT /api/project') {
        const body = (await readBody(req)).toString('utf8');
        JSON.parse(body); // refuse anything that is not JSON
        await writeInside(projectDir, 'project.json', body);
        return send(res, 200, { ok: true });
      }

      // GET /api/files/<path inside the project folder>: the file's bytes
      if (req.method === 'GET' && url.pathname.startsWith('/api/files/')) {
        const rel = decodeURIComponent(url.pathname.slice('/api/files/'.length));
        const full = safePath(projectDir, rel);
        if (!full) return send(res, 403, { error: `Path is outside the project folder: ${rel}` });
        try {
          const data = await readFile(full);
          res.statusCode = 200;
          res.setHeader('Content-Type', rel.endsWith('.json') ? 'application/json' : 'application/octet-stream');
          return res.end(data);
        } catch {
          return send(res, 404, { error: `No file ${rel}` });
        }
      }

      // GET /api/list/<folder inside the project folder>: file names, sorted. Empty if the folder does not exist.
      if (req.method === 'GET' && url.pathname.startsWith('/api/list/')) {
        const rel = decodeURIComponent(url.pathname.slice('/api/list/'.length)).replace(/\/$/, '');
        const full = safePath(projectDir, rel);
        if (!full) return send(res, 403, { error: `Path is outside the project folder: ${rel}` });
        try {
          const entries = await readdir(full, { withFileTypes: true });
          return send(res, 200, entries.filter((e) => e.isFile()).map((e) => e.name).sort());
        } catch {
          return send(res, 200, []);
        }
      }

      // PUT /api/files/<path inside the project folder>, raw body
      if (req.method === 'PUT' && url.pathname.startsWith('/api/files/')) {
        const rel = decodeURIComponent(url.pathname.slice('/api/files/'.length));
        const full = await writeInside(projectDir, rel, await readBody(req));
        return send(res, 200, { ok: true, path: full });
      }

      // POST /api/build  { name: "Family-Style", ufo: { "<path in .ufo>": "<contents>" } }
      if (route === 'POST /api/build') {
        const { name, ufo } = JSON.parse((await readBody(req)).toString('utf8')) as { name: string; ufo: Record<string, string> };
        if (!/^[\w.-]+$/.test(name)) return send(res, 400, { error: 'Invalid font name' });
        const ufoRel = `exports/${name}.ufo`;
        const ufoDir = safePath(projectDir, ufoRel)!;
        await rm(ufoDir, { recursive: true, force: true }); // start clean so deleted glyphs do not linger
        for (const [rel, text] of Object.entries(ufo)) await writeInside(projectDir, `${ufoRel}/${rel}`, text);
        const fm = await getFontmake();
        if (!fm.available || !fm.path) {
          return send(res, 200, { ok: false, ufo: ufoDir, outputs: [], log: 'fontmake was not found. Run: npm run setup:fontmake' });
        }
        const outDir = safePath(projectDir, 'exports/release')!;
        await mkdir(outDir, { recursive: true });
        const result = await buildWithFontmake(fm.path, ufoDir, outDir);
        // Phase 6: every release font is checked for what installers and font menus need.
        const checks = result.ok ? await checkReleaseFonts(opts.repoRoot, result.outputs.filter((o) => o.includes(name))) : null;
        return send(res, 200, { ...result, ufo: ufoDir, checks });
      }

      // POST /api/build-variable  { name, designspace: "<Name>.designspace", files: { "<path>": "<contents>" } }
      // Phase 9: the designspace and its UFOs go to exports/, the variable TTF to exports/release/.
      if (route === 'POST /api/build-variable') {
        const { name, designspace, files } = JSON.parse((await readBody(req)).toString('utf8')) as { name: string; designspace: string; files: Record<string, string> };
        if (!/^[\w.-]+$/.test(name) || designspace !== `${name}.designspace`) return send(res, 400, { error: 'Invalid font name' });
        // Start clean: the masters' UFOs and the designspace are written whole.
        for (const rel of new Set(Object.keys(files).map((f) => f.split('/')[0]))) {
          if (rel !== designspace && !(rel.startsWith(`${name}-`) && rel.endsWith('.ufo'))) return send(res, 400, { error: `Unexpected file ${rel}` });
          await rm(safePath(projectDir, `exports/${rel}`)!, { recursive: true, force: true });
        }
        for (const [rel, text] of Object.entries(files)) await writeInside(projectDir, `exports/${rel}`, text);
        const fm = await getFontmake();
        if (!fm.available || !fm.path) return send(res, 200, { ok: false, outputs: [], log: 'fontmake was not found. Run: npm run setup:fontmake' });
        const outDir = safePath(projectDir, 'exports/release')!;
        await mkdir(outDir, { recursive: true });
        const result = await buildVariableWithFontmake(fm.path, safePath(projectDir, `exports/${designspace}`)!, outDir);
        const checks = result.ok ? await checkReleaseFonts(opts.repoRoot, result.outputs) : null;
        return send(res, 200, { ...result, checks });
      }

      return send(res, 404, { error: `No route for ${route}` });
    } catch (e) {
      const err = e as Error & { status?: number };
      return send(res, err.status ?? 500, { error: err.message });
    }
  };
}
