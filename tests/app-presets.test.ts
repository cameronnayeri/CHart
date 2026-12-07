// Phase 5 on screen: the full lowercase, a new font from a preset, and a letter's
// construction (alternates) in the Letter group. Runs only where Playwright is
// installed (see tests/helpers.ts).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { presetProject } from '../src/core/presets.ts';
import { serializeProject } from '../src/core/project.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-presets-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

const cells = (): Promise<Record<string, string>> => page.evaluate(() => {
  const out: Record<string, string> = {};
  for (const b of document.querySelectorAll<HTMLElement>('.cell')) out[b.dataset.letter!] = b.querySelector('canvas')!.toDataURL();
  return out;
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const project = () => page.evaluate(() => (window as any).sansBuilder.state.project);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const saved = () => page.waitForFunction(() => (window as any).sansBuilder.savedAll(), null, { timeout: 5000 });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

describe.skipIf(!pw)('presets and alternates in a browser', () => {
  beforeAll(async () => {
    server = await createServer({
      configFile: false, root: repoRoot, logLevel: 'silent', server: { host: '127.0.0.1', port: 0 },
      plugins: [{ name: 'local-file-server', configureServer: (s) => void s.middlewares.use(createApi({ projectDir, repoRoot })) }],
    });
    await server.listen();
    const addr = server.httpServer!.address();
    browser = await pw.chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e: Error) => errors.push(String(e)));
    // Network idle: the project has been read and saving is on.
    await page.goto(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.row');
    // Every parameter, so the hook's Part group shows when a letter has a hook.
    await page.click('#show-all');
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('is called CHart', async () => {
    expect(await page.title()).toBe('CHart');
    expect(await page.locator('header span').first().textContent()).toBe('CHart');
  });

  it('shows a to z in the letter grid', async () => {
    const letters = await page.locator('.cell').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.letter));
    // From phase 7 the capitals and figures are in the grid as well.
    // Phase 8 adds punctuation, symbols and accented letters; the letters and figures are these.
    expect(letters.filter((l: string) => /^[A-Za-z0-9]$/.test(l)).sort().join('')).toBe('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz');
  });

  it('starts a new font from each preset as one step of undo, and saves it', async () => {
    const blank = await cells();
    for (const id of ['grotesque', 'humanist', 'geometric']) {
      await page.selectOption('#preset', id);
      expect(await project(), id).toEqual(presetProject(id));
      // The menu goes back to its prompt, so the same preset can be chosen again.
      expect(await page.locator('#preset').inputValue()).toBe('');
      await saved();
      expect(readFileSync(join(projectDir, 'project.json'), 'utf8')).toBe(serializeProject(presetProject(id)));
    }
    const geometric = await cells();
    for (const l of 'aeonsg') expect(geometric[l], l).not.toBe(blank[l]);
    // Three presets, three steps back to the blank font.
    for (let i = 0; i < 3; i++) await page.keyboard.press(`${MOD}+z`);
    expect((await project()).letters).toEqual({});
    expect(await cells()).toEqual(blank);
    // The blank font from the menu too.
    await page.selectOption('#preset', 'grotesque');
    await page.selectOption('#preset', 'blank');
    expect((await project()).letters).toEqual({});
  });

  it('shows the starting offsets in the Letter group, where they can be removed', async () => {
    await page.selectOption('#preset', 'grotesque');
    await page.click('[data-letter="m"]');
    const row = page.locator('#rows .letter-group .offset-row[data-id="arch.width"]');
    expect(await row.count()).toBe(1);
    await row.locator('.reset').click();
    expect((await project()).letters.m).toBeUndefined();
    await page.keyboard.press(`${MOD}+z`);
    expect((await project()).letters.m.offsets['arch.width']).toBeLessThan(0);
  });

  it('chooses a letter\'s construction in the Letter group, and the panel follows it', async () => {
    await page.click('[data-letter="a"]');
    const select = page.locator('#l-recipe');
    expect(await select.inputValue()).toBe('single');
    const groups = () => page.locator('#rows .group').allTextContents();
    expect((await groups()).some((g: string) => g.startsWith('Part: hook'))).toBe(false);
    const before = await cells();
    await select.selectOption('double');
    expect((await project()).letters.a.recipe).toBe('double');
    const after = await cells();
    expect(after.a).not.toBe(before.a);
    for (const l of 'bdpqno') expect(after[l], l).toBe(before[l]);
    // The double-storey a has a hook, so its Part group shows.
    expect((await groups()).some((g: string) => g.startsWith('Part: hook'))).toBe(true);
    await saved();
    expect(JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')).letters.a.recipe).toBe('double');
    // Back to the default stores nothing.
    await select.selectOption('single');
    expect((await project()).letters.a).toBeUndefined();
    await page.keyboard.press(`${MOD}+z`);
    expect((await project()).letters.a.recipe).toBe('double');
    expect(await page.locator('#l-recipe').inputValue()).toBe('double');
  });

  it('offers the alternates of l and t, and none for the n', async () => {
    for (const [l, names] of [['l', ['plain', 'tailed']], ['t', ['hook', 'straight']]] as const) {
      await page.click(`[data-letter="${l}"]`);
      expect(await page.locator('#l-recipe option').evaluateAll((os: HTMLOptionElement[]) => os.map((o) => o.value))).toEqual(names);
    }
    await page.click('[data-letter="n"]');
    expect(await page.locator('#l-recipe').count()).toBe(0);
  });

  it('raised no errors', () => {
    expect(errors).toEqual([]);
  });
});
