// The interface. One state object, one update path: every change makes a new project,
// which goes into the undo history (phase 4); the model is rebuilt from it, and the
// panel, editor, word strip, rhythm strip, word line and letter grid redraw in the same
// frame. The proof follows a moment later. The project and its history are saved to
// the project folder a moment after each change.

import wasmUrl from 'pathkit-wasm/bin/pathkit.wasm?url';
import { loadBooleanEngine, type BooleanEngine } from '../core/boolean.ts';
import { buildModel, toFontSource, type PartCache } from '../core/assemble.ts';
import {
  type Project, countChanges, defaultProject, sanitizeProject, serializeProject, storeLetterOffset, storeNodeDelta, storeSideOffset,
  resetLetter, storeRecipe, resetPartShape,
} from '../core/project.ts';
import { PRESETS, presetProject } from '../core/presets.ts';
import { type History, canRedo, canUndo, createHistory, parseHistory, push, redo, serializeHistory, undo } from '../core/history.ts';
import type { PartType } from '../core/schema.ts';
import { createResolver } from '../core/resolve.ts';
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
  view: { white: false, filled: false, guides: true, rhythm: true, overlay: false, mirror: false },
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
  resetShape: (part: PartType) => update(resetPartShape(state.project, part)),
  resetWholeLetter: () => update(resetLetter(state.project, state.selected)),
  setRecipe: (choice) => update(storeRecipe(state.project, state.selected, choice)),
  begin: () => beginGesture(),
  end: () => endGesture(),
});
const editor = createEditor($<HTMLCanvasElement>('editor'), () => state, {
  status: (text) => (statusLeft.textContent = text),
  edit: (target, delta) => update(storeNodeDelta(state.project, target, delta)),
  begin: () => beginGesture(),
  end: () => endGesture(),
});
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
  begin: () => beginGesture(),
  end: () => endGesture(),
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

// ---------- history: undo and redo ----------

let history: History = createHistory(state.project);
/** A drag or a scrub in progress: its changes after the first replace one another. */
let gesture: { first: boolean } | null = null;
function beginGesture() {
  gesture = { first: true };
}
function endGesture() {
  gesture = null;
}

const undoButton = $<HTMLButtonElement>('undo');
const redoButton = $<HTMLButtonElement>('redo');
function showHistory() {
  undoButton.disabled = !canUndo(history);
  redoButton.disabled = !canRedo(history);
}

/** The one way anything changes: into the history, then onto the screen. */
function update(project: Project, save = true) {
  if (flipped) unflip();
  if (project === state.project) return;
  const coalesce = !!gesture && !gesture.first;
  if (gesture) gesture.first = false;
  const before = history;
  history = push(history, project, coalesce);
  if (history === before) return; // nothing changed
  show(history.present, save);
}

function stepBack(forward: boolean) {
  if (flipped) unflip();
  const next = forward ? redo(history) : undo(history);
  if (next === history) return;
  history = next;
  if (undoReset) forgetReset();
  show(history.present, true);
}
undoButton.addEventListener('click', () => stepBack(false));
redoButton.addEventListener('click', () => stepBack(true));

/** Draw a project: rebuild the model and every region. */
function show(project: Project, save: boolean) {
  if (project === state.project && !flipped) return;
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
  showHistory();
  if (save) scheduleSave();
}

// ---------- snapshots and the A/B flip ----------

interface Snapshot {
  name: string;
  savedAt: string;
  project: Project;
}
const snapshotList = $<HTMLSelectElement>('snapshot-list');
let snapshots: { file: string; snap: Snapshot }[] = [];
/** The real state while a snapshot is on screen. */
let flipped: { project: Project; model: Model; name: string } | null = null;

function listSnapshots() {
  const chosen = snapshotList.value;
  snapshotList.textContent = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = snapshots.length ? 'Compare: latest' : 'No snapshots';
  snapshotList.append(none);
  for (const { file, snap } of snapshots) {
    const o = document.createElement('option');
    o.value = file;
    o.textContent = snap.name;
    snapshotList.append(o);
  }
  snapshotList.value = snapshots.some((x) => x.file === chosen) ? chosen : '';
}

async function loadSnapshots() {
  if (!serverUp) return;
  try {
    const files = ((await (await fetch('/api/list/snapshots')).json()) as string[]).filter((f) => f.endsWith('.json'));
    const out: { file: string; snap: Snapshot }[] = [];
    for (const file of files) {
      const raw = await (await fetch(`/api/files/snapshots/${encodeURIComponent(file)}`)).json();
      if (raw && typeof raw.name === 'string') out.push({ file, snap: { name: raw.name, savedAt: String(raw.savedAt ?? ''), project: sanitizeProject(raw.project) } });
    }
    snapshots = out;
  } catch {
    // no snapshots readable: the list stays as it was
  }
  listSnapshots();
}

