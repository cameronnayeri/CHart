// The interface: n and o drawn from parameters (phase 1), spaced by the area engine and
// proofed in the live font (phase 2).
// One state object, one update path: every change makes a new project, the model is
// rebuilt from it, and the panel, editor, word strip, rhythm strip, word line and
// letter list redraw in the same frame. The proof follows a moment later.

import wasmUrl from 'pathkit-wasm/bin/pathkit.wasm?url';
import { loadBooleanEngine, type BooleanEngine } from '../core/boolean.ts';
import { buildModel, toFontSource, type PartCache } from '../core/assemble.ts';
import { type Project, countChanges, defaultProject, sanitizeProject, serializeProject, storeLetterOffset, storeSideOffset } from '../core/project.ts';
import type { Side } from '../core/spacing.ts';
import { controlString } from '../core/words.ts';
import { resetValue, setLetterValue, setValue } from '../core/resolve.ts';
import { toSvgPath } from '../core/geometry.ts';
import type { Model } from '../core/assemble.ts';
import { postScriptName } from '../core/font.ts';
import { buildOtf, fontFileName } from '../core/otf.ts';
import { writeUfo } from '../core/ufo.ts';
import { createPanel } from './panel.ts';
import { createEditor } from './editor.ts';
import { createStrip } from './strip.ts';
import { createLetters } from './letters.ts';
import { createRhythm } from './rhythm.ts';
import { createWordLine } from './wordline.ts';
import { createProof } from './proof.ts';
import { DEFAULT_TEXT, type State } from './state.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusLeft = $('status-left');
const statusRight = $('status-right');

const cache: PartCache = new Map();
const firstProject = defaultProject();
const state: State = {
  project: firstProject,
  model: buildModel(firstProject, cache),
  selected: 'n',
  view: { white: false, filled: false, guides: true, rhythm: true, overlay: false },
  showAll: false,
  text: DEFAULT_TEXT,
  scope: 'all',
  affected: new Set(),
};

// ---------- small things remembered per browser, not part of the project ----------

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: the setting lasts until reload
  }
}
function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// ---------- status line ----------

let timing = '';
let message = '';
let messageIsError = false;

function showStatus() {
  statusRight.textContent = '';
  const limit = state.model.limits[0];
  if (limit) {
    const span = document.createElement('span');
    span.className = 'limit';
    span.textContent = state.model.limits.length > 1 ? `${limit} (+${state.model.limits.length - 1})` : limit;
    span.title = state.model.limits.join('\n');
    statusRight.append(span, '  ·  ');
  }
  statusRight.append(message ? `${message}  ·  ${timing}` : timing);
  statusRight.classList.toggle('error', messageIsError);
}

function setMessage(text: string, error = false) {
  message = text;
  messageIsError = error;
  showStatus();
}

// ---------- the regions ----------

/** Store a side offset for the selected letter so that its side reads `value`. */
function setSide(side: Side, value: number) {
  const letter = state.model.byName[state.selected];
  const info = letter.sides[side];
  const current = side === 'left' ? letter.lsb : letter.rsb;
  if (info.members.length > 1) {
    const auto = current - info.letterOffset - info.classOffset;
    update(storeSideOffset(state.project, 'class', letter.name, side, Math.round(value - info.letterOffset - auto)));
  } else {
    const auto = current - info.letterOffset;
    update(storeSideOffset(state.project, 'letter', letter.name, side, Math.round(value - auto)));
  }
}

const panel = createPanel($('rows'), {
  set: (id, value) => update(state.scope === 'letter' ? setLetterValue(state.project, state.selected, id, value) : setValue(state.project, id, value)),
  reset: (id) => update(state.scope === 'letter' ? storeLetterOffset(state.project, state.selected, id, undefined) : resetValue(state.project, id)),
  setLetter: (id, value) => update(setLetterValue(state.project, state.selected, id, value)),
  resetLetter: (id) => update(storeLetterOffset(state.project, state.selected, id, undefined)),
  setSide,
  resetSide: (side, scope) => update(storeSideOffset(state.project, scope, state.selected, side, undefined)),
});
const editor = createEditor($<HTMLCanvasElement>('editor'), () => state, (text) => (statusLeft.textContent = text));
function setStripText(text: string) {
  state.text = text;
  remember('strip-text', text);
  strip.draw();
  rhythm.draw();
}
const strip = createStrip($<HTMLCanvasElement>('strip-canvas'), $<HTMLInputElement>('strip-text'), () => state, {
  select,
  text: setStripText,
  side: (scope, letter, side, offset) => update(storeSideOffset(state.project, scope, letter, side, offset)),
  status: (text) => (statusLeft.textContent = text),
  hover: (h) => rhythm.setHover(h),
});
const rhythm = createRhythm($<HTMLCanvasElement>('rhythm'), () => state, () => ({ geometry: strip.geometry(), slots: strip.slots() }));
const wordLine = createWordLine($<HTMLCanvasElement>('words-canvas'), () => state, select);
const letters = createLetters($('letter-cells'), () => state, select);

