// Phase 8 on screen: kerning edited in the word strip (PLAN.md, "Kerning with side
// classes as groups, edited in the word strip"), and the new glyphs in the grid, the
// strip and the proof. Runs only where Playwright is installed.
//
//   Shift-drag on the join between two letters   the pair of their kerning groups
//   Shift-Alt-drag                                these two glyphs only (an exception)
//   Shift-double-click                            remove the pair

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { REQUIRED_CHARS } from '../src/core/charset.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-kern-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any) => unknown) => page.evaluate((f: string) => new Function('a', `return (${f})(a)`)((window as any).sansBuilder), fn.toString());
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const geometry = (): Promise<any> => app((a) => a.stripGeometry());
const kerning = () => app((a) => a.state.project.kerning ?? {}) as Promise<Record<string, number>>;

/** Client point on the join between slot i and slot i + 1 of the word strip, at half the x-height. */
async function seam(i: number) {
  const g = await geometry();
  const box = await page.locator('#strip-canvas').boundingBox();
  const s = g.slots[i + 1];
  return { x: box.x + g.originX + s.x * g.scale, y: box.y + g.baseY - (g.xHeight / 2) * g.scale };
}

async function drag(from: { x: number; y: number }, dx: number, modifiers: string[]) {
  for (const k of modifiers) await page.keyboard.down(k);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y);
  await page.mouse.up();
  for (const k of modifiers) await page.keyboard.up(k);
}

/** Wait for the proof to cover the latest edit. */
const proofReady = () => page.waitForFunction(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = (window as any).sansBuilder;
  return a.proof.forEdit >= a.lastEditAt && a.proof.appliedAt > 0;
}, null, { timeout: 10_000 });

/** Width of a string in the proof font at 1000 px, which is one px per font unit. */
const proofWidth = (text: string) => page.evaluate((t: string) => {
  const span = document.createElement('span');
  span.textContent = t;
  span.style.cssText = `position:absolute;white-space:pre;font-size:1000px;font-kerning:normal;font-family:${document.getElementById('proof-text')!.style.fontFamily}`;
  document.body.append(span);
  const w = span.getBoundingClientRect().width;
  span.remove();
  return w;
}, text);

describe.skipIf(!pw)('kerning and the new glyphs in a browser', () => {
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
    await page.waitForFunction(() => (window as any).sansBuilder?.proof?.appliedAt > 0, null, { timeout: 10_000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('has a cell in the grid for every character of the set', async () => {
    const names = new Set(await page.locator('.cell').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.letter)));
    for (const c of REQUIRED_CHARS) if (c !== ' ' && c !== ' ') expect(names.has(c), c).toBe(true);
  });

  it('draws a cell of the new glyphs when it scrolls into view', async () => {
    // Over two hundred cells: those out of sight are drawn when they come into view.
    const inked = (name: string) => page.evaluate((n: string) => {
      const c = document.querySelector<HTMLCanvasElement>(`.cell[data-letter="${n}"] canvas`)!;
      if (!c.width) return false;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 4; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) return true;
      return false;
    }, name);
    await page.locator('.cell[data-letter="Ÿ"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const c = document.querySelector<HTMLCanvasElement>('.cell[data-letter="Ÿ"] canvas')!;
      return c.width > 0;
    });
    await page.waitForTimeout(100);
    expect(await inked('Ÿ')).toBe(true);
    expect(await inked('n')).toBe(true);
    expect(await page.locator('.cell-group').allTextContents()).toEqual(['Marks, punctuation, symbols', 'Accented']);
  });

  it('sets punctuation and accented letters in the word strip', async () => {
    await page.fill('#strip-text', '«Ça, où? Größe!» — “Œuvre”');
    const g = await geometry();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(g.slots.filter((s: any) => s.char !== ' ').every((s: any) => s.known)).toBe(true);
  });

  it('kerns a pair of groups with Shift-drag on the join, and the proof follows', async () => {
    await page.fill('#strip-text', 'AVAV To Tö');
    const before = await geometry();
    await drag(await seam(0), -24, ['Shift']);
    const k = await kerning();
    expect(Object.keys(k)).toHaveLength(1);
    const value = Object.values(k)[0];
    expect(value).toBeLessThan(0);
    // The strip sets the pair closer, and so the same pair later in the line.
    const after = await geometry();
    expect(after.slots[1].x - before.slots[1].x).toBeCloseTo(value, 6);
    expect(after.slots[3].x - after.slots[2].x).toBeCloseTo(before.slots[3].x - before.slots[2].x + value, 6);
    expect(await page.textContent('#status-left')).toContain('kern');
    await proofReady();
    const adv = await app((a) => [a.state.model.byName.A.advance, a.state.model.byName.V.advance]) as number[];
    expect(await proofWidth('AV')).toBeCloseTo(adv[0] + adv[1] + value, 0);
  });

  it('kerns one pair of glyphs with Shift-Alt-drag, as an exception', async () => {
    // Slots: A V A V space T o space T ö. The join of T and o is after slot 5.
    await drag(await seam(5), -30, ['Shift', 'Alt']); // T|o
    const k = await kerning();
    expect(k['T|o']).toBeLessThan(0);
    // The exception is T with o only: T with ö keeps the group value, which is none here.
    const g = await geometry();
    const gap = (i: number) => g.slots[i + 1].x - g.slots[i].x - g.slots[i].advance;
    expect(gap(5)).toBe(k['T|o']);
    expect(gap(8)).toBe(0);
  });

  it('removes a pair with Shift-double-click, and undo brings it back', async () => {
    const p = await seam(5);
    await page.keyboard.down('Shift');
    await page.keyboard.down('Alt');
    await page.mouse.dblclick(p.x, p.y);
    await page.keyboard.up('Alt');
    await page.keyboard.up('Shift');
    expect((await kerning())['T|o']).toBeUndefined();
    await page.keyboard.press('ControlOrMeta+z');
    expect((await kerning())['T|o']).toBeLessThan(0);
  });

  it('raised no errors', () => {
    expect(errors).toEqual([]);
  });
});
