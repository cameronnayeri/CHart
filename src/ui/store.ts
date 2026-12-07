// The project folder, in the browser (the web version, after phase 10).
//
// On a computer the app reads and writes a folder through its file server
// (server/api.ts). On the web there is no server, so the same routes are answered here,
// from the browser's own storage (IndexedDB). The app calls `api(path, init)` either
// way and gets a Response back, so nothing else in it knows which it is talking to.
//
// What differs, because a browser has no folder to write to:
//   exports are handed over as downloads and not kept;
//   a release build needs fontmake, which is not here, so the UFO it would have built
//     from is downloaded as a zip instead.

import { zipFiles } from '../core/zip.ts';

export type Body = string | ArrayBuffer | Uint8Array;
export type Api = (path: string, init?: { method?: string; body?: Body }) => Promise<Response>;

/** The app on a computer: the routes are the file server's. */
export const serverApi: Api = (path, init) => fetch(path, init as RequestInit);

export interface Stored {
  body: string | Uint8Array;
  modified: string;
}

/** Where files are kept: a name for each, nothing more. */
export interface Kv {
  get(key: string): Promise<Stored | undefined>;
  set(key: string, value: Stored): Promise<void>;
  keys(): Promise<string[]>;
}

/** Files kept in memory: for tests, and for a browser that refuses storage. */
export function memoryKv(): Kv {
  const map = new Map<string, Stored>();
  return {
    get: async (k) => map.get(k),
    set: async (k, v) => void map.set(k, v),
    keys: async () => [...map.keys()],
  };
}

/** Files kept in the browser's IndexedDB, in a database of their own. */
export function browserKv(name = 'chart'): Kv {
  let opened: Promise<IDBDatabase> | null = null;
  const db = () => (opened ??= new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  }));
  const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const store = (await db()).transaction('files', mode).objectStore('files');
    return new Promise<T>((ok, fail) => {
      const r = work(store);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
  };
  return {
    get: (k) => run('readonly', (s) => s.get(k) as IDBRequest<Stored | undefined>),
    set: (k, v) => run('readwrite', (s) => s.put(v, k)).then(() => undefined),
    keys: () => run('readonly', (s) => s.getAllKeys()).then((ks) => ks.map(String)),
  };
}

/** A project folder name, by the file server's rule (server/api.ts, validProjectName). */
export const validName = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z0-9][\w .-]{0,63}$/.test(name) && !name.endsWith(' ') && !name.endsWith('.');