$<HTMLButtonElement>('control').addEventListener('click', () => {
  const text = controlString(state.selected);
  strip.setText(text);
  setStripText(text);
});

function redraw() {
  const t0 = performance.now();
  panel.refresh(state);
  editor.draw();
  strip.draw();
  rhythm.draw();
  wordLine.draw();
  letters.draw();
  return performance.now() - t0;
}

// ---------- proof ----------

let engine: Promise<BooleanEngine> | null = null;
const getEngine = () => (engine ??= loadBooleanEngine({ locateFile: () => wasmUrl }));
const proof = createProof(
  {
    root: $('proof'), text: $<HTMLTextAreaElement>('proof-text'), waterfall: $('proof-waterfall'),
    size: $<HTMLInputElement>('proof-size'), leading: $<HTMLInputElement>('proof-leading'),
    toggle: $<HTMLButtonElement>('proof-toggle'), status: $('proof-status'),
  },
  () => state,
  getEngine,
  { get: recall, set: remember },
);
/** performance.now() of the last change to the project. */
let lastEditAt = 0;
let letterSet = '';

/** What a letter looks like and where it sits, to tell which letters an edit changed. */
const signature = (m: Model, name: string) => {
  const l = m.byName[name];
  return `${l.lsb}|${l.advance}|${toSvgPath(l.contours)}`;
};

/** The one way anything changes. */
function update(project: Project, save = true) {
  if (project === state.project) return;
  const t0 = performance.now();
  lastEditAt = t0;
  const before = state.model;
  state.project = project;
  state.model = buildModel(project, cache);
  state.affected = new Set(state.model.letters.filter((l) => !before.byName[l.name] || signature(before, l.name) !== signature(state.model, l.name)).map((l) => l.name));
  const rebuild = performance.now() - t0;
  const draw = redraw();
  const set = state.model.letters.map((l) => l.name).join('') + state.project.brief.size;
  if (set !== letterSet) {
    letterSet = set;
    proof.layout();
  }
  proof.schedule(lastEditAt);
  timing = `rebuild ${rebuild.toFixed(2)} ms  ·  draw ${draw.toFixed(1)} ms`;
  if (undoReset && project !== defaultsAfterReset) forgetReset();
  showStatus();
  if (save) scheduleSave();
}

function select(letter: string) {
  if (!state.model.byName[letter] || letter === state.selected) return;
  state.selected = letter;
  showScope();
  redraw();
}

// ---------- scope: every letter, or the selected one ----------

const scopeButton = $<HTMLButtonElement>('scope');
function showScope() {
  scopeButton.textContent = state.scope === 'all' ? 'Edit: all letters' : `Edit: ${state.selected} only`;
  scopeButton.classList.toggle('active', state.scope === 'letter');
}
scopeButton.addEventListener('click', () => {
  state.scope = state.scope === 'all' ? 'letter' : 'all';
  showScope();
  panel.refresh(state);
});

// ---------- header ----------

const showAllButton = $<HTMLButtonElement>('show-all');
function setShowAll(all: boolean) {
  state.showAll = all;
  showAllButton.textContent = all ? 'Show: all' : 'Show: default';
  remember('show-all', all ? '1' : '0');
  panel.refresh(state);
}
showAllButton.addEventListener('click', () => setShowAll(!state.showAll));

// Reset all has one level of undo until undo proper arrives in phase 4.
const resetButton = $<HTMLButtonElement>('reset-all');
let undoReset: Project | null = null;
let defaultsAfterReset: Project | null = null;
function forgetReset() {
  undoReset = null;
  defaultsAfterReset = null;
  resetButton.textContent = 'Reset all';
}
resetButton.addEventListener('click', () => {
  if (undoReset) {
    const back = undoReset;
    forgetReset();
    update(back);
    return;
  }
  if (countChanges(state.project) === 0) return;
  const before = state.project;
  const fresh = { ...defaultProject(), brief: before.brief };
  undoReset = before;
  defaultsAfterReset = fresh;
  resetButton.textContent = 'Undo reset';
  update(fresh);
});

