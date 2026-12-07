// Phase 2 on screen: the proof set in the live font, sidebearings in the word strip,
// the rhythm strip, the word line and the spacing panel. Runs in Chromium against a
// real dev server, only where Playwright is installed (see tests/helpers.ts).
//
// Done when, second half: the proof updates within 300 ms of an edit.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const PROOF_BUDGET_MS = 300;

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-spacing-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

const canvasData = (id: string) => page.evaluate((cid: string) => (document.getElementById(cid) as HTMLCanvasElement).toDataURL(), id);
const field = (id: string) => page.locator(`[id="p-${id}"]`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any) => unknown, arg?: unknown) => page.evaluate(([f, x]: [string, unknown]) => new Function('a', 'x', `return (${f})(a, x)`)((window as any).sansBuilder, x), [fn.toString(), arg]);
const project = () => JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8'));

/** Wait for the proof to cover the latest edit. Returns how long that took after the edit. */
async function proofLatency(): Promise<number> {
  await page.waitForFunction(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const a = (window as any).sansBuilder;
    return a.proof.forEdit >= a.lastEditAt && a.proof.appliedAt > 0;
  }, null, { timeout: 5000 });
  return app((a) => a.proof.appliedAt - a.lastEditAt) as Promise<number>;
}

/** Width of a string in the proof font at 1000 px, which is one px per font unit. */
const proofWidth = (text: string) => page.evaluate((t: string) => {
  const span = document.createElement('span');
  span.textContent = t;
  span.style.cssText = `position:absolute;white-space:pre;font-size:1000px;font-family:${document.getElementById('proof-text')!.style.fontFamily}`;
  document.body.append(span);
  const w = span.getBoundingClientRect().width;
  span.remove();
  return w;
}, text);

/** Client position of the middle of one side space of the i-th letter in the word strip. */
async function sidePoint(index: number, side: 'left' | 'right') {
  const g = await app((a) => a.stripGeometry());
  const box = await page.locator('#strip-canvas').boundingBox();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s = (g as any).slots[index];
  const fx = side === 'left' ? s.x + s.lsb / 2 : s.x + s.lsb + s.width + (s.advance - s.lsb - s.width) / 2;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gg = g as any;
  return { x: box.x + gg.originX + fx * gg.scale, y: box.y + gg.baseY - (gg.xHeight / 2) * gg.scale };
}