$<HTMLButtonElement>('snapshot').addEventListener('click', async () => {
  if (flipped) unflip();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const snap: Snapshot = { name: `Snapshot ${snapshots.length + 1}, ${stamp.slice(11, 16)}`, savedAt: stamp, project: state.project };
  const file = `${stamp.replace(/[^0-9]/g, '')}-${snapshots.length + 1}.json`;
  snapshots.push({ file, snap });
  listSnapshots();
  setMessage(`Saved ${snap.name}. B flips to it and back.`);
  if (serverUp) {
    try {
      await fetch(`/api/files/snapshots/${file}`, { method: 'PUT', body: JSON.stringify({ name: snap.name, savedAt: snap.savedAt, project: snap.project }, null, 2) + '\n' });
    } catch {
      setMessage('Could not save the snapshot', true);
    }
  }
});

/** Show the chosen snapshot (or the latest) in place of the current state, or return. */
function flip() {
  if (flipped) return unflip();
  const chosen = snapshots.find((x) => x.file === snapshotList.value) ?? snapshots[snapshots.length - 1];
  if (!chosen) return setMessage('No snapshot yet: Snapshot saves one');
  flipped = { project: state.project, model: state.model, name: chosen.snap.name };
  state.project = chosen.snap.project;
  state.model = buildModel(chosen.snap.project, cache);
  redraw();
  proof.schedule(performance.now());
  setMessage(`${chosen.snap.name}: B to return`);
}

function unflip() {
  if (!flipped) return;
  state.project = flipped.project;
  state.model = flipped.model;
  flipped = null;
  redraw();
  proof.schedule(performance.now());
  setMessage('');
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

// Reset all keeps its one-click Undo reset from phase 1. It is also an ordinary step
// in the history, so the undo key takes it back too.
const resetButton = $<HTMLButtonElement>('reset-all');
let undoReset: Project | null = null;
let defaultsAfterReset: Project | null = null;
function forgetReset() {
  undoReset = null;
  defaultsAfterReset = null;
  resetButton.textContent = 'Reset all';
}
resetButton.addEventListener('click', () => {
  if (flipped) unflip();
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

// New from a preset (phase 5): one step of undo, like any other change. The brief stays.
const presetSelect = $<HTMLSelectElement>('preset');
presetSelect.add(new Option('New from…', ''));
presetSelect.add(new Option('Blank', 'blank'));
for (const p of PRESETS) {
  const o = new Option(p.label, p.id);
  o.title = p.description;
  presetSelect.add(o);
}
presetSelect.addEventListener('change', () => {
  const id = presetSelect.value;
  presetSelect.value = '';
  if (!id) return;
  forgetReset();
  const fresh = id === 'blank' ? defaultProject() : presetProject(id);
  update({ ...fresh, brief: state.project.brief });
  statusLeft.textContent = id === 'blank' ? 'New blank font. Undo brings back the one before.' : `New font from the ${PRESETS.find((p) => p.id === id)!.label.toLowerCase()} preset. Undo brings back the one before.`;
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
  // Undo and redo everywhere except the two text fields, which keep their own text undo.
  const textField = el.id === 'strip-text' || el.id === 'proof-text';
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !textField) {
    const k = e.key.toLowerCase();
    if (k === 'z' || k === 'y') {
      e.preventDefault();
      if (el.tagName === 'INPUT') el.blur();
      stepBack(k === 'y' || e.shiftKey);
      return;
    }
  }
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'b' || e.key === 'B') {
    e.preventDefault();
    flip();
    return;
  }
  if (e.code === 'Space') state.view.filled = !state.view.filled;
  else if (e.key === 'm' || e.key === 'M') state.view.mirror = !state.view.mirror;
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
let saving = 0;

/** Save project.json and history.json a moment after the last change. */
function scheduleSave() {
  if (!serverUp) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    saveTimer = undefined;
    saving++;
    try {
      const r = await fetch('/api/project', { method: 'PUT', body: serializeProject(history.present) });
      if (!r.ok) throw new Error();
      const h = await fetch('/api/files/history.json', { method: 'PUT', body: serializeHistory(history) });
      if (!h.ok) throw new Error();
      if (message.startsWith('Could not save')) setMessage('');
    } catch {
      setMessage('Could not save project.json', true);
    } finally {
      saving--;
    }
  }, 400);
}

async function loadProject() {
  try {
    const status = await (await fetch('/api/status')).json();
    serverUp = true;
    const r = await fetch('/api/project');
    if (r.ok) {
      const text = await r.text();
      const project = sanitizeProject(JSON.parse(text));
      // The saved history picks up where it left off, as long as it ends on this project.
      const h = await fetch('/api/files/history.json');
      const saved = h.ok ? parseHistory(await h.text()) : null;
      history = saved && serializeProject(saved.present) === serializeProject(project) ? saved : createHistory(project);
      show(history.present, false);
    }
    await loadSnapshots();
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
    commit: (p: Project) => update(p),
    resolve: (id: string) => createResolver(state.project).get(id),
    canUndo: () => canUndo(history),
    canRedo: () => canRedo(history),
    savedAll: () => saveTimer === undefined && saving === 0,
    editorPoint: (key: string, name: string) => editor.pointOf(key, name),
    editorPointAt: (x: number, y: number) => editor.pointAt(x, y),
  },
});
listSnapshots();
showHistory();
await loadProject();
proof.layout();
proof.schedule(performance.now());
