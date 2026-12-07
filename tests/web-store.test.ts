// The web version (added after phase 10): the app with no file server, as GitHub Pages
// serves it. Everything the local file server did for the project folder is done in the
// browser instead, behind the same routes, so the app itself does not know the difference.
//
// Done when, here in the core:
//   a zip written here opens anywhere, and a zip made anywhere (compressed, as Finder
//     makes them) opens here
//   a project folder goes into a zip and comes back the same, whatever folder it was
//     zipped inside and whatever a Mac added to it
//   the browser's store answers every route the file server answers, the same way
//
// The app on screen with this store is checked in tests/app-web.test.ts.

import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipFiles, zipFiles } from '../src/core/zip.ts';
import { projectFromFiles, projectToFiles } from '../src/core/bundle.ts';
import { createLocalApi, memoryKv, validName } from '../src/ui/store.ts';
import { validProjectName } from '../server/api.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const bytes = (s: string) => new TextEncoder().encode(s);
let python = true;
try {
  execFileSync('python3', ['-c', 'import zipfile']);
} catch {
  python = false;
}

describe('zip', () => {
  const files = { 'a.txt': 'hello', 'folder/ü name.json': '{"x":1}', 'bin.dat': new Uint8Array([0, 1, 2, 255, 254]), 'empty.txt': '' };

  it('comes back as it went in', async () => {
    const back = await unzipFiles(zipFiles(files));
    expect(Object.keys(back).sort()).toEqual(Object.keys(files).sort());
    expect(text(back['a.txt'])).toBe('hello');
    expect(text(back['folder/ü name.json'])).toBe('{"x":1}');
    expect([...back['bin.dat']]).toEqual([0, 1, 2, 255, 254]);
    expect(back['empty.txt']).toHaveLength(0);
  });

  it.skipIf(!python)('is a zip other programs open, with nothing wrong in it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chart-zip-'));
    try {
      const file = join(dir, 'out.zip');
      writeFileSync(file, zipFiles(files));
      const out = execFileSync('python3', ['-c', `
import zipfile, json, sys
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps({n: z.read(n).hex() for n in z.namelist()}))
`, file], { encoding: 'utf8' });
      const read = JSON.parse(out) as Record<string, string>;
      expect(Object.keys(read).sort()).toEqual(Object.keys(files).sort());
      expect(Buffer.from(read['folder/ü name.json'], 'hex').toString('utf8')).toBe('{"x":1}');
      expect(read['bin.dat']).toBe('000102fffe');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!python)('opens a compressed zip, as Finder and every other program make them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'chart-zip-'));
    try {
      const file = join(dir, 'in.zip');
      execFileSync('python3', ['-c', `
import zipfile, sys
z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED)
z.writestr('My Font/project.json', '{"font": {"family": "My Font"}}' + ' ' * 4000)
z.writestr('My Font/snapshots/1.json', '{"name": "one"}')
z.writestr('My Font/reference/', '')
z.writestr('__MACOSX/My Font/._project.json', 'junk')
z.writestr('My Font/.DS_Store', 'junk')
z.close()
`, file]);
      const back = await unzipFiles(new Uint8Array(readFileSync(file)));
      expect(text(back['My Font/project.json']).trim()).toBe('{"font": {"family": "My Font"}}');
      expect(text(back['My Font/snapshots/1.json'])).toBe('{"name": "one"}');
      expect(Object.keys(back)).not.toContain('My Font/reference/'); // a folder is not a file
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses what is not a zip', async () => {
    await expect(unzipFiles(bytes('not a zip at all, just some text that is long enough'))).rejects.toThrow();
  });
});

