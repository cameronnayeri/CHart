// Phase 7 on screen: capitals and figures in the grid, the editor, the word strip and the
// proof, and the Caps group in the panel. Runs only where Playwright is installed.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { CAPS, FIGURES, LETTERS } from '../src/core/assemble.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-caps-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

const cells = (): Promise<Record<string, string>> => page.evaluate(() => {
  const out: Record<string, string> = {};
  for (const b of document.querySelectorAll<HTMLElement>('.cell')) out[b.dataset.letter!] = b.querySelector('canvas')!.toDataURL();
  return out;
});
const field = (id: string) => page.locator(`[id="p-${id}"]`);
const groups = (): Promise<string[]> => page.locator('#rows .group').allTextContents();

describe.skipIf(!pw)('capitals and figures in a browser', () => {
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
    await page.goto(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.row');
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('shows the lowercase, then the capitals, then the figures in the grid', async () => {
    const order = await page.locator('.cell').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.letter));
    // Phase 8 adds its glyphs after these.
    expect(order.slice(0, 62)).toEqual([...LETTERS, ...CAPS, ...FIGURES]);
  });

  it('shows the Caps group for a capital or a figure, and not for a lowercase letter', async () => {
    await page.click('[data-letter="n"]');
    expect((await groups()).some((g) => g.startsWith('Caps'))).toBe(false);
    for (const c of ['H', '5']) {
      await page.click(`[data-letter="${c}"]`);
      expect((await groups()).some((g) => g.startsWith('Caps')), c).toBe(true);
      expect(await field('metrics.capHeight').count()).toBe(1);
    }
  });

  it('redraws the capitals when the cap height changes, and not the lowercase', async () => {
    await page.click('[data-letter="H"]');
    const before = await cells();
    await field('metrics.capHeight').fill('740');
    const after = await cells();
    for (const c of 'HOAZ') expect(after[c], c).not.toBe(before[c]);
    for (const l of 'noae') expect(after[l], l).toBe(before[l]);
    await page.click('.row[data-id="metrics.capHeight"] .reset');
    expect(await cells()).toEqual(before);
  });

  it('sets capitals and figures in the word strip and the proof', async () => {
    await page.fill('#strip-text', 'Hamburg 2026');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const slots = await page.evaluate(() => (window as any).sansBuilder.stripGeometry().slots.map((s: any) => [s.char, s.known]));
    expect(slots.filter(([c]: [string]) => c !== ' ').every(([, known]: [string, boolean]) => known)).toBe(true);
    const text = await page.inputValue('#proof-text');
    expect(text).toMatch(/[A-Z]/);
    expect(text).toMatch(/[0-9]/);
  });

  it('raised no errors', () => {
    expect(errors).toEqual([]);
  });
});