export interface LocalApiOptions {
  kv: Kv;
  /** The project that is open, as remembered, and a place to remember another. */
  current(): string | null;
  setCurrent(name: string): void;
  /** Hand a file to the person: a download. */
  download(name: string, body: Uint8Array | string): void;
  now?: () => Date;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const toStored = (body: Body | undefined): string | Uint8Array =>
  body === undefined ? '' : typeof body === 'string' ? body : body instanceof Uint8Array ? body.slice() : new Uint8Array(body.slice(0));
const asText = (b: string | Uint8Array) => (typeof b === 'string' ? b : new TextDecoder().decode(b));

/** A path inside a project, or null when it would leave it. */
function inside(rel: string): string | null {
  const parts = rel.split('/');
  if (!rel || parts.some((s) => s === '' || s === '.' || s === '..') || rel.includes('\\')) return null;
  return rel;
}

/** The file server's routes, answered from a key-value store. */
export function createLocalApi(o: LocalApiOptions): Api {
  const now = () => (o.now?.() ?? new Date()).toISOString();
  const project = () => {
    const c = o.current();
    return validName(c) ? c : 'untitled';
  };
  const key = (name: string, rel: string) => `${name}/${rel}`;
  const put = (name: string, rel: string, body: string | Uint8Array) => o.kv.set(key(name, rel), { body, modified: now() });
  const filesOf = async (name: string): Promise<string[]> => (await o.kv.keys()).filter((k) => k.startsWith(`${name}/`)).map((k) => k.slice(name.length + 1));
  const exists = async (name: string) => (await o.kv.get(key(name, 'project.json'))) !== undefined;
  const list = async () => {
    const names = [...new Set((await o.kv.keys()).filter((k) => k.endsWith('/project.json') && k.indexOf('/') === k.length - '/project.json'.length).map((k) => k.slice(0, k.indexOf('/'))))].filter(validName);
    const out: { name: string; family: string | null; modified: string | null }[] = [];
    for (const name of names.sort((a, b) => a.localeCompare(b))) {
      const file = await o.kv.get(key(name, 'project.json'));
      let family: string | null = null;
      try {
        family = JSON.parse(asText(file!.body))?.font?.family ?? null;
      } catch {
        // unreadable: still listed
      }
      out.push({ name, family, modified: file?.modified ?? null });
    }
    return out;
  };
  const zipDownload = (name: string, files: Record<string, string>) => {
    o.download(name, zipFiles(files, o.now?.() ?? new Date()));
    return json(200, { ok: false, outputs: [], downloaded: name, log: `Downloaded ${name}. Building OTF and TTF from it with fontmake needs the app on a computer.` });
  };

  return async (path, init) => {
    const method = init?.method ?? 'GET';
    const route = `${method} ${path}`;
    const text = () => asText(toStored(init?.body));
    try {
      if (route === 'GET /api/status') return json(200, { projectDir: 'this browser', project: project(), browser: true, fontmake: { available: false, path: null } });
      if (route === 'GET /api/projects') return json(200, { current: project(), projects: await list() });

      if (route === 'POST /api/projects/open') {
        const { name } = JSON.parse(text());
        if (!validName(name)) throw fail(400, `Not a usable folder name: ${JSON.stringify(name)}`);
        if (!(await exists(name))) throw fail(404, `No project called ${name}`);
        o.setCurrent(name);
        return json(200, { ok: true, current: name });
      }

      if (route === 'POST /api/projects/create' || route === 'POST /api/projects/save-as') {
        const body = JSON.parse(text());
        if (!validName(body.name)) throw fail(400, `Not a usable folder name: ${JSON.stringify(body.name)}`);
        // Names differing only in case are one folder on a Mac: they are one project here too.
        if ((await list()).some((p) => p.name.toLowerCase() === body.name.toLowerCase())) throw fail(409, `${body.name} exists already`);
        if (route === 'POST /api/projects/create') {
          if (typeof body.project !== 'string') throw fail(400, 'No project to create');
          JSON.parse(body.project);
          await put(body.name, 'project.json', body.project);
        } else {
          const from = project();
          for (const rel of await filesOf(from)) {
            if (rel.startsWith('exports/')) continue;
            const file = await o.kv.get(key(from, rel));
            if (file) await o.kv.set(key(body.name, rel), file);
          }
          // A project not saved yet is still a project: its copy has a place.
          if (!(await exists(body.name))) throw fail(400, 'Nothing to copy yet: change something first');
        }
        o.setCurrent(body.name);
        return json(200, { ok: true, current: body.name });
      }

      if (route === 'GET /api/project') {
        const file = await o.kv.get(key(project(), 'project.json'));
        return file ? new Response(asText(file.body), { status: 200, headers: { 'Content-Type': 'application/json' } }) : json(404, { error: 'No project.json yet' });
      }
      if (route === 'PUT /api/project') {
        const body = text();
        JSON.parse(body); // refuse anything that is not JSON
        await put(project(), 'project.json', body);
        return json(200, { ok: true });
      }

      if (path.startsWith('/api/files/')) {
        const raw = decodeURIComponent(path.slice('/api/files/'.length));
        const rel = inside(raw);
        if (!rel) return json(403, { error: `Path is outside the project folder: ${raw}` });
        if (method === 'GET') {
          const file = await o.kv.get(key(project(), rel));
          if (!file) return json(404, { error: `No file ${rel}` });
          return new Response(file.body as BodyInit, { status: 200, headers: { 'Content-Type': rel.endsWith('.json') ? 'application/json' : 'application/octet-stream' } });
        }
        if (method === 'PUT') {
          const body = toStored(init?.body);
          if (rel.startsWith('exports/')) {
            // No folder to export to: the file is handed over.
            const name = rel.split('/').pop()!;
            o.download(name, body);
            return json(200, { ok: true, path: name, downloaded: true });
          }
          await put(project(), rel, body);
          return json(200, { ok: true, path: rel });
        }
      }

      if (method === 'GET' && path.startsWith('/api/list/')) {
        const raw = decodeURIComponent(path.slice('/api/list/'.length)).replace(/\/$/, '');
        const rel = inside(raw);
        if (!rel) return json(403, { error: `Path is outside the project folder: ${raw}` });
        const names = (await filesOf(project())).filter((f) => f.startsWith(`${rel}/`)).map((f) => f.slice(rel.length + 1)).filter((f) => !f.includes('/'));
        return json(200, names.sort());
      }

      if (route === 'POST /api/build') {
        const { name, ufo } = JSON.parse(text()) as { name: string; ufo: Record<string, string> };
        if (!/^[\w.-]+$/.test(name)) return json(400, { error: 'Invalid font name' });
        return zipDownload(`${name}.ufo.zip`, Object.fromEntries(Object.entries(ufo).map(([rel, body]) => [`${name}.ufo/${rel}`, body])));
      }
      if (route === 'POST /api/build-variable') {
        const { name, files } = JSON.parse(text()) as { name: string; files: Record<string, string> };
        if (!/^[\w.-]+$/.test(name)) return json(400, { error: 'Invalid font name' });
        return zipDownload(`${name}-designspace.zip`, files);
      }

      return json(404, { error: `No route for ${route}` });
    } catch (e) {
      const err = e as Error & { status?: number };
      return json(err.status ?? 500, { error: err.message });
    }
  };
}

/** Every file of a project, by path: what goes into its zip. */
export async function readProjectFiles(kv: Kv, name: string): Promise<Record<string, Uint8Array | string>> {
  const out: Record<string, Uint8Array | string> = {};
  for (const k of await kv.keys()) {
    if (!k.startsWith(`${name}/`)) continue;
    const file = await kv.get(k);
    if (file) out[k.slice(name.length + 1)] = file.body;
  }
  return out;
}

/** Put a project's files in the store under a name no project has yet, and say which name. */
export async function writeProjectFiles(kv: Kv, wanted: string, files: Record<string, Uint8Array>, now = new Date()): Promise<string> {
  const clean = wanted.replace(/[^\w .-]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[^A-Za-z0-9]+/, '').replace(/[ .]+$/, '').slice(0, 56) || 'project';
  const taken = new Set((await kv.keys()).map((k) => k.slice(0, k.indexOf('/')).toLowerCase()));
  let name = clean;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${clean} ${i}`;
  for (const [rel, body] of Object.entries(files)) {
    // Text is kept as text, so it reads the same as what the app itself saves.
    const text = /\.json$/.test(rel);
    await kv.set(`${name}/${rel}`, { body: text ? new TextDecoder().decode(body) : body, modified: now.toISOString() });
  }
  return name;
}
