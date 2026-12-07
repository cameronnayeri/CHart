// The web version on screen (after phase 10): the app built for a browser alone, with
// no file server, as GitHub Pages serves it. Runs only where Playwright is installed.
//
// Done when: work is saved in the browser and is there after a reload (the project, its
// history, snapshots, the sketch, locked layers, the reference font); projects can be
// copied and switched; every export arrives as a download; a project leaves as one zip
// and opens from it in a browser that has never seen it; the built site works from a
// sub-path, as it is served at <user>.github.io/CHart/; nothing ever asks a server.
//
// The store and the zips are checked without a browser in tests/web-store.test.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer as createHttp, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { GLYPHS } from '../src/core/assemble.ts';
import { unzipFiles, zipFiles } from '../src/core/zip.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const scratch = mkdtempSync(join(tmpdir(), 'chart-web-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, context: any, page: any;
let url = '';
const errors: string[] = [];
const asked: string[] = [];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const WEB = { 'import.meta.env.VITE_STORE': JSON.stringify('browser') };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any, x: any) => unknown, arg?: unknown, p: any = page) => p.evaluate(([f, x]: [string, unknown]) => new Function('a', 'x', `return (${f})(a, x)`)((window as any).sansBuilder, x), [fn.toString(), arg]);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loaded = (p: any = page) => p.waitForFunction(() => (window as any).sansBuilder?.loaded);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const saved = (p: any = page) => p.waitForFunction(() => (window as any).sansBuilder.savedAll(), null, { timeout: 5000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const watch = (p: any) => {
  p.on('pageerror', (e: Error) => errors.push(String(e)));
  p.on('request', (r: { url(): string }) => r.url().includes('/api/') && asked.push(r.url()));
};
/** Do something that downloads a file, and read the file. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function download(act: () => Promise<unknown>, p: any = page): Promise<{ name: string; bytes: Uint8Array }> {
  const [d] = await Promise.all([p.waitForEvent('download'), act()]);
  return { name: d.suggestedFilename(), bytes: new Uint8Array(readFileSync(await d.path())) };
}
/** Nudge the top of the n's arch up by one unit: a small edit to the font. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function nudge(p: any = page) {
  const at = (await app((a) => a.editor.pointOf('arch', 'outer.apex'), undefined, p)) as { x: number; y: number };
  const box = await p.locator('#editor').boundingBox();
  await p.mouse.click(box.x + at.x, box.y + at.y);
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('Escape');
}

describe.skipIf(!pw)('the web version in a browser', () => {
  beforeAll(async () => {
    // The app as the web build has it, with nothing behind it: no file server at all.
    server = await createServer({ configFile: false, root: repoRoot, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 }, define: WEB });
    await server.listen();
    const addr = server.httpServer!.address();
    url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
    browser = await pw.chromium.launch();
    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    page = await context.newPage();
    watch(page);
    await page.goto(url);
    await loaded();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  it('opens with no server behind it, and says where the work is kept', async () => {
    expect(await page.textContent('#status-right')).toContain('saved in this browser');
    expect(await page.textContent('#status-right')).not.toContain('File server not running');
    expect(await page.inputValue('#project')).toBe('untitled');
    expect(await page.isEnabled('#build-release')).toBe(true);
    expect(await page.getAttribute('#build-release', 'title')).toContain('UFO');
  });

  it('keeps the project, its history, the sketch and a locked layer over a reload', async () => {
    await nudge();
    // A stroke on the sketch layer and a locked stem.
    await page.keyboard.press('p');
    const box = await page.locator('#editor').boundingBox();
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 120, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.press('v');
    await page.click('.layer[data-layer="stem"] [data-act="lock"]');
    await page.click('#snapshot');
    const letters = await app((a) => a.state.project.letters);
    expect(Object.keys((letters as { n: { nodes: object } }).n.nodes)).toEqual(['arch.outer.apex']);
    await saved();

    await page.reload();
    await loaded();
    expect(await app((a) => a.state.project.letters)).toEqual(letters);
    expect(await app((a) => a.aids().letters.n)).toMatchObject({ locked: ['stem'] });
    expect(await app((a) => a.aids().letters.n.sketch.length)).toBe(1);
    expect(await page.locator('#snapshot-list option').count()).toBe(2); // the label and the snapshot
    // The history came back with it: undo takes the nudge away.
    expect(await app((a) => a.canUndo())).toBe(true);
    await page.locator('#editor').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press(`${MOD}+z`);
    expect(await app((a) => a.state.project.letters)).toEqual({});
    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await app((a) => a.state.project.letters)).toEqual(letters);
    await saved();
  });

  it('keeps a reference font, which is not text, over a reload', async () => {
    // Any font: the one the app itself exports.
    const otf = await download(() => page.click('#export-otf'));
    expect(otf.name).toBe('Untitled-Regular.otf');
    expect(new TextDecoder().decode(otf.bytes.subarray(0, 4))).toBe('OTTO');
    expect(await page.textContent('#status-right')).toContain('Downloaded Untitled-Regular.otf');
    const file = join(scratch, 'Reference Font.otf');
    writeFileSync(file, otf.bytes);
    await page.setInputFiles('#reference-file', file);
    await page.waitForFunction(() => (window as any).sansBuilder.referenceName() !== null); // eslint-disable-line @typescript-eslint/no-explicit-any
    await saved();
    await page.reload();
    await loaded();
    await page.waitForFunction(() => (window as any).sansBuilder.referenceName() !== null); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(await app((a) => a.referenceName())).toBe('Untitled Regular');
  });

  it('copies a project under another name, and switches between the two', async () => {
    await page.click('#save-as');
    await page.fill('#save-as-name', 'Second');
    await Promise.all([page.waitForEvent('load'), page.press('#save-as-name', 'Enter')]);
    await loaded();
    expect(await page.inputValue('#project')).toBe('Second');
    const names = () => page.locator('#project option').evaluateAll((os: HTMLOptionElement[]) => os.filter((o) => !o.disabled).map((o) => o.textContent));
    expect(await names()).toEqual(['Second', 'untitled', 'Open a project file…', 'Download this project']);
    // The copy has everything, and what is done to it stays in it.
    expect(await app((a) => Object.keys(a.state.project.letters.n.nodes))).toEqual(['arch.outer.apex']);
    expect(await app((a) => a.aids().letters.n.sketch.length)).toBe(1);
    await page.click('[data-letter="o"]');
    const top = (await app((a) => a.editor.pointOf('round', 'outer.top'))) as { x: number; y: number };
    const box = await page.locator('#editor').boundingBox();
    await page.mouse.click(box.x + top.x, box.y + top.y);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    expect(await app((a) => Object.keys(a.state.project.letters).sort())).toEqual(['n', 'o']);
    await saved();
    await Promise.all([page.waitForEvent('load'), page.selectOption('#project', 'untitled')]);
    await loaded();
    expect(await app((a) => Object.keys(a.state.project.letters))).toEqual(['n']);
    await Promise.all([page.waitForEvent('load'), page.selectOption('#project', 'Second')]);
    await loaded();
    expect(await app((a) => Object.keys(a.state.project.letters).sort())).toEqual(['n', 'o']);
  });

  it('hands every export over as a download: SVG, every glyph as one zip, the UFO, the designspace', async () => {
    await page.click('[data-letter="a"]');
    const one = await download(() => page.selectOption('#export-svg', 'letter'));
    expect(one.name).toBe('a.svg');
    expect(new TextDecoder().decode(one.bytes)).toContain('<title>a</title>');

    const all = await download(() => page.selectOption('#export-svg', 'all'));
    expect(all.name).toBe('Untitled-Regular-svg.zip');
    const svgs = await unzipFiles(all.bytes);
    expect(Object.keys(svgs)).toHaveLength(GLYPHS.length);
    expect(new TextDecoder().decode(svgs['n.svg'])).toContain('<title>n</title>');
    expect(await page.textContent('#status-right')).toContain(`${GLYPHS.length} SVG files`);

    const ufo = await download(() => page.click('#build-release'));
    expect(ufo.name).toBe('Untitled-Regular.ufo.zip');
    const inUfo = Object.keys(await unzipFiles(ufo.bytes));
    for (const f of ['Untitled-Regular.ufo/metainfo.plist', 'Untitled-Regular.ufo/fontinfo.plist', 'Untitled-Regular.ufo/glyphs/n.glif']) expect(inUfo, f).toContain(f);
    expect(await page.textContent('#status-right')).toContain('needs the app on a computer');
    expect(await page.isEnabled('#build-release')).toBe(true);

    const variable = await download(() => page.click('#build-variable'));
    expect(variable.name).toBe('Untitled-designspace.zip');
    const inVariable = Object.keys(await unzipFiles(variable.bytes));
    for (const f of ['Untitled.designspace', 'Untitled-Light.ufo/metainfo.plist', 'Untitled-Bold.ufo/glyphs/n.glif']) expect(inVariable, f).toContain(f);
  }, 60_000);

  it('downloads a project as one zip, which opens in a browser that has never seen it', async () => {
    const zip = await download(() => page.selectOption('#project', ':download-file'));
    expect(zip.name).toBe('Second.zip');
    expect(await page.inputValue('#project')).toBe('Second'); // the menu goes back to the project
    const files = await unzipFiles(zip.bytes);
    for (const f of ['Second/project.json', 'Second/history.json', 'Second/editor.json', 'Second/reference/Reference Font.otf']) expect(Object.keys(files), f).toContain(f);
    expect(Object.keys(files).some((f) => f.includes('/exports/'))).toBe(false);
    expect(Object.keys(files).filter((f) => f.startsWith('Second/snapshots/'))).toHaveLength(1);
    const project = await app((a) => a.state.project);

    // Another browser: nothing stored.
    const other = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const fresh = await other.newPage();
    watch(fresh);
    await fresh.goto(url);
    await loaded(fresh);
    expect(await app((a) => a.state.project.letters, undefined, fresh)).toEqual({});
    const file = join(scratch, 'Second.zip');
    writeFileSync(file, zip.bytes);
    await Promise.all([fresh.waitForEvent('load'), fresh.setInputFiles('#project-file', file)]);
    await loaded(fresh);
    await fresh.waitForFunction(() => (window as any).sansBuilder.referenceName() !== null); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(await fresh.inputValue('#project')).toBe('Second');
    expect(await app((a) => a.state.project, undefined, fresh)).toEqual(project);
    expect(await app((a) => a.aids().letters.n.sketch.length, undefined, fresh)).toBe(1);
    expect(await fresh.locator('#snapshot-list option').count()).toBe(2);
    expect(await app((a) => a.canUndo(), undefined, fresh)).toBe(true);

    // The same file again does not replace the project that is there: it opens beside it.
    await Promise.all([fresh.waitForEvent('load'), fresh.setInputFiles('#project-file', file)]);
    await loaded(fresh);
    expect(await fresh.inputValue('#project')).toBe('Second 2');

    // A folder zipped on a Mac, inside another folder, with what Finder adds; and a bare project.json.
    const mac = join(scratch, 'From Mac.zip');
    writeFileSync(mac, zipFiles({ 'projects/okre/project.json': files['Second/project.json'], 'projects/okre/.DS_Store': 'x', '__MACOSX/projects/okre/._project.json': 'x' }));
    await Promise.all([fresh.waitForEvent('load'), fresh.setInputFiles('#project-file', mac)]);
    await loaded(fresh);
    expect(await fresh.inputValue('#project')).toBe('From Mac');
    expect(await app((a) => a.state.project, undefined, fresh)).toEqual(project);
    const bare = join(scratch, 'just-the-project.json');
    writeFileSync(bare, files['Second/project.json']);
    await Promise.all([fresh.waitForEvent('load'), fresh.setInputFiles('#project-file', bare)]);
    await loaded(fresh);
    expect(await fresh.inputValue('#project')).toBe('just-the-project');

    // What is not a project is refused, and the open project stays.
    const junk = join(scratch, 'junk.zip');
    writeFileSync(junk, zipFiles({ 'readme.txt': 'hello' }));
    await fresh.setInputFiles('#project-file', junk);
    await fresh.waitForFunction(() => document.getElementById('status-right')!.textContent!.includes('Could not open junk.zip'));
    expect(await fresh.inputValue('#project')).toBe('just-the-project');
    await other.close();
  }, 60_000);

  it('never asks a server for anything', () => {
    expect(asked).toEqual([]);
    expect(errors).toEqual([]);
  });
});

describe.skipIf(!pw)('the built site, served from a sub-path as GitHub Pages serves it', () => {
  const dist = join(scratch, 'dist');
  let http: Server;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let b: any;

  beforeAll(async () => {
    process.env.VITE_STORE = 'browser';
    try {
      await build({ configFile: false, root: repoRoot, logLevel: 'silent', base: './', build: { outDir: dist, emptyOutDir: true } });
    } finally {
      delete process.env.VITE_STORE;
    }
    const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
    http = createHttp((req, res) => {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      // Only /CHart/ exists, as on <user>.github.io.
      if (!path.startsWith('/CHart/')) return void res.writeHead(404).end('Not found');
      const file = join(dist, normalize(path.slice('/CHart/'.length) || 'index.html'));
      try {
        res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
      } catch {
        res.writeHead(404).end('Not found');
      }
    });
    await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
    b = await pw.chromium.launch();
  }, 120_000);

  afterAll(async () => {
    await b?.close();
    http?.close();
  });

  it('loads, saves in the browser, and exports a font', async () => {
    const addr = http.address();
    const p = await (await b.newContext({ acceptDownloads: true })).newPage();
    const failed: string[] = [];
    p.on('pageerror', (e: Error) => failed.push(String(e)));
    p.on('response', (r: { status(): number; url(): string }) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));
    await p.goto(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/CHart/`);
    await loaded(p);
    expect(await p.textContent('#status-right')).toContain('saved in this browser');
    await nudge(p);
    await saved(p);
    await p.reload();
    await loaded(p);
    expect(await app((a) => Object.keys(a.state.project.letters), undefined, p)).toEqual(['n']);
    // The outline engine is a wasm file beside the page: an export shows it was found.
    const otf = await download(() => p.click('#export-otf'), p);
    expect(new TextDecoder().decode(otf.bytes.subarray(0, 4))).toBe('OTTO');
    expect(failed).toEqual([]);
  }, 60_000);
});
