// Phase 10 on screen: the letter editor. Layers that can be selected, locked and hidden;
// points, edges and whole shapes selected and moved, one or many; this letter only unless
// the switch says the shared part; nudging and typed positions; zoom and pan; handles that
// stay in line; snapping with guides; a sketch layer and a reference font that are no
// part of the font. Runs only where Playwright is installed (see tests/helpers.ts).
//
// The geometry behind these gestures is checked without a browser in tests/editing.test.ts.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { createApi } from '../server/api.ts';
import { buildModel, toFontSource } from '../src/core/assemble.ts';
import { buildOtf } from '../src/core/otf.ts';
import { defaultProject, serializeProject } from '../src/core/project.ts';
import { setValue } from '../src/core/resolve.ts';
import { nodeEngine, repoRoot, tryPlaywright } from './helpers.ts';

const pw = tryPlaywright();
const projectDir = mkdtempSync(join(tmpdir(), 'chart-editor-'));
const scratch = mkdtempSync(join(tmpdir(), 'chart-editor-ref-'));
let server: ViteDevServer;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
const errors: string[] = [];
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

type XY = { x: number; y: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const app = (fn: (a: any, x: any) => unknown, arg?: unknown) => page.evaluate(([f, x]: [string, unknown]) => new Function('a', 'x', `return (${f})(a, x)`)((window as any).sansBuilder, x), [fn.toString(), arg]);
const canvas = () => page.evaluate(() => (document.getElementById('editor') as HTMLCanvasElement).toDataURL());
const projectFile = () => readFileSync(join(projectDir, 'project.json'), 'utf8');
const aidsFile = () => JSON.parse(readFileSync(join(projectDir, 'editor.json'), 'utf8'));
const saved = () => page.waitForFunction(() => (window as any).sansBuilder.savedAll(), null, { timeout: 5000 }); // eslint-disable-line @typescript-eslint/no-explicit-any
const edBox = () => page.locator('#editor').boundingBox();

/** Screen position of a node (or `node.in` / `node.out` handle) of a part of the selected letter. */
async function point(key: string, name: string): Promise<XY> {
  const p = (await app((a, x) => a.editor.pointOf(x[0], x[1]), [key, name])) as XY;
  const box = await edBox();
  return { x: box.x + p.x, y: box.y + p.y };
}
/** Screen position of a point in the letter's own frame. */
async function ownPoint(x: number, y: number): Promise<XY> {
  const p = (await app((a, q) => a.editor.pointAtOwn(q[0], q[1]), [x, y])) as XY;
  const box = await edBox();
  return { x: box.x + p.x, y: box.y + p.y };
}
/** A node (or handle) of the selected letter in its own frame. */
const node = (key: string, name: string, which: 'at' | 'in' | 'out' = 'at') => app((a, x) => {
  const l = a.state.model.byName[a.state.selected];
  const n = l.parts.find((p: { key: string }) => p.key === x[0]).shape.edges.flatMap((e: { nodes: unknown[] }) => e.nodes).find((q: { name: string }) => q.name === x[1]);
  return { x: n[x[2]].x - l.shift, y: n[x[2]].y };
}, [key, name, which]) as Promise<XY>;
/** Pixels per font unit in the editor. */
const scale = async () => ((await ownPoint(100, 0)).x - (await ownPoint(0, 0)).x) / 100;
/** A letter's outline from the left edge of its black, as text: spacing does not show. */
const outline = (l: string) => app((a, x) => {
  const g = a.state.model.byName[x];
  return JSON.stringify(g.contours, (k, v) => (typeof v === 'number' ? Math.round((k === 'x' ? v - g.lsb : v) * 100) / 100 : v));
}, l) as Promise<string>;
const selection = () => app((a) => a.editor.selection()) as Promise<{ nodes: string[]; parts: string[]; handle: string | null }>;

async function drag(from: XY, dx: number, dy: number, o: { keys?: string[]; steps?: number; hold?: boolean } = {}) {
  for (const k of o.keys ?? []) await page.keyboard.down(k);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: o.steps ?? 5 });
  if (o.hold) return;
  await page.mouse.up();
  for (const k of o.keys ?? []) await page.keyboard.up(k);
}
const undo = () => page.keyboard.press(`${MOD}+z`);
const redo = () => page.keyboard.press(`${MOD}+Shift+z`);
/** Take the pointer off the letter, so nothing is lit under it. */
async function away() {
  const box = await edBox();
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
}

