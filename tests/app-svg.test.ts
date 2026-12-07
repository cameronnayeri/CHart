// SVG export on screen: the menu above the word strip writes the letter in the editor, the word
// strip's text, or every glyph to exports/svg/ in the project folder, in a folder named
// for the font and the master on screen. Runs only where Playwright is installed.
// The SVG itself is checked in tests/svg.test.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { GLYPHS } from '../src/core/assemble.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'chart-svg-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];
const said = (text: string) => page.waitForFunction((t: string) => document.getElementById('status-right')!.textContent!.includes(t), text, { timeout: 30_000 });
const folder = (style = 'Regular') => join(projectDir, 'exports/svg', `Untitled-${style}`);

describe.skipIf(!pw)('SVG export in a browser', () => {
  beforeAll(async () => {
    writeFileSync(join(projectDir, 'project.json'), serializeProject(defaultProject()));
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
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded); // eslint-disable-line @typescript-eslint/no-explicit-any
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('writes the letter in the editor', async () => {
    await page.click('[data-letter="a"]');
    await page.selectOption('#export-svg', 'letter');
    await said('a.svg');
    const svg = readFileSync(join(folder(), 'a.svg'), 'utf8');
    expect(svg).toContain('<title>a</title>');
    expect(svg.match(/<path /g)).toHaveLength(1);
    const advance = await page.evaluate(() => (window as any).sansBuilder.state.model.byName.a.advance); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(svg).toContain(`width="${advance}"`);
    // The menu goes back to its label, ready for the next export.
    expect(await page.inputValue('#export-svg')).toBe('');
    // A capital's file is named so it cannot land on the lowercase letter's.
    await page.click('[data-letter="A"]');
    await page.selectOption('#export-svg', 'letter');
    await said('A_.svg');
    expect(readdirSync(folder()).sort()).toEqual(['A_.svg', 'a.svg']);
  });

  it('writes the word strip\'s text as outlines, one path per letter', async () => {
    await page.fill('#strip-text', 'Hand on');
    await page.selectOption('#export-svg', 'text');
    await said('text-Hand-on.svg');
    const svg = readFileSync(join(folder(), 'text-Hand-on.svg'), 'utf8');
    expect(svg).toContain('<title>Hand on</title>');
    expect(svg.match(/<path /g)).toHaveLength(6);
  });

  it('writes every glyph, and the master on screen goes to a folder of its own', async () => {
    await page.selectOption('#export-svg', 'all');
    await said(`${GLYPHS.length} SVG files`);
    const files = readdirSync(folder()).filter((f) => !f.startsWith('text-'));
    expect(files).toHaveLength(GLYPHS.length);
    for (const f of ['n.svg', 'N_.svg', 'eacute.svg', 'period.svg', 'zero.svg']) expect(files, f).toContain(f);
    await page.click('#master-bold');
    await page.click('[data-letter="n"]');
    await page.selectOption('#export-svg', 'letter');
    await said('n.svg');
    expect(existsSync(join(folder('Bold'), 'n.svg'))).toBe(true);
    expect(readFileSync(join(folder('Bold'), 'n.svg'), 'utf8')).not.toBe(readFileSync(join(folder(), 'n.svg'), 'utf8'));
    expect(errors).toEqual([]);
  });
});
