// Phase 6: project folders on the local server. Every font is a folder under the
// projects folder (project.json, history.json, snapshots/, exports/). The server
// opens one at a time, saves as a copy, and remembers the last one opened.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi, initialProject } from '../server/api.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { repoRoot } from './helpers.ts';

let server: Server;
let base = '';
const root = mkdtempSync(join(tmpdir(), 'stb-projects-'));
const first = serializeProject(setValue(defaultProject(), 'weight.stem', 101));

const get = async (path: string) => (await fetch(base + path)).json();
const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', body: JSON.stringify(body) });

beforeAll(async () => {
  mkdirSync(join(root, 'untitled', 'snapshots'), { recursive: true });
  mkdirSync(join(root, 'untitled', 'exports'), { recursive: true });
  writeFileSync(join(root, 'untitled', 'project.json'), first);
  writeFileSync(join(root, 'untitled', 'history.json'), '{"version":1,"past":[],"present":' + first + ',"future":[]}');
  writeFileSync(join(root, 'untitled', 'snapshots', 's1.json'), '{"name":"Snapshot 1"}');
  writeFileSync(join(root, 'untitled', 'exports', 'Untitled-Regular.otf'), 'not copied');
  mkdirSync(join(root, 'not a project')); // no project.json: not listed
  const api = createApi({ projectDir: join(root, 'untitled'), projectsRoot: root, repoRoot });
  server = createServer((req, res) => void api(req, res));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(() => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

describe('project folders', () => {
  it('lists the folders that hold a project, and names the open one', async () => {
    const list = await get('/api/projects');
    expect(list.current).toBe('untitled');
    expect(list.projects.map((p: { name: string }) => p.name)).toEqual(['untitled']);
    expect((await get('/api/status')).project).toBe('untitled');
  });

  it('saves as a new folder with the project, its history and snapshots, and opens it', async () => {
    const r = await post('/api/projects/save-as', { name: 'Book Sans' });
    expect(r.status).toBe(200);
    const dir = join(root, 'Book Sans');
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(first);
    expect(existsSync(join(dir, 'history.json'))).toBe(true);
    expect(readdirSync(join(dir, 'snapshots'))).toEqual(['s1.json']);
    expect(existsSync(join(dir, 'exports'))).toBe(false); // exports belong to the folder that made them
    expect((await get('/api/projects')).current).toBe('Book Sans');
    expect(await (await fetch(`${base}/api/project`)).text()).toBe(first);
  });

  it('creates a new folder from a project and opens it', async () => {
    const fresh = serializeProject(defaultProject());
    expect((await post('/api/projects/create', { name: 'Display', project: fresh })).status).toBe(200);
    expect(readFileSync(join(root, 'Display', 'project.json'), 'utf8')).toBe(fresh);
    expect((await get('/api/projects')).current).toBe('Display');
    expect((await get('/api/projects')).projects.map((p: { name: string }) => p.name)).toEqual(['Book Sans', 'Display', 'untitled']);
  });

  it('opens another folder, and writes go to it', async () => {
    expect((await post('/api/projects/open', { name: 'untitled' })).status).toBe(200);
    expect(await (await fetch(`${base}/api/project`)).text()).toBe(first);
    await fetch(`${base}/api/files/notes.txt`, { method: 'PUT', body: 'hello' });
    expect(readFileSync(join(root, 'untitled', 'notes.txt'), 'utf8')).toBe('hello');
    expect(existsSync(join(root, 'Display', 'notes.txt'))).toBe(false);
  });

  it('remembers the last folder opened, for the next start', async () => {
    expect(readFileSync(join(root, '.chart-last'), 'utf8').trim()).toBe('untitled');
    expect(initialProject(root, undefined)).toBe(join(root, 'untitled'));
    expect(initialProject(root, join(root, 'Display'))).toBe(join(root, 'Display'));
  });

  it('refuses names that are not plain folder names, and folders that exist', async () => {
    for (const name of ['', '.', '..', '../x', 'a/b', 'a\\b', '.hidden', ' padded', 'x'.repeat(65)]) {
      expect((await post('/api/projects/save-as', { name })).status, JSON.stringify(name)).toBe(400);
    }
    expect((await post('/api/projects/save-as', { name: 'Display' })).status).toBe(409);
    expect((await post('/api/projects/open', { name: 'missing' })).status).toBe(404);
    expect((await post('/api/projects/open', { name: '../untitled' })).status).toBe(400);
    expect((await get('/api/projects')).current).toBe('untitled');
  });

  it('writes the project file whole: no partial file and no temporary files left behind', async () => {
    const big = serializeProject(setValue(defaultProject(), 'weight.stem', 77));
    await fetch(`${base}/api/project`, { method: 'PUT', body: big });
    expect(readFileSync(join(root, 'untitled', 'project.json'), 'utf8')).toBe(big);
    expect(readdirSync(join(root, 'untitled')).filter((f) => f.includes('.tmp'))).toEqual([]);
    expect((await fetch(`${base}/api/project`, { method: 'PUT', body: '{ broken' })).status).toBe(500);
    expect(readFileSync(join(root, 'untitled', 'project.json'), 'utf8')).toBe(big);
  });
});
