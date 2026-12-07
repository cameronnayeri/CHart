// Phase 9 on screen: the master switch, editing a master, the trait weight rules, the
// optical size, the weight preview in the proof, and Build variable. Runs only where
// Playwright is installed.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { findFontmake } from '../server/fontmake.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-masters-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any) => unknown) => page.evaluate((f: string) => new Function('a', `return (${f})(a)`)((window as any).sansBuilder), fn.toString());
const field = (id: string) => page.locator(`[id="p-${id}"]`);
const editorImage = () => page.evaluate(() => (document.getElementById('editor') as HTMLCanvasElement).toDataURL());
const proofReady = () => page.waitForFunction(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = (window as any).sansBuilder;
  return a.proof.forEdit >= a.lastEditAt && a.proof.appliedAt > 0;
}, null, { timeout: 15_000 });
/** Width of a string in the proof font at 1000 px: one px per font unit. */
const proofWidth = (text: string) => page.evaluate((t: string) => {
  const span = document.createElement('span');
  span.textContent = t;
  span.style.cssText = `position:absolute;white-space:pre;font-size:1000px;font-family:${document.getElementById('proof-text')!.style.fontFamily}`;
  document.body.append(span);
  const w = span.getBoundingClientRect().width;
  span.remove();
  return w;
}, text);

describe.skipIf(!pw)('masters in a browser', () => {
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
    await proofReady();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('switches between Light, Regular and Bold, and shows each', async () => {
    expect(await page.locator('#master-regular').getAttribute('aria-pressed')).toBe('true');
    const regular = await editorImage();
    expect(await field('weight.stem').inputValue()).toBe('84');
    await page.click('#master-bold');
    expect(await page.locator('#master-bold').getAttribute('aria-pressed')).toBe('true');
    expect(Number(await field('weight.stem').inputValue())).toBeGreaterThan(120);
    expect(await editorImage()).not.toBe(regular);
    await page.click('#master-light');
    expect(Number(await field('weight.stem').inputValue())).toBeLessThan(60);
    await page.click('#master-regular');
    expect(await editorImage()).toBe(regular);
  });

  it('stores an edit in the Bold as the Bold\'s own, leaves the Regular alone, and undoes it', async () => {
    await page.click('#master-bold');
    await field('traits.aperture').fill('0.55');
    await field('traits.aperture').press('Escape');
    const p = await app((a) => a.state.project);
    expect(p.masters.bold.own.traits.aperture).toBe(0.55);
    expect(p.traits.aperture).toBeUndefined();
    // Marked as the Bold's own, with what the rules give in grey.
    expect(await page.locator('.row[data-id="traits.aperture"]').getAttribute('class')).toContain('changed');
    await page.click('#master-regular');
    expect(await field('traits.aperture').inputValue()).toBe('0.40');
    await page.keyboard.press('ControlOrMeta+z');
    expect((await app((a) => a.state.project.masters)) ?? null).toBeNull();
  });

  it('switches a trait\'s weight rule, and the Bold shows the difference', async () => {
    // A closed aperture in the Regular, so there is something for the rule to exaggerate.
    await page.click('[data-letter="c"]');
    await field('traits.aperture').fill('0.25');
    await field('traits.aperture').press('Escape');
    await page.click('#master-bold');
    const before = await editorImage();
    // The rules show while a Light or Bold master is shown.
    const rule = page.locator('[id="rule-traits.aperture"]');
    expect(await rule.textContent()).toBe('consistent');
    await rule.click();
    expect(await rule.textContent()).toBe('exaggerated');
    expect(await app((a) => a.state.project.traitRules)).toEqual({ 'traits.aperture': 'exaggerated' });
    expect(await editorImage()).not.toBe(before);
    await rule.click();
    expect(await editorImage()).toBe(before);
    expect(await app((a) => a.state.project.traitRules ?? null)).toBeNull();
    await page.click('#master-regular');
    await page.keyboard.press('ControlOrMeta+z'); // the rule back
    await page.keyboard.press('ControlOrMeta+z'); // the rule
    await page.keyboard.press('ControlOrMeta+z'); // the aperture
    expect(await field('traits.aperture').inputValue()).toBe('0.40');
  });

  it('sets the optical size, which moves x-height, widths and spacing together', async () => {
    const x = Number(await field('metrics.xHeight').inputValue());
    await page.fill('#optical-size', '8');
    await page.locator('#optical-size').press('Enter');
    expect(await app((a) => a.state.project.opticalSize)).toBe(8);
    expect(Number(await field('metrics.xHeight').inputValue())).toBeGreaterThan(x);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    expect(Number(await field('metrics.xHeight').inputValue())).toBe(x);
  });

  it('previews any weight in the proof, between the masters', async () => {
    await proofReady();
    const regular = await proofWidth('nnoonoon');
    await page.locator('#proof-weight').fill('700');
    await page.locator('#proof-weight').dispatchEvent('input');
    await page.waitForFunction(() => (window as any).sansBuilder.proof.weight === 700, null, { timeout: 15_000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
    const bold = await proofWidth('nnoonoon');
    await page.locator('#proof-weight').fill('550');
    await page.locator('#proof-weight').dispatchEvent('input');
    await page.waitForFunction(() => (window as any).sansBuilder.proof.weight === 550, null, { timeout: 15_000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
    const between = await proofWidth('nnoonoon');
    expect(bold).toBeGreaterThan(regular);
    expect(between).toBeGreaterThan(regular);
    expect(between).toBeLessThan(bold);
    expect(await page.textContent('#proof-weight-label')).toContain('550');
  });

  it('builds the variable font', async () => {
    const fm = await findFontmake(repoRoot);
    if (!fm.available) return;
    await page.click('#build-variable');
    await page.waitForFunction(() => /variable/i.test(document.getElementById('status-right')!.textContent ?? '') && !/building/i.test(document.getElementById('status-right')!.textContent ?? ''), null, { timeout: 120_000 });
    expect(await page.textContent('#status-right')).toMatch(/variable font built/i);
    expect(existsSync(join(projectDir, 'exports', 'release', 'Untitled-VF.ttf'))).toBe(true);
  }, 150_000);

  it('raised no errors', () => {
    expect(errors).toEqual([]);
  });
});