describe.skipIf(!pw)('spacing and the proof in a browser', () => {
  beforeAll(async () => {
    server = await createServer({
      configFile: false,
      root: repoRoot,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0 },
      plugins: [{ name: 'local-file-server', configureServer: (s) => void s.middlewares.use(createApi({ projectDir, repoRoot })) }],
    });
    await server.listen();
    const addr = server.httpServer!.address();
    browser = await pw.chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e: Error) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`);
    await page.waitForSelector('.row');
    await page.waitForFunction(() => (window as any).sansBuilder?.proof?.appliedAt > 0, null, { timeout: 10_000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('sets the proof in the live font, with the advances of the model', async () => {
    const model = (await app((a) => a.state.model.letters.map((l: { name: string; advance: number }) => [l.name, l.advance]))) as [string, number][];
    const adv = Object.fromEntries(model);
    expect(await proofWidth('nnoonoon')).toBeCloseTo(4 * adv.n + 4 * adv.o, 0);
    expect(await page.locator('#proof-waterfall > *').count()).toBeGreaterThan(5);
    // Words made only of the letters that exist (n and o in phase 2, eight letters from
    // phase 3). From phase 7 the capitals and figures exist too, and the proof uses them.
    const have = ((await app((a) => a.state.model.glyphs.map((l: { name: string }) => l.name))) as string[]).join('');
    expect(await page.inputValue('#proof-text')).toMatch(new RegExp(`^[${have} ]+$`));
  });

  it(`updates the proof within ${PROOF_BUDGET_MS} ms of an edit`, async () => {
    const samples: number[] = [];
    for (const v of ['90', '120', '60', '200', '40', '84']) {
      await field('weight.stem').fill(v);
      samples.push(await proofLatency());
      const n = (await app((a) => a.state.model.byName.n.advance)) as number;
      expect(await proofWidth('n'), `stem ${v}`).toBeCloseTo(n, 0);
    }
    console.log(`proof latency after typing: ${samples.map((s) => s.toFixed(0)).join(', ')} ms`);
    for (const s of samples) expect(s).toBeLessThan(PROOF_BUDGET_MS);
  });

  it(`keeps up while a value is scrubbed: the proof covers the last edit within ${PROOF_BUDGET_MS} ms`, async () => {
    const label = page.locator('.row[data-id="spacing.spaceRatio"] label');
    const box = await label.boundingBox();
    await page.mouse.move(box.x + 10, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(box.x + 10 + i * 3, box.y + box.height / 2);
      await page.waitForTimeout(8); // about a frame apart, like a hand
    }
    await page.mouse.up();
    const latency = await proofLatency();
    console.log(`proof latency after a 40-step scrub: ${latency.toFixed(0)} ms`);
    expect(latency).toBeLessThan(PROOF_BUDGET_MS);
    await page.click('.row[data-id="spacing.spaceRatio"] .reset');
  });

  it('shows the spacing parameters and the sides of the selected letter', async () => {
    expect(await page.locator('.row[data-id="spacing.spaceRatio"]').count()).toBe(1);
    expect(await page.locator('.siderow').count()).toBe(2);
    expect(await page.locator('.group', { hasText: 'Sides of n' }).textContent()).toContain('Left: x-height stem (n m r i j p ı)'); // u left the class in phase 3; the dotless i joined it in phase 8
    const lsb = (await app((a) => a.state.model.byName.n.lsb)) as number;
    expect(await page.inputValue('#s-left')).toBe(String(lsb));
    await page.click('[data-letter="o"]');
    // Phase 5: the bowls of b and p are built from arches, so the o's right side is its own
    // (DECISIONS.md, phase 5).
    expect(await page.locator('.group', { hasText: 'Sides of o' }).textContent()).toContain('Right: unique');
    await page.click('[data-letter="b"]');
    expect(await page.locator('.group', { hasText: 'Sides of b' }).textContent()).toContain('Right: bowl (b p)');
    await page.click('[data-letter="n"]');
  });

  it('moves a side class when a sidebearing is dragged, and only the letter with Alt', async () => {
    await page.fill('#strip-text', 'nnoonoon');
    const before = (await app((a) => [a.state.model.byName.n.lsb, a.state.model.byName.o.lsb])) as number[];
    const scale = ((await app((a) => a.stripGeometry())) as { scale: number }).scale;

    // Drag the left side of the second n outward (to the left) by 40 units. One pixel
    // is several units at this size, so the result is within a pixel of 40.
    const px = 1 / scale;
    let p = await sidePoint(1, 'left');
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x - 40 * scale, p.y, { steps: 4 });
    await page.mouse.up();
    const cls = (await app((a) => a.state.project.sideClasses?.['xstem-left'])) as number;
    expect(Math.abs(cls - 40)).toBeLessThanOrEqual(px);
    expect(await app((a) => a.state.model.byName.n.lsb)).toBe(before[0] + cls);
    expect(await app((a) => a.state.model.byName.o.lsb)).toBe(before[1]);

    // Alt-drag the right side of the first n outward: the n only. (Until phase 5 this was
    // the o's right side; that side is the o's own now, so it has no class to leave.)
    p = await sidePoint(0, 'right');
    await page.keyboard.down('Alt');
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 30 * scale, p.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const own = (await app((a) => a.state.project.letters.n?.spacing?.right)) as number;
    expect(Math.abs(own - 30)).toBeLessThanOrEqual(px);
    expect(await app((a) => a.state.project.sideClasses?.['arch-right'])).toBeUndefined();

    // Both show in the panel; the letter-only offset gets its own row.
    await page.click('[data-letter="n"]');
    expect(await page.locator('.siderow').count()).toBe(3);
    await page.waitForTimeout(700);
    expect(project().letters.n.spacing.right).toBe(own);

    // Double-click resets a side; Alt+double-click resets the letter-only offset.
    p = await sidePoint(0, 'right');
    await page.keyboard.down('Alt');
    await page.mouse.dblclick(p.x, p.y);
    await page.keyboard.up('Alt');
    expect(await app((a) => a.state.project.letters.n)).toBeUndefined();
    p = await sidePoint(1, 'left');
    await page.mouse.dblclick(p.x, p.y);
    expect(await app((a) => a.state.project.sideClasses)).toBeUndefined();
    expect(await app((a) => [a.state.model.byName.n.lsb, a.state.model.byName.o.lsb])).toEqual(before);
    await page.click('[data-letter="n"]');
  });

  it('types a sidebearing into the panel as a class value', async () => {
    const auto = (await app((a) => a.state.model.byName.n.lsb)) as number;
    await page.fill('#s-left', String(auto + 3));
    expect(await app((a) => a.state.project.sideClasses?.['xstem-left'])).toBe(3);
    await page.click('.siderow[data-side="left"] .reset');
    expect(await app((a) => a.state.project.sideClasses)).toBeUndefined();
  });

  it('draws the rhythm strip and hides it with R', async () => {
    expect(await page.isVisible('#rhythm')).toBe(true);
    const drawn = await canvasData('rhythm');
    await field('spacing.spaceRatio').fill('0.4');
    expect(await canvasData('rhythm')).not.toBe(drawn);
    await page.click('.row[data-id="spacing.spaceRatio"] .reset');
    await page.locator('#editor').hover();
    await page.keyboard.press('r');
    expect(await page.isVisible('#rhythm')).toBe(false);
    await page.keyboard.press('r');
    expect(await page.isVisible('#rhythm')).toBe(true);
  });

  it('draws real words made of the letters that exist', async () => {
    const words = (await app((a) => a.words())) as string[];
    const have = ((await app((a) => a.state.model.letters.map((l: { name: string }) => l.name))) as string[]).join('');
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) expect(w).toMatch(new RegExp(`^[${have}]+$`));
    const blank = await page.evaluate(() => {
      const c = document.getElementById('words-canvas') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      return d.every((v, i) => i % 4 === 3 || v === d[i % 4]);
    });
    expect(blank).toBe(false);
  });

  it('fills the strip with the control string of the selected letter', async () => {
    await page.click('[data-letter="o"]');
    await page.click('#control');
    expect(await page.inputValue('#strip-text')).toBe('nnonn ooooo');
    await page.click('[data-letter="n"]');
  });

  it('collapses the proof and opens it again', async () => {
    await page.click('#proof-toggle');
    expect(await page.isVisible('#proof-text')).toBe(false);
    await page.click('#proof-toggle');
    expect(await page.isVisible('#proof-text')).toBe(true);
    expect(errors).toEqual([]);
  });
});