describe('a project as one file', () => {
  const project = serializeProject(defaultProject());
  const folder = { 'project.json': project, 'history.json': '{}', 'editor.json': '{"version":1}', 'snapshots/1.json': '{}', 'reference/Some Font.otf': new Uint8Array([79, 84, 84, 79]) };

  it('goes into a zip inside a folder of its name, and comes back the same', async () => {
    const zip = projectToFiles('My Font', folder);
    expect(Object.keys(zip).sort()).toEqual(Object.keys(folder).map((f) => `My Font/${f}`).sort());
    const back = projectFromFiles(await unzipFiles(zipFiles(zip)));
    expect(Object.keys(back).sort()).toEqual(Object.keys(folder).sort());
    expect(text(back['project.json'])).toBe(project);
    expect([...back['reference/Some Font.otf']]).toEqual([79, 84, 84, 79]);
  });

  it('leaves exports out, both ways', () => {
    expect(Object.keys(projectToFiles('F', { ...folder, 'exports/F-Regular.otf': 'x' }))).not.toContain('F/exports/F-Regular.otf');
    expect(Object.keys(projectFromFiles({ 'project.json': bytes(project), 'exports/release/F.ttf': bytes('x') }))).toEqual(['project.json']);
  });

  it('finds the project whatever folder it was zipped inside, and drops what a Mac adds', () => {
    const back = projectFromFiles({
      'projects/okre/project.json': bytes(project), 'projects/okre/editor.json': bytes('{}'), 'projects/okre/.DS_Store': bytes('x'),
      '__MACOSX/projects/okre/._project.json': bytes('x'), 'projects/okre/project.json.tmp-12-3': bytes('x'),
    });
    expect(Object.keys(back).sort()).toEqual(['editor.json', 'project.json']);
  });

  it('takes a bare project.json, and refuses a zip with no project in it', () => {
    expect(Object.keys(projectFromFiles({ 'whatever.json': bytes(project) }, 'whatever.json'))).toEqual(['project.json']);
    expect(() => projectFromFiles({ 'readme.txt': bytes('hi') })).toThrow(/project\.json/);
    expect(() => projectFromFiles({ 'a/project.json': bytes(project), 'b/project.json': bytes(project) })).toThrow(/more than one/);
    expect(() => projectFromFiles({ 'project.json': bytes('not json') })).toThrow();
  });
});

