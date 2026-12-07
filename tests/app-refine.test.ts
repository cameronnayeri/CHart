// Phase 4 on screen: dragging nodes and handles, in the shared part or in one letter, undo and redo
// (Done when: undoing 200 steps returns a byte-identical project), snapshots with the
// A/B flip, the mirror view and the status-line measurements. Runs only where
// Playwright is installed (see tests/helpers.ts).
//
// Phase 10 changed how the scope of a drag is chosen, at the owner's request: a drag
// edits this letter only unless the editor's switch is set to Shared, and Alt no longer
// chooses the scope (it now frees a handle from its partner). The checks below are the
// phase 4 checks; what changed is that each sets the switch before it drags.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'stb-refine-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any, x: any) => unknown, arg?: unknown) => page.evaluate(([f, x]: [string, unknown]) => new Function('a', 'x', `return (${f})(a, x)`)((window as any).sansBuilder, x), [fn.toString(), arg]);
const canvas = (id: string) => page.evaluate((c: string) => (document.getElementById(c) as HTMLCanvasElement).toDataURL(), id);
const cells = (): Promise<Record<string, string>> => page.evaluate(() => {
  const out: Record<string, string> = {};
  for (const b of document.querySelectorAll<HTMLElement>('.cell')) out[b.dataset.letter!] = b.querySelector('canvas')!.toDataURL();
  return out;
});
const projectFile = () => readFileSync(join(projectDir, 'project.json'), 'utf8');
const saved = () => page.waitForFunction(() => (window as any).sansBuilder.savedAll(), null, { timeout: 5000 }); // eslint-disable-line @typescript-eslint/no-explicit-any

/** Screen position of a node (or `node.in` / `node.out` handle) of a part of the selected letter. */
async function point(key: string, name: string) {
  const p = (await app((a, x) => a.editorPoint(x[0], x[1]), [key, name])) as { x: number; y: number };
  const box = await page.locator('#editor').boundingBox();
  return { x: box.x + p.x, y: box.y + p.y };
}

async function drag(from: { x: number; y: number }, dx: number, dy: number, alt = false) {
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
}