describe.skipIf(!pw)('the letter editor in a browser', () => {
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
    rmSync(scratch, { recursive: true, force: true });
  });

  it('edits this letter only with a drag, and the shared part when the switch says so', async () => {
    expect(await page.getAttribute('#scope-letter', 'aria-pressed')).toBe('true');
    expect(await page.textContent('#scope-letter')).toBe('n only');
    const before: Record<string, string> = {};
    for (const l of ['n', 'h', 'm', 'r', 'u', 'o']) before[l] = await outline(l);
    await drag(await point('arch', 'outer.apex'), 30, -10);
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object)).toEqual(['arch.outer.apex']);
    expect(await app((a) => a.state.project.parts)).toEqual({});
    expect(await outline('n')).not.toBe(before.n);
    for (const l of ['h', 'm', 'r', 'u', 'o']) expect(await outline(l), l).toBe(before[l]);
    expect(await page.textContent('#status-left')).toContain('arch.outer.apex');
    await undo();
    expect(await app((a) => a.state.project.letters)).toEqual({});

    await page.click('#scope-part');
    await drag(await point('arch', 'outer.apex'), 30, -10);
    expect(Object.keys((await app((a) => a.state.project.parts.arch.nodes)) as object)).toEqual(['outer.apex']);
    expect(await app((a) => a.state.project.letters)).toEqual({});
    for (const l of ['n', 'h', 'm', 'r', 'u']) expect(await outline(l), l).not.toBe(before[l]);
    expect(await outline('o')).toBe(before.o);
    await undo();
    // S switches back.
    await away();
    await page.keyboard.press('s');
    expect(await page.getAttribute('#scope-letter', 'aria-pressed')).toBe('true');
    expect(await page.getAttribute('#scope-part', 'aria-pressed')).toBe('false');
  });

  it('lists the parts as layers, locks one so it cannot be changed, and hides one without touching the font', async () => {
    const rows = () => page.locator('.layer.part').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.layer));
    expect(await rows()).toEqual(['arch', 'stem']); // the part on top is listed first
    await page.click('[data-letter="m"]');
    expect(await rows()).toEqual(['arch2', 'arch', 'stem']);
    await page.click('[data-letter="n"]');

    // Locked: the pointer passes through it.
    await page.click('.layer[data-layer="stem"] [data-act="lock"]');
    expect(await page.getAttribute('.layer[data-layer="stem"] [data-act="lock"]', 'aria-pressed')).toBe('true');
    await drag(await point('stem', 'outer.topLeft'), -12, 0);
    await page.mouse.click((await ownPoint(42, 150)).x, (await ownPoint(42, 150)).y);
    expect(await app((a) => a.state.project.letters)).toEqual({});
    expect(await selection()).toEqual({ nodes: [], parts: [], handle: null });
    await saved();
    expect(aidsFile().letters.n.locked).toEqual(['stem']);
    await page.click('.layer[data-layer="stem"] [data-act="lock"]');
    await drag(await point('stem', 'outer.topLeft'), -12, 0);
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object)).toEqual(['stem.outer.topLeft']);
    await undo();

    // Hidden: gone from the editor, still in the letter, the project and the file.
    await saved();
    const file = projectFile(), shape = await outline('n');
    await away();
    await page.keyboard.press('Escape'); // nothing selected
    const shown = await canvas();
    await page.click('.layer[data-layer="arch"] [data-act="hide"]');
    await away();
    expect(await canvas()).not.toBe(shown);
    expect(await outline('n')).toBe(shape);
    await saved();
    expect(projectFile()).toBe(file);
    expect(aidsFile().letters.n).toEqual({ hidden: ['arch'] });
    // A hidden part is not there to be clicked.
    const apex = await point('arch', 'outer.apex');
    await page.mouse.click(apex.x, apex.y);
    expect((await selection()).nodes).toEqual([]);
    await page.click('.layer[data-layer="arch"] [data-act="hide"]');
    await away();
    expect(await canvas()).toBe(shown);
  });

  it('selects a whole shape, from the letter or the list, and moves it in this letter only', async () => {
    const stem = await ownPoint(42, 150);
    await page.mouse.click(stem.x, stem.y);
    expect(await selection()).toEqual({ nodes: [], parts: ['stem'], handle: null });
    expect(await page.locator('.layer.selected').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.layer))).toEqual(['stem']);
    await page.click('.layer[data-layer="arch"] .layer-name');
    expect((await selection()).parts).toEqual(['arch']);
    await page.click('.layer[data-layer="stem"] .layer-name', { modifiers: ['Shift'] });
    expect((await selection()).parts).toEqual(['arch', 'stem']);
    await page.click('.layer[data-layer="arch"] .layer-name', { modifiers: ['Shift'] });
    expect((await selection()).parts).toEqual(['stem']);

    const others: Record<string, string> = {};
    for (const l of ['h', 'm', 'i', 'l']) others[l] = await outline(l);
    const archBefore = await node('arch', 'outer.apex');
    const k = await scale();
    await page.keyboard.press('n'); // snapping off: the distance is the drag's
    await drag(stem, -24, 0);
    await page.keyboard.press('n');
    const move = (await app((a) => a.state.project.letters.n.moves.stem)) as { dx: number; dy: number };
    expect(move.dx).toBeCloseTo(-24 / k, 0);
    expect(move.dy).toBe(0);
    expect(await app((a) => a.state.project.letters.n.nodes)).toBeUndefined();
    // Nothing built from the stem follows it, and no other letter's stem moves.
    expect(await node('arch', 'outer.apex')).toEqual(archBefore);
    for (const l of ['h', 'm', 'i', 'l']) expect(await outline(l), l).toBe(others[l]);
    expect(await page.textContent('.layer[data-layer="stem"] .layer-note')).toContain('moved');
    // One step of undo; a double-click on the shape puts it back too.
    await undo();
    expect(await app((a) => a.state.project.letters)).toEqual({});
    await redo();
    const moved = await ownPoint(42 + move.dx, 150);
    await page.mouse.dblclick(moved.x, moved.y);
    expect(await app((a) => a.state.project.letters)).toEqual({});
  });

  it('takes an edge, adds with Shift, gathers with a marquee, and moves everything as one step', async () => {
    const edge = await ownPoint(0, 250); // the stem's left side
    await page.mouse.click(edge.x, edge.y);
    expect((await selection()).nodes).toEqual(['stem|outer.bottomLeft', 'stem|outer.topLeft']);
    const apex = await point('arch', 'outer.apex');
    await page.keyboard.down('Shift');
    await page.mouse.click(apex.x, apex.y);
    await page.keyboard.up('Shift');
    expect((await selection()).nodes).toEqual(['arch|outer.apex', 'stem|outer.bottomLeft', 'stem|outer.topLeft']);
    // Shift-click on one that is selected takes it off again.
    await page.keyboard.down('Shift');
    await page.mouse.click(apex.x, apex.y);
    await page.mouse.click(apex.x, apex.y);
    await page.keyboard.up('Shift');
    expect((await selection()).nodes).toHaveLength(3);

    const before = { a: await node('arch', 'outer.apex'), b: await node('stem', 'outer.topLeft'), c: await node('stem', 'outer.bottomLeft') };
    const k = await scale();
    await page.keyboard.press('n');
    await drag(apex, 16, 8);
    await page.keyboard.press('n');
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object).sort()).toEqual(['arch.outer.apex', 'stem.outer.bottomLeft', 'stem.outer.topLeft']);
    for (const [key, name, was] of [['arch', 'outer.apex', before.a], ['stem', 'outer.topLeft', before.b], ['stem', 'outer.bottomLeft', before.c]] as const) {
      const now = await node(key, name);
      expect(now.x - was.x, name).toBeCloseTo(16 / k, 0);
      expect(now.y - was.y, name).toBeCloseTo(-8 / k, 0);
    }
    await undo();
    expect(await app((a) => a.state.project.letters)).toEqual({});

    // Escape lets go of the selection; a marquee over the top of the stem takes its two top nodes.
    await away();
    await page.keyboard.press('Escape');
    expect((await selection()).nodes).toEqual([]);
    const from = await ownPoint(-30, 540), to = await ownPoint(100, 470);
    await drag(from, to.x - from.x, to.y - from.y);
    expect((await selection()).nodes).toEqual(['stem|outer.topLeft', 'stem|outer.topRight']);
    // Cmd or Ctrl+A takes every point that can be dragged.
    await page.keyboard.press(`${MOD}+a`);
    expect((await selection()).nodes).toHaveLength(12);
    await page.keyboard.press('Escape');
  });

  it('nudges with the arrow keys, by 1 and by 10, and places a selection by typed x and y', async () => {
    const apex = await point('arch', 'outer.apex');
    await page.mouse.click(apex.x, apex.y);
    await away();
    const was = await node('arch', 'outer.apex');
    const shown = (v: number) => String(Math.round(v * 10) / 10);
    expect(await page.inputValue('#sel-x')).toBe(shown(was.x));
    expect(await page.inputValue('#sel-y')).toBe(shown(was.y));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowUp');
    const now = await node('arch', 'outer.apex');
    expect(now.x - was.x).toBeCloseTo(1, 2);
    expect(now.y - was.y).toBeCloseTo(10, 2);
    expect(await page.inputValue('#sel-x')).toBe(shown(now.x));
    // Each press is a step of undo.
    await undo();
    expect((await node('arch', 'outer.apex')).y - was.y).toBeCloseTo(0, 2);
    await undo();

    await page.fill('#sel-x', '300');
    await page.press('#sel-x', 'Enter');
    await page.fill('#sel-y', '480.5');
    await page.press('#sel-y', 'Enter');
    const placed = await node('arch', 'outer.apex');
    expect(placed.x).toBeCloseTo(300, 2);
    expect(placed.y).toBeCloseTo(480.5, 2);
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object)).toEqual(['arch.outer.apex']);
    // A whole shape is placed by the corner of its box.
    await page.click('.layer[data-layer="stem"] .layer-name');
    expect(await page.textContent('#sel-size')).toBe('W 84  H 500');
    await page.fill('#sel-x', '-20');
    await page.press('#sel-x', 'Enter');
    expect(await app((a) => a.state.project.letters.n.moves)).toEqual({ stem: { dx: -20, dy: 0 } });
    await page.keyboard.press('Escape'); // leave the field
    await away();
    // Backspace takes the edits of what is selected away again.
    await page.keyboard.press('Backspace');
    expect(await app((a) => a.state.project.letters.n.moves)).toBeUndefined();
    await page.mouse.click((await point('arch', 'outer.apex')).x, (await point('arch', 'outer.apex')).y);
    await away();
    await page.keyboard.press('Backspace');
    expect(await app((a) => a.state.project.letters)).toEqual({});
    await page.keyboard.press('Escape');
  });

  it('zooms at the pointer, pans, and fits again; a tap of Space still shows the filled letter', async () => {
    // Fit: the letter between its metric lines, as the editor opens. (While the editor's own
    // edits are made the fitted view stays put, so it is asked for here.)
    await page.click('#zoom-fit');
    expect(await app((a) => a.editor.zoom())).toBe(1);
    expect(await app((a) => a.editor.fitted())).toBe(true);
    const fitted = await ownPoint(258, 510);
    // Zoom with the pointer on a whole pixel near the top of the arch.
    const box = await edBox();
    const at = { x: Math.round(fitted.x), y: Math.round(fitted.y) };
    const under = (await app((a, q) => a.editor.ownAt(q[0], q[1]), [at.x - box.x, at.y - box.y])) as XY;
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    expect(await app((a) => a.editor.zoom())).toBeCloseTo(Math.E, 3);
    expect(await page.textContent('#zoom-label')).toBe('272%');
    // The point under the pointer stayed under it.
    const still = await ownPoint(under.x, under.y);
    expect(still.x).toBeCloseTo(at.x, 3);
    expect(still.y).toBeCloseTo(at.y, 3);
    const zoomed = await ownPoint(258, 510);
    // Scrolling pans.
    await page.mouse.wheel(30, 50);
    const scrolled = await ownPoint(258, 510);
    expect([scrolled.x - zoomed.x, scrolled.y - zoomed.y].map((v) => Math.round(v))).toEqual([-30, -50]);
    // Space held with a drag pans, and is not the filled view.
    await page.keyboard.down('Space');
    await drag({ x: scrolled.x + 20, y: scrolled.y + 20 }, 44, -18);
    await page.keyboard.up('Space');
    const panned = await ownPoint(258, 510);
    expect([panned.x - scrolled.x, panned.y - scrolled.y].map((v) => Math.round(v))).toEqual([44, -18]);
    expect(await app((a) => a.state.view.filled)).toBe(false);
    expect(await app((a) => a.state.project.letters)).toEqual({});
    // A drag still lands where the pointer is when zoomed.
    const apex = await point('arch', 'outer.apex');
    const before = await node('arch', 'outer.apex');
    const k = await scale();
    await page.keyboard.press('n');
    await drag(apex, 30, 0);
    await page.keyboard.press('n');
    expect((await node('arch', 'outer.apex')).x - before.x).toBeCloseTo(30 / k, 0);
    await undo();
    // Fit, by the button and by Shift+1; + and - zoom about the middle.
    await page.click('#zoom-fit');
    expect(await app((a) => a.editor.zoom())).toBe(1);
    expect((await ownPoint(258, 510)).x).toBeCloseTo(fitted.x, 3);
    await away();
    await page.keyboard.press('+');
    expect(await app((a) => a.editor.zoom())).toBeCloseTo(1.25, 6);
    await page.click('#zoom-out');
    expect(await app((a) => a.editor.zoom())).toBeCloseTo(1, 6);
    await page.keyboard.press('Shift+Digit1');
    expect(await app((a) => a.editor.fitted())).toBe(true);
    await away();
    // Tapped, Space is the filled view, as before.
    const plain = await canvas();
    await page.keyboard.press('Space');
    expect(await app((a) => a.state.view.filled)).toBe(true);
    expect(await canvas()).not.toBe(plain);
    await page.keyboard.press('Space');
    expect(await canvas()).toBe(plain);
  });

  it('keeps the two handles of a smooth node in line; Alt frees one; Shift holds it to 45 degrees', async () => {
    const lineUp = async () => {
      const at = await node('arch', 'outer.apex'), i = await node('arch', 'outer.apex', 'in'), o = await node('arch', 'outer.apex', 'out');
      const cross = (at.x - i.x) * (o.y - at.y) - (at.y - i.y) * (o.x - at.x);
      return { at, i, o, sine: cross / (Math.hypot(at.x - i.x, at.y - i.y) * Math.hypot(o.x - at.x, o.y - at.y)), inLength: Math.hypot(at.x - i.x, at.y - i.y) };
    };
    const start = await lineUp();
    expect(Math.abs(start.sine)).toBeLessThan(1e-6);
    await page.keyboard.press('n'); // snapping off
    await drag(await point('arch', 'outer.apex.out'), 4, 14);
    const turned = await lineUp();
    expect(turned.o.y).toBeLessThan(start.o.y - 10); // the handle went where it was dragged
    expect(Math.abs(turned.sine)).toBeLessThan(1e-3); // and the other turned to stay opposite
    expect(turned.i.y).toBeGreaterThan(start.i.y + 1);
    expect(turned.inLength).toBeCloseTo(start.inLength, 1); // at the length it had
    expect(turned.at).toEqual(start.at);
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object).sort()).toEqual(['arch.outer.apex.in', 'arch.outer.apex.out']);
    expect((await selection()).handle).toBe('arch|outer.apex.out');
    await undo(); // one step for both handles
    expect(await app((a) => a.state.project.letters)).toEqual({});

    // Alt: this handle only.
    await drag(await point('arch', 'outer.apex.out'), 4, 14, { keys: ['Alt'] });
    const broken = await lineUp();
    expect(broken.i).toEqual(start.i);
    expect(broken.o.y).toBeLessThan(start.o.y - 10);
    expect(Object.keys((await app((a) => a.state.project.letters.n.nodes)) as object)).toEqual(['arch.outer.apex.out']);
    await undo();

    // Shift: a drag a little off level is held level, so the node stays an extreme.
    await drag(await point('arch', 'outer.apex.out'), -20, 5, { keys: ['Shift'] });
    const level = await lineUp();
    expect(level.o.y).toBeCloseTo(start.at.y, 2);
    expect(level.o.x).not.toBeCloseTo(start.o.x, 0);
    await undo();
    await page.keyboard.press('n');
    expect(await page.textContent('#snap')).toBe('Snap: on');
  });

  it('snaps a dragged point onto a metric line and onto another point\'s x, with guides; Ctrl leaves it off', async () => {
    const k = await scale();
    const xHeight = (await app((a) => a.state.model.metrics.xHeight)) as number;
    // The inside of the arch, dragged up to within 3 px of the x-height.
    const inner = await node('arch', 'inner.apex');
    const up = -((xHeight - inner.y) * k - 3);
    await drag(await point('arch', 'inner.apex'), 0, up, { hold: true });
    const guides = (await app((a) => a.editor.guides())) as { axis: string; label: string; value: number }[];
    expect(guides.find((g) => g.axis === 'y')).toMatchObject({ label: 'x-height', value: xHeight });
    expect(await page.textContent('#status-left')).toContain('snapped to');
    await page.mouse.up();
    expect((await node('arch', 'inner.apex')).y).toBeCloseTo(xHeight, 2);
    expect(await app((a) => a.editor.guides())).toEqual([]);
    await undo();

    // The same drag with Ctrl held lands where the pointer is, 3 px short.
    await drag(await point('arch', 'inner.apex'), 0, up, { keys: ['Control'] });
    expect(xHeight - (await node('arch', 'inner.apex')).y).toBeCloseTo(3 / k, 0);
    await undo();
    // And with snapping switched off.
    await page.click('#snap');
    await drag(await point('arch', 'inner.apex'), 0, up);
    expect(xHeight - (await node('arch', 'inner.apex')).y).toBeCloseTo(3 / k, 0);
    await undo();
    await page.click('#snap');

    // The top of the arch, dragged sideways to within 4 px of the x of its inner shoulder.
    const apex = await node('arch', 'outer.apex'), shoulder = await node('arch', 'inner.shoulder');
    await drag(await point('arch', 'outer.apex'), (shoulder.x - apex.x) * k - 4, 0, { hold: true });
    const sideways = (await app((a) => a.editor.guides())) as { axis: string; label: string; value: number; from: number; to: number }[];
    const gx = sideways.find((g) => g.axis === 'x')!;
    expect(gx.value).toBeCloseTo(shoulder.x, 6);
    expect(gx.label).toMatch(/^arch\.inner\.(shoulder|foot)$/);
    // The guide reaches from the points on that line up to the point that met it.
    expect(gx.from).toBeLessThanOrEqual(0);
    expect(gx.to).toBeCloseTo(apex.y, 2);
    await page.mouse.up();
    expect((await node('arch', 'outer.apex')).x).toBeCloseTo(shoulder.x, 2);
    await undo();
    expect(await app((a) => a.state.project.letters)).toEqual({});
  });

  it('draws on a sketch layer that is no part of the font, rubs it out, and undoes it in the order things were done', async () => {
    await saved();
    const file = projectFile();
    const shapes: Record<string, string> = {};
    for (const l of ['n', 'h', 'o']) shapes[l] = await outline(l);
    const advance = await app((a) => a.state.model.byName.n.advance);
    const strokes = () => app((a) => (a.aids().letters.n?.sketch ?? []).length) as Promise<number>;

    await page.click('#tool-pencil');
    expect(await page.isVisible('#sketch-size')).toBe(true);
    const a = await ownPoint(-60, 300), b = await ownPoint(420, 320);
    await drag(a, b.x - a.x, b.y - a.y, { steps: 20 });
    expect(await strokes()).toBe(1);
    // A drawn line through the letter's nodes is not a drag of them.
    expect(await app((x) => x.state.project.letters)).toEqual({});
    for (const l of ['n', 'h', 'o']) expect(await outline(l), l).toBe(shapes[l]);
    expect(await app((x) => x.state.model.byName.n.advance)).toBe(advance);
    await saved();
    expect(projectFile()).toBe(file);
    const stored = aidsFile().letters.n.sketch[0];
    expect(stored.size).toBe(6);
    // A straight drag is kept as a few points, in the letter's own frame.
    expect(stored.pts.length).toBeLessThanOrEqual(8);
    expect(stored.pts[0]).toBeCloseTo(-60, 0);
    expect(stored.pts[stored.pts.length - 2]).toBeCloseTo(420, 0);

    // A font edit, then a second stroke: undo takes them back last first.
    await page.keyboard.press('v');
    await page.mouse.click((await point('arch', 'outer.apex')).x, (await point('arch', 'outer.apex')).y);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    await page.keyboard.press('p');
    const c = await ownPoint(-60, 120);
    await drag(c, b.x - a.x, 0, { steps: 10 });
    expect(await strokes()).toBe(2);
    await undo();
    expect(await strokes()).toBe(1);
    expect(await app((x) => Object.keys(x.state.project.letters.n.nodes))).toEqual(['arch.outer.apex']);
    await undo();
    expect(await strokes()).toBe(1);
    expect(await app((x) => x.state.project.letters)).toEqual({});
    await undo();
    expect(await strokes()).toBe(0);
    expect(await app((x) => x.state.project.letters)).toEqual({});
    await redo();
    expect(await strokes()).toBe(1);
    await redo();
    await redo();
    expect(await strokes()).toBe(2);
    expect(await app((x) => Object.keys(x.state.project.letters.n.nodes))).toEqual(['arch.outer.apex']);
    await undo();
    await undo();
    expect(await strokes()).toBe(1);

    // The eraser cuts a stroke where it passes: one stroke becomes two.
    await page.keyboard.press('e');
    const mid = await ownPoint(180, 420);
    await drag(mid, 0, 200, { steps: 12 });
    expect(await strokes()).toBe(2);
    await undo(); // one step for the whole rub
    expect(await strokes()).toBe(1);
    await redo();

    // Hidden, the sketch is off the canvas and still in the file; other letters have none.
    await page.keyboard.press('v');
    await away();
    const drawn = await canvas();
    await page.click('.layer[data-layer="sketch"] [data-act="hide"]');
    await away();
    expect(await canvas()).not.toBe(drawn);
    expect(await strokes()).toBe(2);
    await page.click('.layer[data-layer="sketch"] [data-act="hide"]');
    await page.click('[data-letter="o"]');
    expect(await page.textContent('.layer[data-layer="sketch"] .layer-note')).toBe('empty');
    await page.click('[data-letter="n"]');
    expect(await page.textContent('.layer[data-layer="sketch"] .layer-note')).toBe('2 strokes');
    await saved();
    expect(projectFile()).toBe(file);
    expect(existsSync(join(projectDir, 'editor.json'))).toBe(true);
  });

  it('shows a reference font behind the letter, and keeps it and the sketch when the project is opened again', async () => {
    // Any font file: here a heavy version of the default font, made by the app's own exporter.
    const heavy = buildModel(setValue(defaultProject(), 'weight.stem', 170));
    const fontFile = join(scratch, 'Heavy Reference.otf');
    writeFileSync(fontFile, Buffer.from(buildOtf(toFontSource(heavy, { familyName: 'Heavy', styleName: 'Reference' }), await nodeEngine())));
    await saved();
    const file = projectFile();
    await away();
    const without = await canvas();
    await page.setInputFiles('#reference-file', fontFile);
    await page.waitForFunction(() => (window as any).sansBuilder.referenceName() !== null); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(await app((a) => a.referenceName())).toBe('Heavy Reference');
    await away();
    const withRef = await canvas();
    expect(withRef).not.toBe(without);
    expect(await app((a) => a.aids().reference)).toEqual({ file: 'reference/Heavy Reference.otf', name: 'Heavy Reference', show: true, fit: 'x' });
    await saved();
    expect(readFileSync(join(projectDir, 'reference/Heavy Reference.otf')).equals(readFileSync(fontFile))).toBe(true);
    expect(projectFile()).toBe(file);

    // Hidden and shown; fitted by x-height, cap height or the em.
    await page.click('.layer[data-layer="reference"] [data-act="hide"]');
    await away();
    expect(await canvas()).toBe(without);
    await page.click('.layer[data-layer="reference"] [data-act="hide"]');
    expect(await page.textContent('.layer[data-layer="reference"] [data-act="fit"]')).toBe('x-height');
    await page.click('.layer[data-layer="reference"] [data-act="fit"]');
    expect(await app((a) => a.aids().reference.fit)).toBe('cap');
    await page.click('.layer[data-layer="reference"] [data-act="fit"]');
    await page.click('.layer[data-layer="reference"] [data-act="fit"]');
    expect(await app((a) => a.aids().reference.fit)).toBe('x');
    await away();
    expect(await canvas()).toBe(withRef);

    // A file that is not a font is refused, and the reference stays.
    const notFont = join(scratch, 'notes.otf');
    writeFileSync(notFont, 'not a font');
    await page.setInputFiles('#reference-file', notFont);
    await page.waitForFunction(() => document.getElementById('status-right')!.textContent!.includes('not a font'));
    expect(await app((a) => a.referenceName())).toBe('Heavy Reference');

    // Opened again: the reference and the sketch come back from the project folder.
    await saved();
    await page.reload();
    await page.waitForFunction(() => (window as any).sansBuilder?.loaded && (window as any).sansBuilder.referenceName() !== null); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(await app((a) => a.aids().letters.n.sketch.length)).toBe(2);
    expect(await app((a) => a.aids().reference.name)).toBe('Heavy Reference');
    await away();
    expect(await canvas()).toBe(withRef);
    expect(await app((a) => a.state.project.letters)).toEqual({});

    await page.click('.layer[data-layer="reference"] [data-act="remove"]');
    expect(await app((a) => a.aids().reference)).toBeUndefined();
    expect(await page.textContent('.layer[data-layer="reference"] .layer-note')).toBe('no font');
    expect(errors).toEqual([]);
  });
});
