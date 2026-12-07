// Done when: the local server writes files. It must stay inside the project folder.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi, safePath } from '../server/api.ts';
import { writeUfo } from '../src/core/ufo.ts';
import { phase0Font } from '../src/core/font.ts';
import { repoRoot, venvPython } from './helpers.ts';

let server: Server;
let base = '';
const projectDir = mkdtempSync(join(tmpdir(), 'stb-project-'));

beforeAll(async () => {
  const api = createApi({ projectDir, repoRoot });
  server = createServer((req, res) => void api(req, res));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(() => {
  server.close();
  rmSync(projectDir, { recursive: true, force: true });
});

describe('local file server', () => {
  it('reads files back and lists a folder (phase 4: history and snapshots)', async () => {
    expect((await fetch(`${base}/api/files/history.json`)).status).toBe(404);
    expect(await (await fetch(`${base}/api/list/snapshots`)).json()).toEqual([]);
    await fetch(`${base}/api/files/snapshots/b.json`, { method: 'PUT', body: '{"name":"B"}' });
    await fetch(`${base}/api/files/snapshots/a.json`, { method: 'PUT', body: '{"name":"A"}' });
    expect(await (await fetch(`${base}/api/list/snapshots`)).json()).toEqual(['a.json', 'b.json']);
    expect(await (await fetch(`${base}/api/files/snapshots/a.json`)).json()).toEqual({ name: 'A' });
    expect((await fetch(`${base}/api/files/..%2F..%2Fetc%2Fpasswd`)).status).toBe(403);
    expect((await fetch(`${base}/api/list/..%2F..`)).status).toBe(403);
  });

  it('saves and loads project.json', async () => {
    expect((await fetch(`${base}/api/project`)).status).toBe(404);
    const project = { version: 1, brief: { use: 'test', size: 10 } };
    const put = await fetch(`${base}/api/project`, { method: 'PUT', body: JSON.stringify(project) });
    expect(put.status).toBe(200);
    expect(JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8'))).toEqual(project);
    expect(await (await fetch(`${base}/api/project`)).json()).toEqual(project);
  });

  it('refuses a project.json that is not JSON', async () => {
    const r = await fetch(`${base}/api/project`, { method: 'PUT', body: '{nope' });
    expect(r.status).toBe(500);
  });

  it('writes binary files into exports', async () => {
    const bytes = new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0, 1, 2, 255]);
    const r = await fetch(`${base}/api/files/exports/Test.otf`, { method: 'PUT', body: bytes });
    expect(r.status).toBe(200);
    expect(new Uint8Array(readFileSync(join(projectDir, 'exports/Test.otf')))).toEqual(bytes);
  });

  it('never writes outside the project folder', async () => {
    expect(safePath(projectDir, '../evil.txt')).toBeNull();
    expect(safePath(projectDir, '/etc/passwd')).toBeNull();
    expect(safePath(projectDir, 'exports/../../evil.txt')).toBeNull();
    const r = await fetch(`${base}/api/files/..%2Fevil.txt`, { method: 'PUT', body: 'x' });
    expect(r.status).toBe(403);
    expect(existsSync(join(projectDir, '..', 'evil.txt'))).toBe(false);
  });

  it('reports whether fontmake is available', async () => {
    const s = await (await fetch(`${base}/api/status`)).json();
    expect(s.projectDir).toBe(projectDir);
    expect(typeof s.fontmake.available).toBe('boolean');
  });

  it.skipIf(!venvPython)('writes the UFO and builds release fonts', async () => {
    const r = await fetch(`${base}/api/build`, { method: 'POST', body: JSON.stringify({ name: 'SansBuilderTest-Regular', ufo: writeUfo(phase0Font()) }) });
    const body = await r.json();
    expect(body.ok).toBe(true);
    expect(existsSync(join(projectDir, 'exports/SansBuilderTest-Regular.ufo/glyphs/n.glif'))).toBe(true);
    expect(existsSync(join(projectDir, 'exports/release/SansBuilderTest-Regular.otf'))).toBe(true);
    expect(existsSync(join(projectDir, 'exports/release/SansBuilderTest-Regular.ttf'))).toBe(true);
  });
});
