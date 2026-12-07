// Local file server for the app. Reads and writes the project folder and runs release builds.
// Mounted inside the Vite dev server (see vite.config.ts) and also runnable on its own
// (server/index.ts). It only ever touches files inside the project folder.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { findFontmake, buildWithFontmake, type FontmakeInfo } from './fontmake.ts';

export interface ApiOptions {
  /** Folder holding project.json, snapshots/ and exports/. */
  projectDir: string;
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

async function writeInside(projectDir: string, rel: string, data: Buffer | string): Promise<string> {
  const full = safePath(projectDir, rel);
  if (!full) throw Object.assign(new Error(`Path is outside the project folder: ${rel}`), { status: 403 });
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, data);
  return full;
}

export function createApi(opts: ApiOptions) {
  const projectDir = resolve(opts.projectDir);
  let fontmake: Promise<FontmakeInfo> | null = null;
  const getFontmake = () => (fontmake ??= findFontmake(opts.repoRoot));

  return async function api(req: IncomingMessage, res: ServerResponse, next?: Next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next ? next() : send(res, 404, { error: 'Not found' });
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'GET /api/status') {
        return send(res, 200, { projectDir, fontmake: await getFontmake() });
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
        return send(res, 200, { ...result, ufo: ufoDir });
      }

      return send(res, 404, { error: `No route for ${route}` });
    } catch (e) {
      const err = e as Error & { status?: number };
      return send(res, err.status ?? 500, { error: err.message });
    }
  };
}
