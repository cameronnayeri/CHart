// Phase 6 on screen: project folders (open, save as), names and the brief, migration
// of an old file, a newer file opened read-only, "a project reopens identically", the
// parameter filter and the print proof. Runs only where Playwright is installed.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';
import { PROJECT_VERSION } from '../src/core/migrate.ts';
import { presetProject } from '../src/core/presets.ts';
import { setValue } from '../src/core/resolve.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const root = mkdtempSync(join(tmpdir(), 'stb-files-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];
let url = '';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any, x: any) => unknown, arg?: unknown) => page.evaluate(([f, x]: [string, unknown]) => new Function('a', 'x', `return (${f})(a, x)`)((window as any).sansBuilder, x), [fn.toString(), arg]);
const cells = (): Promise<Record<string, string>> => page.evaluate(() => {
  const out: Record<string, string> = {};
  for (const b of document.querySelectorAll<HTMLElement>('.cell')) out[b.dataset.letter!] = b.querySelector('canvas')!.toDataURL();
  return out;
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const saved = () => page.waitForFunction(() => (window as any).sansBuilder.savedAll(), null, { timeout: 5000 });
const file = (project: string, rel = 'project.json') => readFileSync(join(root, project, rel), 'utf8');
/** Load the app and wait until the project has been read. */
async function open() {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.row');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true);
}

describe.skipIf(!pw)('files and proofs in a browser', () => {
  beforeAll(async () => {
    // A version 1 file, as phases 1 to 5 wrote it, in the folder that opens first.
    mkdirSync(join(root, 'untitled'), { recursive: true });
    writeFileSync(join(root, 'untitled', 'project.json'), serializeProject(setValue(defaultProject(), 'weight.stem', 96)).replace(`"version": ${PROJECT_VERSION}`, '"version": 1'));
    server = await createServer({
      configFile: false, root: repoRoot, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 },
      plugins: [{ name: 'local-file-server', configureServer: (s) => void s.middlewares.use(createApi({ projectDir: join(root, 'untitled'), projectsRoot: root, repoRoot })) }],
    });
    await server.listen();
    const addr = server.httpServer!.address();
    url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
    browser = await pw.chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e: Error) => errors.push(String(e)));
    await open();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(root, { recursive: true, force: true });
  });

  // Phase 8 moved the file to version 3: the file is saved at the current version.
  it('opens a version 1 file, keeps a copy of it, and saves it as the current version', async () => {
    expect(await app((a) => a.state.project.weight.stem)).toBe(96);
    expect(await app((a) => a.state.project.version)).toBe(PROJECT_VERSION);
    // The first save after a migration keeps the old file beside the new one.
    await app((a) => a.commit(a.setValue(a.state.project, 'weight.stem', 97)));
    await saved();
    expect(JSON.parse(file('untitled')).version).toBe(PROJECT_VERSION);
    expect(JSON.parse(file('untitled', 'project.v1.json')).version).toBe(1);
  });

  it('shows the open folder in the header', async () => {
    expect(await page.locator('#project').inputValue()).toBe('untitled');
  });

  it('names the font and writes the brief in the panel, and export uses the name', async () => {
    await page.fill('#font-family', 'Book Sans');
    await page.press('#font-family', 'Enter');
    await page.fill('#font-style', 'Bold');
    await page.press('#font-style', 'Enter');
    await page.fill('#brief-use', 'book text');
    await page.press('#brief-use', 'Enter');
    await page.fill('#brief-size', '10.5');
    await page.press('#brief-size', 'Enter');
    const p = await app((a) => a.state.project);
    expect(p.font).toEqual({ family: 'Book Sans', style: 'Bold' });
    expect(p.brief).toEqual({ use: 'book text', size: 10.5 });
    // One step of undo each.
    await page.locator('#editor').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press(`${MOD}+z`);
    expect((await app((a) => a.state.project.brief)).size).toBe(10);
    await page.keyboard.press(`${MOD}+Shift+z`);
    await page.click('#export-otf');
    await page.waitForFunction(() => /BookSans-Bold\.otf/.test(document.getElementById('status-right')!.textContent!));
    expect(existsSync(join(root, 'untitled', 'exports', 'BookSans-Bold.otf'))).toBe(true);
  });

  it('saves as a new folder, with its undo history, and keeps working there', async () => {
    await saved();
    const before = file('untitled');
    const undoable = await app((a) => a.canUndo());
    await page.click('#save-as');
    await page.fill('#save-as-name', 'Book Sans');
    await page.press('#save-as-name', 'Enter');
    await page.waitForFunction(() => (document.getElementById('project') as HTMLSelectElement).value === 'Book Sans');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true);
    expect(file('Book Sans')).toBe(before);
    expect(await app((a) => a.canUndo())).toBe(undoable);
    await app((a) => a.commit(a.setValue(a.state.project, 'weight.stem', 120)));
    await saved();
    expect(JSON.parse(file('Book Sans')).weight.stem).toBe(120);
    expect(file('untitled')).toBe(before);
  });

  it('opens another folder from the menu, and the first one reopens identically', async () => {
    const before = { project: file('Book Sans'), cells: await cells(), canUndo: await app((a) => a.canUndo()) };
    await page.selectOption('#project', 'untitled');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true && (window as any).sansBuilder.state.project.weight.stem === 97);
    expect(await cells()).not.toEqual(before.cells);
    await page.selectOption('#project', 'Book Sans');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true && (window as any).sansBuilder.state.project.weight.stem === 120);
    expect(await cells()).toEqual(before.cells);
    expect(await app((a) => a.canUndo())).toBe(before.canUndo);
    await saved();
    expect(file('Book Sans')).toBe(before.project);
  });

  it('reopens identically after a reload', async () => {
    await page.selectOption('#preset', 'grotesque');
    await saved();
    const before = { project: file('Book Sans'), history: file('Book Sans', 'history.json'), cells: await cells() };
    await open();
    expect(await page.locator('#project').inputValue()).toBe('Book Sans');
    expect(await cells()).toEqual(before.cells);
    await saved();
    expect(file('Book Sans')).toBe(before.project);
    expect(file('Book Sans', 'history.json')).toBe(before.history);
    expect(JSON.parse(before.project).letters).toEqual(presetProject('grotesque').letters);
  });

  it('opens a file from a newer version read-only, and says so', async () => {
    mkdirSync(join(root, 'From the future'));
    const text = serializeProject(setValue(defaultProject(), 'weight.stem', 88)).replace(`"version": ${PROJECT_VERSION}`, '"version": 9');
    writeFileSync(join(root, 'From the future', 'project.json'), text);
    await open(); // the menu lists folders when the page loads
    await page.selectOption('#project', 'From the future');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true && (window as any).sansBuilder.state.project.weight.stem === 88);
    expect(await page.locator('#status-right').textContent()).toMatch(/newer/i);
    await app((a) => a.commit(a.setValue(a.state.project, 'weight.stem', 89)));
    await page.waitForTimeout(800);
    expect(file('From the future')).toBe(text);
    await page.selectOption('#project', 'Book Sans');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded === true && (window as any).sansBuilder.state.project.font?.family === 'Book Sans');
  });

  it('filters the parameter rows by typing, across every parameter, and Escape clears it', async () => {
    const shown = () => page.locator('#rows .row:visible').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.id));
    const all = await shown();
    await page.fill('#filter', 'join');
    const rows = await shown();
    expect(rows.length).toBeGreaterThan(1);
    for (const id of rows) expect(id, id).toMatch(/join/i);
    expect(rows).toContain('traits.joinDepth');
    expect(rows).toContain('hook.join'); // not in the default view, and not a part of the n
    await page.press('#filter', 'Escape');
    expect(await page.inputValue('#filter')).toBe('');
    expect(await shown()).toEqual(all);
    // Labels count as well as ids.
    await page.fill('#filter', 'Stem weight');
    expect(await shown()).toContain('weight.stem');
    await page.fill('#filter', '');
  });

  it('prints a proof page set in the font, and nothing else', async () => {
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).printed = 0;
      window.print = () => void ((window as any).printed++); // eslint-disable-line @typescript-eslint/no-explicit-any
    });
    await page.click('#proof-print');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await page.evaluate(() => (window as any).printed)).toBe(1);
    const sheet = page.locator('#print-sheet');
    const text = await sheet.textContent();
    expect(text).toContain('Book Sans');
    expect(text).toContain('abcdefghijklmnopqrstuvwxyz');
    const family = await sheet.locator('.print-text').first().evaluate((el: HTMLElement) => getComputedStyle(el).fontFamily);
    expect(family).toMatch(/Proof \d+/);
    await page.emulateMedia({ media: 'print' });
    expect(await page.isVisible('#print-sheet')).toBe(true);
    for (const id of ['panel', 'work', 'letters', 'proof']) expect(await page.isVisible(`#${id}`), id).toBe(false);
    mkdirSync(join(repoRoot, 'build/review'), { recursive: true });
    await page.pdf({ path: join(repoRoot, 'build/review/phase6-print.pdf'), format: 'Letter', printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    expect(await page.isVisible('#print-sheet')).toBe(false);
  });

  it('raised no errors', () => {
    expect(errors).toEqual([]);
  });
});