describe.skipIf(!pw)('hand refinement in a browser', () => {
  beforeAll(async () => {
    // Start from a saved project that is not the default, so "byte-identical" means something.
    writeFileSync(join(projectDir, 'project.json'), serializeProject(setValue(defaultProject(), 'traits.tension', 0.2)));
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
    await page.waitForFunction(() => (document.querySelector('[id="p-traits.tension"]') as HTMLInputElement)?.value === '0.20');
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(projectDir, { recursive: true, force: true });
  });

  it('drags a node of the n arch, and h, m, r and u follow in the same frame', async () => {
    const before = await cells();
    await page.click('#scope-part'); // phase 10: the shared part is no longer the default
    const p = await point('arch', 'outer.apex');
    await drag(p, 30, -10);
    const after = await cells();
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(after[l], l).not.toBe(before[l]);
    for (const l of ['o', 'e', 'c']) expect(after[l], l).toBe(before[l]);
    const d = (await app((a) => a.state.project.parts.arch.nodes['outer.apex'])) as { dx: number; dy: number };
    expect(d.dx).toBeGreaterThan(0);
    expect(d.dy).toBeGreaterThan(0);
    expect(await page.textContent('#status-left')).toContain('arch.outer.apex');
  });

  it('keeps the edit when the stem weight changes afterwards', async () => {
    const delta = await app((a) => a.state.project.parts.arch.nodes['outer.apex']);
    await page.fill('[id="p-weight.stem"]', '120');
    expect(await app((a) => a.state.project.parts.arch.nodes['outer.apex'])).toEqual(delta);
    expect(await app((a) => a.state.model.byName.n.parts[1].edited['outer.apex'])).toBe('part');
    await page.click('.row[data-id="weight.stem"] .reset');
  });

  it('drags a handle on its own', async () => {
    const node = await app((a) => a.state.model.byName.n.parts[1].shape.edges[0].nodes.find((n: { name: string }) => n.name === 'outer.apex').at);
    const p = await point('arch', 'outer.apex.out');
    await drag(p, -15, 0);
    expect(await app((a) => a.state.project.parts.arch.nodes['outer.apex.out'])).toBeTruthy();
    expect(await app((a) => a.state.model.byName.n.parts[1].shape.edges[0].nodes.find((n: { name: string }) => n.name === 'outer.apex').at)).toEqual(node);
  });

  it('changes only the m with Alt-drag', async () => {
    await page.click('[data-letter="m"]');
    await page.click('#scope-letter'); // phase 10: the switch chooses the scope; Alt is held as before and no longer matters
    const before = await cells();
    const p = await point('arch2', 'inner.apex');
    await drag(p, 0, 12, true);
    const after = await cells();
    expect(after.m).not.toBe(before.m);
    for (const l of ['n', 'o', 'e', 'h', 'r', 'u', 'c']) expect(after[l], l).toBe(before[l]);
    expect(Object.keys((await app((a) => a.state.project.letters.m.nodes)) as object)).toEqual(['arch2.inner.apex']);
    expect(await page.locator('.cell.offsets').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.letter))).toEqual(['m']);
  });

  it('resets a node with a double-click, in the scope it was made in', async () => {
    const p = await point('arch2', 'inner.apex');
    await page.keyboard.down('Alt');
    await page.mouse.dblclick(p.x, p.y);
    await page.keyboard.up('Alt');
    expect(await app((a) => a.state.project.letters.m)).toBeUndefined();
    await page.click('[data-letter="n"]');
  });

  it('undoes and redoes with the keyboard and the buttons; a drag is one step', async () => {
    const withEdits = await app((a) => JSON.stringify(a.state.project));
    await page.locator('#editor').hover();
    await page.keyboard.press(`${MOD}+z`); // the Alt double-click reset
    expect(await app((a) => Object.keys(a.state.project.letters.m?.nodes ?? {}))).toEqual(['arch2.inner.apex']);
    await page.click('#undo'); // the Alt-drag on m, in one step
    expect(await app((a) => a.state.project.letters.m)).toBeUndefined();
    await page.click('#redo');
    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await app((a) => JSON.stringify(a.state.project))).toBe(withEdits);
  });

  it('undoes 200 steps back to a byte-identical project.json', async () => {
    // Back to the file as it was opened.
    while (await app((a) => a.canUndo())) await page.keyboard.press(`${MOD}+z`);
    await saved();
    const original = projectFile();
    expect(original).toBe(serializeProject(setValue(defaultProject(), 'traits.tension', 0.2)));
    // 200 separate edits of different kinds, as a user makes them.
    await app((a) => {
      const ids = ['weight.stem', 'traits.tension', 'arch.width', 'round.width', 'traits.aperture', 'spacing.spaceRatio'];
      for (let i = 0; i < 200; i++) {
        const id = ids[i % ids.length];
        const v = a.resolve(id) * (1 + 0.01 * ((i % 7) + 1) * (i % 2 ? 1 : -1));
        a.commit(a.setValue(a.state.project, id, v));
      }
    });
    await saved();
    expect(projectFile()).not.toBe(original);
    for (let i = 0; i < 200; i++) await page.keyboard.press(`${MOD}+z`);
    await saved();
    expect(projectFile()).toBe(original);
    // The history is saved with the project, so a reload can still redo.
    await page.reload();
    await page.waitForSelector('.row');
    await page.waitForFunction(() => (window as any).sansBuilder?.canRedo()); // eslint-disable-line @typescript-eslint/no-explicit-any
    await page.locator('#editor').hover();
    await page.keyboard.press(`${MOD}+Shift+z`);
    expect(await app((a) => a.state.project.weight.stem)).toBeDefined();
    expect(existsSync(join(projectDir, 'history.json'))).toBe(true);
  });

  it('saves a snapshot and flips to it and back with B', async () => {
    await page.click('#snapshot');
    await page.waitForFunction(() => document.getElementById('snapshot-list')!.querySelectorAll('option').length > 1);
    const files = readdirSync(join(projectDir, 'snapshots'));
    expect(files.length).toBe(1);
    const snapshotView = await canvas('editor');
    await page.fill('[id="p-weight.stem"]', '160');
    const current = await canvas('editor');
    expect(current).not.toBe(snapshotView);
    await page.keyboard.press('Escape'); // leave the field, so B is a view key and not typing
    await page.locator('#editor').hover();
    await page.keyboard.press('b');
    expect(await page.textContent('#status-right')).toContain('Snapshot');
    expect(await canvas('editor')).not.toBe(current);
    await page.keyboard.press('b');
    expect(await canvas('editor')).toBe(current);
  });

  it('mirrors the letter with M, and measures what is under the cursor', async () => {
    await page.keyboard.press('Escape');
    await page.mouse.move(5, 5);
    const plain = await canvas('editor');
    await page.locator('#editor').hover();
    await page.mouse.move(5, 5);
    await page.keyboard.press('m');
    expect(await canvas('editor')).not.toBe(plain);
    await page.keyboard.press('m');
    // Hover the middle of the n's counter: the status line gives the white's width there.
    const c = (await app((a) => a.editorPointAt(a.state.model.byName.n.lsb + a.state.model.byName.n.width / 2, 200))) as { x: number; y: number };
    const box = await page.locator('#editor').boundingBox();
    await page.mouse.move(box.x + c.x, box.y + c.y);
    expect(await page.textContent('#status-left')).toMatch(/white \d+/);
    expect(errors).toEqual([]);
  });
});