describe('the store in the browser, behind the file server\'s routes', () => {
  const start = () => {
    const downloads: { name: string; body: Uint8Array | string }[] = [];
    let current: string | null = null;
    const api = createLocalApi({ kv: memoryKv(), current: () => current, setCurrent: (n) => (current = n), download: (name, body) => downloads.push({ name, body }), now: () => new Date('2026-12-07T12:00:00Z') });
    const json = async (path: string, init?: { method?: string; body?: string | ArrayBuffer | Uint8Array }) => {
      const r = await api(path, init);
      return { status: r.status, body: await r.json() };
    };
    return { api, json, downloads };
  };
  const project = serializeProject(defaultProject());

  it('says where it is, and that fontmake is not here', async () => {
    const { json } = start();
    const s = await json('/api/status');
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ project: 'untitled', browser: true, fontmake: { available: false } });
  });

  it('has no project until one is saved, then gives it back byte for byte', async () => {
    const { api, json } = start();
    expect((await api('/api/project')).status).toBe(404);
    expect((await json('/api/project', { method: 'PUT', body: 'not json' })).status).toBe(500);
    expect((await json('/api/project', { method: 'PUT', body: project })).body).toEqual({ ok: true });
    const r = await api('/api/project');
    expect(r.ok).toBe(true);
    expect(await r.text()).toBe(project);
  });

  it('keeps files of any kind inside the project, and lists a folder', async () => {
    const { api, json } = start();
    expect((await api('/api/files/history.json')).status).toBe(404);
    expect((await json('/api/list/snapshots')).body).toEqual([]);
    await api('/api/files/snapshots/b.json', { method: 'PUT', body: '{"name":"b"}' });
    await api('/api/files/snapshots/a.json', { method: 'PUT', body: '{"name":"a"}' });
    await api('/api/files/snapshots/deep/c.json', { method: 'PUT', body: '{}' });
    expect((await json('/api/list/snapshots')).body).toEqual(['a.json', 'b.json']);
    expect((await json('/api/files/snapshots/a.json')).body).toEqual({ name: 'a' });
    const font = new Uint8Array([79, 84, 84, 79, 0, 1, 2, 3]);
    const put = await json(`/api/files/reference/${encodeURIComponent('Some Font.otf')}`, { method: 'PUT', body: font.buffer });
    expect(put.body).toMatchObject({ ok: true });
    expect([...new Uint8Array(await (await api('/api/files/reference/Some%20Font.otf')).arrayBuffer())]).toEqual([...font]);
    for (const bad of ['/api/files/../x.json', '/api/files/a/../../x', '/api/files/%2e%2e/x', '/api/files/']) expect((await api(bad, { method: 'PUT', body: 'x' })).status, bad).toBe(403);
    expect((await api('/api/nothing')).status).toBe(404);
  });

  it('hands exports over as downloads and keeps none of them', async () => {
    const { api, json, downloads } = start();
    const put = await json('/api/files/exports/Untitled-Regular.otf', { method: 'PUT', body: new Uint8Array([1, 2, 3]).buffer });
    expect(put.body).toEqual({ ok: true, path: 'Untitled-Regular.otf', downloaded: true });
    expect(downloads.map((d) => d.name)).toEqual(['Untitled-Regular.otf']);
    expect((await api('/api/files/exports/Untitled-Regular.otf')).status).toBe(404);
  });

  it('opens, makes and copies projects as the file server does', async () => {
    const { api, json } = start();
    await api('/api/project', { method: 'PUT', body: project });
    await api('/api/files/editor.json', { method: 'PUT', body: '{"version":1}' });
    await api('/api/files/exports/x.otf', { method: 'PUT', body: 'x' });
    expect((await json('/api/projects')).body).toEqual({ current: 'untitled', projects: [{ name: 'untitled', family: null, modified: '2026-12-07T12:00:00.000Z' }] });

    const copy = await json('/api/projects/save-as', { method: 'POST', body: JSON.stringify({ name: 'Second' }) });
    expect(copy.body).toEqual({ ok: true, current: 'Second' });
    expect((await json('/api/status')).body.project).toBe('Second');
    expect(await (await api('/api/project')).text()).toBe(project);
    expect((await json('/api/files/editor.json')).body).toEqual({ version: 1 });
    // What is saved now goes to the copy and leaves the first as it was.
    await api('/api/files/editor.json', { method: 'PUT', body: '{"version":1,"x":2}' });
    expect((await json('/api/projects/open', { method: 'POST', body: JSON.stringify({ name: 'untitled' }) })).body).toEqual({ ok: true, current: 'untitled' });
    expect((await json('/api/files/editor.json')).body).toEqual({ version: 1 });

    expect((await json('/api/projects/save-as', { method: 'POST', body: JSON.stringify({ name: 'Second' }) })).status).toBe(409);
    expect((await json('/api/projects/open', { method: 'POST', body: JSON.stringify({ name: 'Nowhere' }) })).status).toBe(404);
    expect((await json('/api/projects/open', { method: 'POST', body: JSON.stringify({ name: '../x' }) })).status).toBe(400);
    const made = await json('/api/projects/create', { method: 'POST', body: JSON.stringify({ name: 'Third', project }) });
    expect(made.body).toEqual({ ok: true, current: 'Third' });
    expect(((await json('/api/projects')).body.projects as { name: string }[]).map((p) => p.name)).toEqual(['Second', 'Third', 'untitled']);
  });

  it('takes the same folder names the file server takes', () => {
    for (const n of ['a', 'My Font 2', 'x.y-z_1', '', ' a', 'a ', 'a.', '../a', 'a/b', 'é', 'x'.repeat(64), 'x'.repeat(65), 7, null]) {
      expect(validName(n), JSON.stringify(n)).toBe(validProjectName(n));
    }
  });

  it('turns a release build into a zip of the UFO, since fontmake is not here', async () => {
    const { json, downloads } = start();
    const r = await json('/api/build', { method: 'POST', body: JSON.stringify({ name: 'Untitled-Regular', ufo: { 'metainfo.plist': '<plist/>', 'glyphs/a.glif': '<glyph/>' } }) });
    expect(r.body).toMatchObject({ ok: false, downloaded: 'Untitled-Regular.ufo.zip' });
    expect(downloads[0].name).toBe('Untitled-Regular.ufo.zip');
    expect(Object.keys(await unzipFiles(downloads[0].body as Uint8Array)).sort()).toEqual(['Untitled-Regular.ufo/glyphs/a.glif', 'Untitled-Regular.ufo/metainfo.plist']);
    const v = await json('/api/build-variable', { method: 'POST', body: JSON.stringify({ name: 'Untitled', designspace: 'Untitled.designspace', files: { 'Untitled.designspace': '<designspace/>', 'Untitled-Light.ufo/metainfo.plist': '<plist/>' } }) });
    expect(v.body).toMatchObject({ ok: false, downloaded: 'Untitled-designspace.zip' });
    expect(Object.keys(await unzipFiles(downloads[1].body as Uint8Array)).sort()).toEqual(['Untitled-Light.ufo/metainfo.plist', 'Untitled.designspace']);
  });
});