type Theme = 'system' | 'light' | 'dark';
const themeButton = $<HTMLButtonElement>('theme');
function readTheme(): Theme {
  const t = recall('theme');
  return t === 'light' || t === 'dark' ? t : 'system';
}
function applyTheme(t: Theme) {
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  themeButton.textContent = `Theme: ${t}`;
  remember('theme', t);
  redraw();
}
themeButton.addEventListener('click', () => {
  const order: Theme[] = ['system', 'light', 'dark'];
  applyTheme(order[(order.indexOf(readTheme()) + 1) % order.length]);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => redraw());

// ---------- view keys ----------

window.addEventListener('keydown', (e) => {
  const el = e.target as HTMLElement;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') state.view.filled = !state.view.filled;
  else if (e.key === 'w' || e.key === 'W') state.view.white = !state.view.white;
  else if (e.key === 'g' || e.key === 'G') state.view.guides = !state.view.guides;
  else if (e.key === 'o' || e.key === 'O') state.view.overlay = !state.view.overlay;
  else if (e.key === 'r' || e.key === 'R') {
    state.view.rhythm = !state.view.rhythm;
    remember('rhythm', state.view.rhythm ? '1' : '0');
  } else return;
  e.preventDefault();
  if (el.tagName === 'BUTTON') el.blur(); // Space must not also press the focused button
  redraw();
});

// ---------- project file ----------

let serverUp = false;
let saveTimer: number | undefined;

function scheduleSave() {
  if (!serverUp) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    try {
      const r = await fetch('/api/project', { method: 'PUT', body: serializeProject(state.project) });
      if (!r.ok) throw new Error();
      if (message.startsWith('Could not save')) setMessage('');
    } catch {
      setMessage('Could not save project.json', true);
    }
  }, 400);
}

async function loadProject() {
  try {
    const status = await (await fetch('/api/status')).json();
    serverUp = true;
    const r = await fetch('/api/project');
    if (r.ok) update(sanitizeProject(await r.json()), false);
    if (!status.fontmake.available) {
      buildButton.disabled = true;
      buildButton.title = 'fontmake not found: run npm run setup:fontmake';
    }
  } catch {
    serverUp = false;
    buildButton.disabled = true;
    setMessage('File server not running: nothing is saved. Start the app with npm run dev.', true);
  }
}

// ---------- font output ----------

function download(name: string, data: ArrayBuffer) {
  const url = URL.createObjectURL(new Blob([data], { type: 'font/otf' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$<HTMLButtonElement>('export-otf').addEventListener('click', async () => {
  const src = toFontSource(state.model);
  const bytes = buildOtf(src, await getEngine());
  const name = fontFileName(src, 'otf');
  try {
    const r = await fetch(`/api/files/exports/${name}`, { method: 'PUT', body: bytes });
    if (!r.ok) throw new Error();
    setMessage(`Saved ${(await r.json()).path}`);
  } catch {
    download(name, bytes);
    setMessage(`Downloaded ${name}`);
  }
});

const buildButton = $<HTMLButtonElement>('build-release');
buildButton.addEventListener('click', async () => {
  buildButton.disabled = true;
  setMessage('Building with fontmake…');
  try {
    const src = toFontSource(state.model);
    const r = await fetch('/api/build', { method: 'POST', body: JSON.stringify({ name: postScriptName(src), ufo: writeUfo(src) }) });
    const body = await r.json();
    if (body.ok) setMessage(`Built ${body.outputs.map((p: string) => p.split(/[\\/]/).pop()).join(', ')} in ${body.outputs[0]?.replace(/[\\/][^\\/]*$/, '')}`);
    else setMessage(body.error ?? body.log ?? 'Build failed', true);
  } catch {
    setMessage('File server not running. Start the app with npm run dev.', true);
  } finally {
    buildButton.disabled = false;
  }
});

// ---------- start ----------

state.text = recall('strip-text') ?? DEFAULT_TEXT;
strip.setText(state.text);
state.view.rhythm = recall('rhythm') !== '0';
setShowAll(recall('show-all') === '1');
applyTheme(readTheme());
timing = 'rebuild 0.00 ms';
showStatus();
// For quick checks from the browser console, and for the browser tests.
Object.assign(window, {
  sansBuilder: {
    state, update, setValue, buildModel,
    proof: proof.info,
    get lastEditAt() {
      return lastEditAt;
    },
    stripGeometry: () => strip.geometry(),
    words: () => wordLine.words(),
  },
});
await loadProject();
proof.layout();
proof.schedule(performance.now());
