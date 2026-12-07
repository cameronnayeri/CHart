// Phase 3 on screen: the letter grid with its marks, letter offsets in the panel, and
// the overlay view. Done when, on screen: widening the n arch updates h, m, r, u in the
// same frame. Runs only where Playwright is installed (see tests/helpers.ts).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { CAPS, FIGURES, GLYPHS, LETTERS } from '../src/core/assemble.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-letters-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

const field = (id: string) => page.locator(`[id="p-${id}"]`);
/** Every letter cell's canvas, by letter. */
const cells = (): Promise<Record<string, string>> => page.evaluate(() => {
  const out: Record<string, string> = {};
  for (const b of document.querySelectorAll<HTMLElement>('.cell')) out[b.dataset.letter!] = b.querySelector('canvas')!.toDataURL();
  return out;
});
const marked = (cls: string): Promise<string[]> => page.evaluate((c: string) => [...document.querySelectorAll<HTMLElement>(`.cell.${c}`)].map((b) => b.dataset.letter!), cls);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const project = () => page.evaluate(() => (window as any).sansBuilder.state.project);

describe.skipIf(!pw)('letters, offsets and marks in a browser', () => {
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
    await page.goto(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`);
    await page.waitForSelector('.row');
    await page.click('#show-all');
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('shows every letter of the phase in the grid, in build order', async () => {
    const order = await page.locator('.cell').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.letter));
    // From phase 7 the capitals and figures follow the lowercase; from phase 8 the marks,
    // punctuation and symbols, then the accented letters, follow them.
    expect(order).toEqual([...GLYPHS]);
    expect(order.slice(0, 62)).toEqual([...LETTERS, ...CAPS, ...FIGURES]);
  });

  it('opens every letter in the editor', async () => {
    for (const l of LETTERS) {
      await page.click(`[data-letter="${l}"]`);
      expect(await page.locator('.cell.selected').getAttribute('data-letter')).toBe(l);
      expect(await page.textContent('#status-left')).toContain(`${l}  ·  width`);
    }
    await page.click('[data-letter="n"]');
    expect(errors).toEqual([]);
  });

  it('widens h, m, r and u in the same frame as the n, and marks the letters it changed', async () => {
    const before = await cells();
    await field('arch.width').fill('320');
    // No waiting: the grid redraws inside the input event.
    const after = await cells();
    const changed = LETTERS.filter((l) => after[l] !== before[l]);
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(changed, l).toContain(l);
    // The other letters keep their shapes (tests/propagation.test.ts), but their
    // spacing follows the n counter, so a round may move by a unit. The marks follow
    // the model exactly.
    const moved = await page.evaluate(() => [...(window as any).sansBuilder.state.affected]); // eslint-disable-line @typescript-eslint/no-explicit-any
    // From phase 7 that includes the capitals and figures, whose spacing follows the n too.
    expect(await marked('affected')).toEqual(GLYPHS.filter((l) => moved.includes(l)));
    await page.click('.row[data-id="arch.width"] .reset');
  });

  it('edits one letter in letter scope, keeps the offset when the n changes, and resets it', async () => {
    await page.click('[data-letter="m"]');
    await page.click('#scope');
    expect(await page.textContent('#scope')).toBe('Edit: m only');
    await field('arch.width').fill('210');
    expect((await project()).letters, JSON.stringify((await project()).letters)).toEqual({ m: { offsets: { 'arch.width': -70 } } });
    expect(await marked('offsets')).toEqual(['m']);
    expect(await page.locator('.row[data-id="arch.width"]').getAttribute('class')).toContain('changed');
    expect(await page.locator('#rows .letter-group .offset-row').count()).toBe(1);

    // Back to editing every letter: the n arch widens and the m follows, keeping -70.
    await page.click('#scope');
    expect(await page.textContent('#scope')).toBe('Edit: all letters');
    await field('arch.width').fill('300');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = await page.evaluate(() => (window as any).sansBuilder.state.model.byName.m.parts.filter((p: any) => p.type === 'arch').map((p: any) => p.inputs.counter));
    expect(m).toEqual([230, 230]);

    // Reset the offset from the Letter group: the m inherits again.
    await page.click('#rows .letter-group .offset-row[data-id="arch.width"] .reset');
    expect((await project()).letters).toEqual({});
    expect(await marked('offsets')).toEqual([]);
    await page.click('.row[data-id="arch.width"] .reset');
    await page.click('[data-letter="n"]');
  });

  // Review after phase 7: with one letter selected and Edit set to that letter, a drag on
  // a parameter's name moved it one step and stopped. The first step stored a new letter
  // offset, the panel rebuilt its rows, and the row under the pointer went with them.
  it('scrubs and types a value in letter scope as far as the drag goes', async () => {
    await page.click('[data-letter="m"]');
    await page.click('#scope');
    expect(await page.textContent('#scope')).toBe('Edit: m only');
    const scrub = async (id: string, px: number) => {
      const label = page.locator(`.row[data-id="${id}"] label`);
      await label.scrollIntoViewIfNeeded();
      const box = (await label.boundingBox())!;
      const x = box.x + 8, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 20; i++) await page.mouse.move(x + (px * i) / 20, y);
      await page.mouse.up();
    };
    const stem = Number(await field('weight.stem').inputValue());
    await scrub('weight.stem', 60); // 3 px a step
    expect(Number(await field('weight.stem').inputValue())).toBe(stem + 20);
    expect((await project()).letters.m.offsets['weight.stem']).toBe(20);
    // Typing one character at a time keeps the cursor in the field while the offset row appears.
    await page.click('.row[data-id="weight.stem"] .reset');
    await field('weight.stem').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('97');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('p-weight.stem');
    expect((await project()).letters.m.offsets['weight.stem']).toBe(97 - stem);
    await page.click('.row[data-id="weight.stem"] .reset');
    expect((await project()).letters).toEqual({});
    await page.click('#scope');
    await page.click('[data-letter="n"]');
  });

  it('stacks related letters on the selected one with O', async () => {
    const plain = await page.evaluate(() => (document.getElementById('editor') as HTMLCanvasElement).toDataURL());
    await page.locator('#editor').hover();
    await page.keyboard.press('o');
    expect(await page.evaluate(() => (document.getElementById('editor') as HTMLCanvasElement).toDataURL())).not.toBe(plain);
    expect(await page.textContent('#status-left')).toContain('overlay n h u');
    await page.keyboard.press('o');
    expect(await page.evaluate(() => (document.getElementById('editor') as HTMLCanvasElement).toDataURL())).toBe(plain);
    expect(errors).toEqual([]);
  });
});
