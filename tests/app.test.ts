// Done when: every default-view parameter redraws n and o live.
// This is the on-screen half of that check. The app runs in Chromium against a real
// dev server, a value is typed into each field, and the editor canvas has to change
// in the same turn. Runs only where Playwright is installed (see tests/helpers.ts).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { SCHEMA } from '../src/core/schema.ts';
import { GLYPHS, LETTERS } from '../src/core/assemble.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-app-'));
let server: ViteDevServer;
let url = '';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

const canvasData = (id: string) => page.evaluate((cid: string) => (document.getElementById(cid) as HTMLCanvasElement).toDataURL(), id);
const field = (id: string) => page.locator(`[id="p-${id}"]`);
const waitForSave = () => page.waitForTimeout(700);

/**
 * The panel's order: Font and Traits, then (from phase 7) the Caps group with every
 * capital and figure value, then the parts, then Spacing, each in schema order.
 */
const panelOrder = (defs: typeof SCHEMA) => {
  const rank = (d: (typeof SCHEMA)[number]) => (d.caps ? 1 : d.part ? 2 : d.group === 'Spacing' ? 3 : 0);
  return defs.map((d, i) => [d, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([d]) => d);
};

describe.skipIf(!pw)('the app in a browser', () => {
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
    url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
    browser = await pw.chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', (e: Error) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForSelector('.row');
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('opens on the n with the default parameters, the word strip and both letters', async () => {
    expect(await page.locator('.row').count()).toBe(SCHEMA.filter((d) => d.defaultView).length);
    expect(await page.inputValue('#strip-text')).toBe('nnoonon');
    expect(await page.locator('.cell').count()).toBe(GLYPHS.length); // phase 1 had n and o; phase 7 added capitals and figures
    expect(await page.locator('.cell.selected').getAttribute('data-letter')).toBe('n');
    expect(await page.textContent('#status-left')).toContain('width 448');
    expect(errors).toEqual([]);
  });

  // Which letters a change reaches is decided by the model: the editor has to redraw
  // exactly when the letter it shows changed, in shape, spacing or guides. In phase 1 this
  // was a fixed rule (an o has no join, so the join parameters left it alone). From
  // phase 2 every letter's spacing follows the n counter, so a join change can move the
  // o by a unit or not, depending on rounding. tests/letters.test.ts still checks that
  // the join parameters never change the shape of the o.
  const letterState = (letter: string) => page.evaluate((l: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const m = (window as any).sansBuilder.state.model;
    const L = m.byName[l];
    return JSON.stringify([L.contours, L.lsb, L.advance, m.metrics]); // metrics move the guides
  }, letter);

  it.each(SCHEMA.filter((d) => d.defaultView).map((d) => [d.id, d] as const))('typing a new %s redraws the letters that read it and the word strip, at once', async (id, def) => {
    const from = Number(await field(id).inputValue());
    const to = Number((from + def.step * 4).toFixed(4));
    // From phase 3 every letter is checked, not only n and o, and the word strip
    // (`nnoonon`) has to redraw exactly when its n or o changed. Every default-view
    // parameter has to reach at least one letter.
    let reached = false;
    try {
      for (const letter of LETTERS) {
        await page.click(`[data-letter="${letter}"]`);
        const before = { editor: await canvasData('editor'), strip: await canvasData('strip-canvas'), letter: await letterState(letter), words: (await letterState('n')) + (await letterState('o')) };
        await field(id).fill(String(to));
        // No waiting: the redraw happens inside the input event.
        const after = { editor: await canvasData('editor'), strip: await canvasData('strip-canvas'), letter: await letterState(letter), words: (await letterState('n')) + (await letterState('o')) };
        expect(after.editor !== before.editor, `${letter} editor after ${id} = ${to}`).toBe(after.letter !== before.letter);
        reached ||= after.letter !== before.letter;
        // The strip fits ascender to descender, so even those two move it.
        expect(after.strip !== before.strip, `word strip after ${id} = ${to}`).toBe(after.words !== before.words);
        expect(await page.locator(`.row[data-id="${id}"]`).getAttribute('class')).toContain('changed');
        await page.click(`.row[data-id="${id}"] .reset`);
        expect(await field(id).inputValue()).toBe(from.toFixed(def.step >= 1 ? 0 : 2));
        expect(await canvasData('editor')).toBe(before.editor);
      }
    } finally {
      await page.click('[data-letter="n"]');
    }
    expect(reached, `${id} reaches a letter`).toBe(true);
  });

  it('steps with the arrow keys, ten at a time with Shift, and scrubs by dragging the name', async () => {
    const stem = field('weight.stem');
    await stem.focus();
    await page.keyboard.press('ArrowUp');
    expect(await stem.inputValue()).toBe('85');
    await page.keyboard.press('Shift+ArrowUp');
    expect(await stem.inputValue()).toBe('95');
    await page.keyboard.press('ArrowDown');
    expect(await stem.inputValue()).toBe('94');
    const label = page.locator('.row[data-id="weight.stem"] label');
    const box = await label.boundingBox();
    await page.mouse.move(box.x + 10, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 10 + 30, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await stem.inputValue()).toBe('104'); // 30 px is ten steps
    await page.click('.row[data-id="weight.stem"] .reset');
    expect(await stem.inputValue()).toBe('84');
  });

  it('shows every parameter with Show: all, and the parts of the selected letter', async () => {
    await page.click('#show-all');
    const ids = (await page.locator('.row').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.id))) as string[];
    expect(ids).toEqual(panelOrder(SCHEMA.filter((d) => !d.part || d.part === 'stem' || d.part === 'arch')).map((d) => d.id)); // the parts the n reads
    await page.click('[data-letter="o"]');
    const forO = (await page.locator('.row').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.id))) as string[];
    expect(forO).toEqual(panelOrder(SCHEMA.filter((d) => !d.part || d.part === 'round')).map((d) => d.id));
    // A part parameter shows what it inherits: the o counter follows the font's counter width.
    await field('proportion.counterWidth').fill('300');
    expect(await field('round.width').inputValue()).toBe('342');
    await page.click('.row[data-id="proportion.counterWidth"] .reset');
    await page.click('[data-letter="n"]');
    await page.click('#show-all');
  });

  it('switches to white shapes with W, filled letters with Space and hides guides with G', async () => {
    await page.locator('#editor').hover();
    await page.mouse.move(5, 400); // off the letter
    const normal = await canvasData('editor');
    const strip = await canvasData('strip-canvas');
    for (const key of ['w', 'Space', 'g']) {
      await page.keyboard.press(key);
      expect(await canvasData('editor'), key).not.toBe(normal);
      if (key === 'w') expect(await canvasData('strip-canvas')).not.toBe(strip);
      await page.keyboard.press(key);
      expect(await canvasData('editor'), `${key} again`).toBe(normal);
    }
  });

  it('draws in a dark theme, canvases included', async () => {
    const pixel = () => page.evaluate(() => {
      const c = document.getElementById('editor') as HTMLCanvasElement;
      return Array.from(c.getContext('2d')!.getImageData(2, 2, 1, 1).data);
    });
    const light = await pixel();
    await page.click('#theme'); // light
    await page.click('#theme'); // dark
    expect(await page.textContent('#theme')).toBe('Theme: dark');
    const dark = await pixel();
    expect(light[0]).toBeGreaterThan(200);
    expect(dark[0]).toBeLessThan(60);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(17, 17, 17)');
    await page.click('#theme'); // back to system
  });

  it('selects a letter from the word strip and names what is under the cursor', async () => {
    const box = await page.locator('#strip-canvas').boundingBox();
    await page.mouse.click(box.x + 205, box.y + 75); // third letter of nnoonon
    expect(await page.locator('.cell.selected').getAttribute('data-letter')).toBe('o');
    const ed = await page.locator('#editor').boundingBox();
    await page.mouse.move(ed.x + ed.width / 2, ed.y + ed.height * 0.335); // top of the o
    expect(await page.textContent('#status-left')).toMatch(/^round/);
    await page.click('[data-letter="n"]');
  });

  it('redraws everything inside one frame', async () => {
    const ms = await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const app = (window as any).sansBuilder;
      const samples: number[] = [];
      for (let i = 0; i < 60; i++) {
        const next = app.setValue(app.state.project, 'weight.stem', 60 + (i % 50));
        const t0 = performance.now();
        app.update(next, false);
        samples.push(performance.now() - t0);
      }
      app.update(app.setValue(app.state.project, 'weight.stem', 84), false);
      return samples.sort((a, b) => a - b)[30];
    });
    console.log(`rebuild and redraw of every region: ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(16);
  });

  it('saves the project as it changes and opens it again after a reload', async () => {
    await field('traits.tension').fill('0.4');
    await waitForSave();
    const file = join(projectDir, 'project.json');
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8')).traits).toEqual({ tension: 0.4 });
    await page.reload();
    await page.waitForSelector('.row');
    await page.waitForFunction(() => (document.querySelector('[id="p-traits.tension"]') as HTMLInputElement)?.value === '0.40');
    expect(await page.locator('.row[data-id="traits.tension"]').getAttribute('class')).toContain('changed');
  });

  it('resets everything, and takes the reset back', async () => {
    await page.click('#reset-all');
    expect(await field('traits.tension').inputValue()).toBe('0.15');
    expect(await page.textContent('#reset-all')).toBe('Undo reset');
    await page.click('#reset-all');
    expect(await field('traits.tension').inputValue()).toBe('0.40');
    await page.click('#reset-all');
    await waitForSave();
    expect(JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')).traits).toEqual({});
  });

  it('exports an OTF of the current letters to the project folder', async () => {
    await page.click('#export-otf');
    await page.waitForFunction(() => document.getElementById('status-right')!.textContent!.includes('Saved'));
    // Phase 6: the file is named after the font, which is "Untitled Regular" until it is
    // named in the panel (it was the fixed "Sans Builder Test" until then).
    const bytes = readFileSync(join(projectDir, 'exports/Untitled-Regular.otf'));
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('OTTO');
    expect(errors).toEqual([]);
  });
});
