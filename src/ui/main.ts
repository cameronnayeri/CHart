// The interface. One state object, one update path: every change makes a new project,
// which goes into the undo history (phase 4); the model is rebuilt from it, and the
// panel, editor, word strip, rhythm strip, word line and letter grid redraw in the same
// frame. The proof follows a moment later. The project and its history are saved to
// the project folder a moment after each change.

import wasmUrl from 'pathkit-wasm/bin/pathkit.wasm?url';
import { loadBooleanEngine, type BooleanEngine } from '../core/boolean.ts';
import { buildModel, toFontSource, type PartCache } from '../core/assemble.ts';
import {
  type Project, countChanges, defaultProject, serializeProject, storeFontInfo, storeBrief, storeLetterOffset, storeEdits, storeSideOffset,
  resetLetter, storeRecipe, resetPartShape,
} from '../core/project.ts';
import {
  type Aids, type Sketches, clearSketch, defaultAids, readAids, referenceFileName, serializeAids, setLayerFlag, sketchesOf, withSketches,
} from '../core/aids.ts';
import { type ReferenceFont, readReference } from '../core/reference.ts';
import { PRESETS, presetProject } from '../core/presets.ts';
import { PROJECT_VERSION, migrateProject, readProject } from '../core/migrate.ts';
import { fontInfoOf, namingProblems, postScriptNameOf } from '../core/naming.ts';
import { allGlyphSvgs, glyphSvg, svgFileName, textFileName, textSvg } from '../core/svg.ts';
import { type History, canRedo, canUndo, createHistory, parseHistory, push, redo, serializeHistory, undo } from '../core/history.ts';
import type { PartType } from '../core/schema.ts';
import { createResolver } from '../core/resolve.ts';
import { storeKern } from '../core/kerning.ts';
import {
  type MasterId, MASTERS, MASTER_LABEL, masterProject, ruledMaster, resetMasterValue, setOpticalSize, storeMasterEdit, storeTraitRule,
} from '../core/masters.ts';
import { writeDesignspace } from '../core/variable.ts';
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
import { unzipFiles, zipFiles } from '../core/zip.ts';
import { projectFromFiles, projectToFiles } from '../core/bundle.ts';
import { type Api, browserKv, createLocalApi, memoryKv, readProjectFiles, serverApi, writeProjectFiles } from './store.ts';
import { createLayers } from './layers.ts';
import { createEditBar } from './editbar.ts';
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
  master: 'regular',
  shown: firstProject,
  ruled: null,
  projectName: '',
  filter: '',
  model: buildModel(firstProject, cache),
  selected: 'n',
  view: { white: false, filled: false, guides: true, rhythm: true, overlay: false, mirror: false },
  showAll: false,
  text: DEFAULT_TEXT,
  scope: 'all',
  affected: new Set(),
};

// ---------- small things remembered per browser, not part of the project ----------

/**
 * The web version (a build made with VITE_STORE=browser, as GitHub Pages serves it):
 * no file server, the project kept in the browser.
 */
const WEB = import.meta.env.VITE_STORE === 'browser';
// On <user>.github.io every site shares one storage, so the web version's keys carry its name.
const KEY = WEB ? 'chart.' : '';

function remember(key: string, value: string) {
  try {
    localStorage.setItem(KEY + key, value);
  } catch {
    // storage blocked: the setting lasts until reload
  }
}
function recall(key: string): string | null {
  try {
    return localStorage.getItem(KEY + key);
  } catch {
    return null;
  }
}

// ---------- where the project is kept ----------
// On a computer: a folder, through the file server. On the web: the browser's own
// storage, behind the same routes (store.ts). Everything below calls `api` and does not
// know which.

/** Hand a file to the person as a download. */
function downloadFile(name: string, body: ArrayBuffer | Uint8Array | string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([body as BlobPart], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const kv = WEB ? (typeof indexedDB === 'undefined' ? memoryKv() : browserKv()) : null;
const api: Api = kv
  ? createLocalApi({ kv, current: () => recall('project'), setCurrent: (name) => remember('project', name), download: (name, body) => downloadFile(name, body) })
  : serverApi;

// ---------- status line ----------

let timing = '';
let message = '';
let messageIsError = false;

function showStatus() {
  statusRight.textContent = '';
  // The holds of the glyphs built so far: the lowercase, capitals and figures, and the
  // other glyphs on screen (phase 8 builds those when they are first drawn).
  const limits = state.model.limitsSoFar;
  const limit = limits[0];
  if (limit) {
    const span = document.createElement('span');
    span.className = 'limit';
    span.textContent = limits.length > 1 ? `${limit} (+${limits.length - 1})` : limit;
    span.title = limits.join('\n');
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
    edit(storeSideOffset(state.shown, 'class', letter.name, side, Math.round(value - info.letterOffset - auto)));
  } else {
    const auto = current - info.letterOffset;
    edit(storeSideOffset(state.shown, 'letter', letter.name, side, Math.round(value - auto)));
  }
}

/**
 * An edit to the master on screen (phase 9): made on that master as a plain project,
 * then stored in the project, as the Regular's values or as the Light's or Bold's own.
 */
function edit(shown: Project) {
  update(storeMasterEdit(state.project, state.master, shown));
}

/** What the panel, the word strip and the grid are given: the shown master in place of the project. */
const shownState = (): State => ({ ...state, project: state.shown, family: state.project });

const panel = createPanel($('rows'), {
  set: (id, value) => edit(state.scope === 'letter' ? setLetterValue(state.shown, state.selected, id, value) : setValue(state.shown, id, value)),
  // In the Light or Bold, reset goes back to what the rules give, not to the default.
  reset: (id) => state.scope === 'letter'
    ? edit(storeLetterOffset(state.shown, state.selected, id, undefined))
    : state.master === 'regular' ? edit(resetValue(state.shown, id)) : update(resetMasterValue(state.project, state.master, id)),
  setLetter: (id, value) => edit(setLetterValue(state.shown, state.selected, id, value)),
  resetLetter: (id) => edit(storeLetterOffset(state.shown, state.selected, id, undefined)),
  setSide,
  resetSide: (side, scope) => edit(storeSideOffset(state.shown, scope, state.selected, side, undefined)),
  resetShape: (part: PartType) => edit(resetPartShape(state.shown, part)),
  resetWholeLetter: () => edit(resetLetter(state.shown, state.selected)),
  setRecipe: (choice) => edit(storeRecipe(state.shown, state.selected, choice)),
  // Names, the brief, the trait rules and the optical size belong to the whole family.
  setFontInfo: (key, value) => update(storeFontInfo(state.project, key, value)),
  setBrief: (brief) => update(storeBrief(state.project, brief)),
  setTraitRule: (id, rule) => update(storeTraitRule(state.project, id, rule)),
  setOpticalSize: (size) => update(setOpticalSize(state.project, size)),
  begin: () => beginGesture(),
  end: () => endGesture(),
});
// ---------- drawing aids (phase 10): sketches, locked and hidden layers, the reference font ----------
// Kept in editor.json beside project.json. Nothing that builds the font reads them.

let aids: Aids = defaultAids();
/** The sketches before each step of drawing, and after each one undone: its own undo, in step with the project's. */
let aidsPast: Sketches[] = [], aidsFuture: Sketches[] = [];
/** Which history each step of this session went to, so undo takes them back in the order they were made. */
let undoOrder: ('project' | 'aids')[] = [], redoOrder: ('project' | 'aids')[] = [];
let reference: ReferenceFont | null = null;
let referenceProblem = '';

/** The editor, its bar and the layer list: what the aids and the selection show in. */
function redrawEditor() {
  editor.draw();
  layers.refresh();
  editBar.refresh();
}

function setAids(next: Aids, step: 'new' | 'same' | 'none') {
  if (next === aids) return;
  if (step === 'new') {
    aidsPast.push(sketchesOf(aids));
    aidsFuture = [];
    undoOrder.push('aids');
    redoOrder = [];
    // A new step ends what could be redone, in the project's history too.
    if (history.future.length) history = { ...history, future: [] };
  }
  aids = next;
  scheduleAidsSave();
  redrawEditor();
  showHistory();
}

const editor = createEditor($<HTMLCanvasElement>('editor'), shownState, {
  status: (text) => (statusLeft.textContent = text),
  edit: (edits) => edit(storeEdits(state.shown, edits)),
  begin: () => beginGesture(),
  end: () => endGesture(),
  aids: () => aids,
  setAids,
  reference: () => reference,
  changed: () => {
    layers.refresh();
    editBar.refresh();
  },
});
const referenceFile = $<HTMLInputElement>('reference-file');
const layers = createLayers($('layer-rows'), shownState, {
  aids: () => aids,
  setFlag: (key, flag, on) => setAids(setLayerFlag(aids, state.selected, key, flag, on), 'none'),
  selectedParts: () => editor.selectedParts(),
  select: (key, add) => editor.selectPart(key, add),
  hover: (key) => editor.hoverLayer(key),
  showSketch: (on) => setAids({ ...aids, sketch: { ...aids.sketch, show: on } }, 'none'),
  clearSketch: () => setAids(clearSketch(aids, state.selected), 'new'),
  loadReference: () => referenceFile.click(),
  showReference: (on) => aids.reference && setAids({ ...aids, reference: { ...aids.reference, show: on } }, 'none'),
  fitReference: (fit) => aids.reference && setAids({ ...aids, reference: { ...aids.reference, fit } }, 'none'),
  removeReference: () => {
    reference = null;
    referenceProblem = '';
    const { reference: _gone, ...rest } = aids;
    setAids(rest, 'none');
  },
  referenceNote: () => {
    if (!aids.reference) return '';
    if (referenceProblem) return referenceProblem;
    if (!reference) return 'reading…';
    const code = state.model.byName[state.selected]?.unicode;
    return code !== undefined && reference.glyph(String.fromCodePoint(code)) ? '' : `no ${state.selected} in ${reference.name}`;
  },
});
const editBar = createEditBar(editor, {
  letter: () => state.selected,
  sketchSize: () => aids.sketch.size,
  setSketchSize: (size) => setAids({ ...aids, sketch: { ...aids.sketch, size } }, 'none'),
});

// A font file chosen to show behind the letter: read here, and a copy kept in the project folder.
referenceFile.addEventListener('change', async () => {
  const file = referenceFile.files?.[0];
  referenceFile.value = '';
  if (!file) return;
  try {
    const bytes = await file.arrayBuffer();
    const read = readReference(bytes);
    const path = referenceFileName(file.name);
    if (serverUp && !readOnly) {
      const r = await api(`/api/files/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'PUT', body: bytes });
      if (!r.ok) throw new Error('save');
    }
    reference = read;
    referenceProblem = '';
    setAids({ ...aids, reference: { file: path, name: read.name, show: true, fit: aids.reference?.fit ?? 'x' } }, 'none');
    setMessage(`Reference: ${read.name}, behind the letter, fitted by ${aids.reference?.fit === 'cap' ? 'cap height' : aids.reference?.fit === 'em' ? 'em' : 'x-height'}`);
  } catch (e) {
    setMessage(e instanceof Error && e.message === 'save' ? 'Could not save the reference font in the project folder' : `${file.name} is not a font this can read (OTF, TTF or WOFF)`, true);
  }
});

/** Read the reference font the aids name, from the project folder. */
async function loadReference() {
  reference = null;
  referenceProblem = '';
  if (!aids.reference) return;
  try {
    const r = await api(`/api/files/${aids.reference.file.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error();
    reference = readReference(await r.arrayBuffer());
  } catch {
    referenceProblem = 'file missing';
  }
  redrawEditor();
}
function setStripText(text: string) {
  state.text = text;
  remember('strip-text', text);
  strip.draw();
  rhythm.draw();
}
const strip = createStrip($<HTMLCanvasElement>('strip-canvas'), $<HTMLInputElement>('strip-text'), shownState, {
  select,
  text: setStripText,
  side: (scope, letter, side, offset) => edit(storeSideOffset(state.shown, scope, letter, side, offset)),
  kern: (key, value) => edit(storeKern(state.shown, key, value)),
  status: (text) => (statusLeft.textContent = text),
  hover: (h) => rhythm.setHover(h),
  begin: () => beginGesture(),
  end: () => endGesture(),
});
const rhythm = createRhythm($<HTMLCanvasElement>('rhythm'), () => state, () => ({ geometry: strip.geometry(), slots: strip.slots() }));
const wordLine = createWordLine($<HTMLCanvasElement>('words-canvas'), () => state, select);
const letters = createLetters($('letter-cells'), shownState, select);

$<HTMLButtonElement>('control').addEventListener('click', () => {
  const text = controlString(state.selected);
  strip.setText(text);
  setStripText(text);
});

function redraw() {
  const t0 = performance.now();
  panel.refresh(shownState());
  redrawEditor();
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
    weight: $<HTMLInputElement>('proof-weight'), weightLabel: $('proof-weight-label'),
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
  undoButton.disabled = !canUndo(history) && !aidsPast.length;
  redoButton.disabled = !canRedo(history) && !aidsFuture.length;
}

/** The one way anything changes: into the history, then onto the screen. */
function update(project: Project, save = true) {
  if (flipped) unflip();
  if (project === state.project) return;
  const coalesce = !!gesture && !gesture.first;
  const before = history;
  history = push(history, project, coalesce);
  if (history === before) return; // nothing changed
  // The gesture's first change is the one that made a step. A move that changed nothing
  // (a drag held where it was by snapping) is not it: were it counted, the next change
  // would replace the state before the drag, and undo would skip it (found in phase 10).
  if (gesture) gesture.first = false;
  if (history.past.length > before.past.length) {
    // A new step: it is the next to be undone, and nothing is left to redo, sketches included.
    undoOrder.push('project');
    redoOrder = [];
    aidsFuture = [];
  }
  show(history.present, save);
}

function stepBack(forward: boolean) {
  if (flipped) unflip();
  // Steps made in this session are taken back in the order they were made, whether they
  // changed the font or the sketch. Steps from a saved history are the font's.
  const kind = (forward ? redoOrder : undoOrder).pop() ?? 'project';
  if (kind === 'aids') {
    const to = (forward ? aidsFuture : aidsPast).pop();
    if (!to) return;
    (forward ? aidsPast : aidsFuture).push(sketchesOf(aids));
    (forward ? undoOrder : redoOrder).push('aids');
    aids = withSketches(aids, to);
    scheduleAidsSave();
    redrawEditor();
    showHistory();
    return;
  }
  const next = forward ? redo(history) : undo(history);
  if (next === history) return;
  (forward ? undoOrder : redoOrder).push('project');
  history = next;
  if (undoReset) forgetReset();
  show(history.present, true);
}
undoButton.addEventListener('click', () => stepBack(false));
redoButton.addEventListener('click', () => stepBack(true));

/** The master on screen, from the project: its project, its ruled form and its model. */
function buildShown() {
  state.shown = masterProject(state.project, state.master);
  state.ruled = state.master === 'regular' ? null : ruledMaster(state.project, state.master);
  state.model = buildModel(state.shown, cache);
}

/** Draw a project: rebuild the model and every region. */
function show(project: Project, save: boolean, force = false) {
  if (project === state.project && !flipped && !force) return;
  const t0 = performance.now();
  lastEditAt = t0;
  const before = state.model;
  state.project = project;
  buildShown();
  // Changed glyphs, among those built before: the letters, and the other glyphs that were
  // on screen (phase 8). Comparing every glyph would build them all on every edit.
  const shown = letters.visible();
  state.affected = new Set(state.model.names.filter((n) => before.isBuilt(n) && (state.model.isBuilt(n) || shown.has(n)) && signature(before, n) !== signature(state.model, n)));
  const rebuild = performance.now() - t0;
  const draw = redraw();
  const set = state.model.names.join('') + state.project.brief.size;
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
    const files = ((await (await api('/api/list/snapshots')).json()) as string[]).filter((f) => f.endsWith('.json'));
    const out: { file: string; snap: Snapshot }[] = [];
    for (const file of files) {
      const raw = await (await api(`/api/files/snapshots/${encodeURIComponent(file)}`)).json();
      if (raw && typeof raw.name === 'string') out.push({ file, snap: { name: raw.name, savedAt: String(raw.savedAt ?? ''), project: migrateProject(raw.project) } });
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
      await api(`/api/files/snapshots/${file}`, { method: 'PUT', body: JSON.stringify({ name: snap.name, savedAt: snap.savedAt, project: snap.project }, null, 2) + '\n' });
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
  buildShown();
  redraw();
  proof.schedule(performance.now());
  setMessage(`${chosen.snap.name}: B to return`);
}

function unflip() {
  if (!flipped) return;
  state.project = flipped.project;
  flipped = null;
  buildShown();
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
  panel.refresh(shownState());
});

// ---------- masters (phase 9) ----------

function showMasterButtons() {
  for (const m of MASTERS) {
    const b = $<HTMLButtonElement>(`master-${m}`);
    b.setAttribute('aria-pressed', String(m === state.master));
    b.classList.toggle('active', m === state.master);
  }
}
function setMaster(m: MasterId) {
  if (flipped) unflip();
  if (m === state.master) return;
  state.master = m;
  remember('master', m);
  showMasterButtons();
  show(state.project, false, true);
  proof.layout();
  setMessage(m === 'regular' ? '' : `${MASTER_LABEL[m]} master: edits are stored as the ${MASTER_LABEL[m]}'s own. Its stem weight sets the weight macro.`);
}
for (const m of MASTERS) $<HTMLButtonElement>(`master-${m}`).addEventListener('click', () => setMaster(m));

// ---------- header ----------

const showAllButton = $<HTMLButtonElement>('show-all');
function setShowAll(all: boolean) {
  state.showAll = all;
  showAllButton.textContent = all ? 'Show: all' : 'Show: default';
  remember('show-all', all ? '1' : '0');
  panel.refresh(shownState());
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
  // The brief and the names stay: they say what the font is, not how it looks.
  const fresh: Project = { ...defaultProject(), brief: before.brief, ...(before.font ? { font: before.font } : {}) };
  undoReset = before;
  defaultsAfterReset = fresh;
  resetButton.textContent = 'Undo reset';
  update(fresh);
});

// ---------- print proof (phase 6) ----------

$<HTMLButtonElement>('proof-print').addEventListener('click', () => {
  if (flipped) unflip();
  proof.fillPrint($('print-sheet'));
  window.print();
});

// ---------- parameter filter (phase 6) ----------

const filterInput = $<HTMLInputElement>('filter');
filterInput.addEventListener('input', () => {
  state.filter = filterInput.value;
  panel.refresh(state);
});
filterInput.addEventListener('keydown', (e) => {
  e.stopPropagation(); // view keys stay out of the filter
  if (e.key === 'Escape') {
    filterInput.value = '';
    state.filter = '';
    panel.refresh(state);
  }
});

// ---------- project folders (phase 6) ----------

const projectSelect = $<HTMLSelectElement>('project');
const saveAsButton = $<HTMLButtonElement>('save-as');
const saveAsName = $<HTMLInputElement>('save-as-name');

/** Fill the menu with the project folders, the open one chosen. */
async function listProjects(current: string) {
  try {
    const list = await (await api('/api/projects')).json();
    projectSelect.textContent = '';
    for (const p of list.projects as { name: string; family: string | null }[]) {
      const o = new Option(p.name, p.name);
      if (p.family && p.family !== p.name) o.title = p.family;
      projectSelect.add(o);
    }
    // A folder not saved yet is still the open one.
    if (![...projectSelect.options].some((o) => o.value === current)) projectSelect.add(new Option(current, current), 0);
    if (WEB) {
      // On the web a project moves in and out as a file.
      const line = new Option('──────────', '');
      line.disabled = true;
      projectSelect.add(line);
      projectSelect.add(new Option('Open a project file…', OPEN_FILE));
      projectSelect.add(new Option('Download this project', DOWNLOAD_FILE));
    }
    projectSelect.value = current;
  } catch {
    // no server: the menu stays empty
  }
}

/** Ask the server to open a folder (or make one), then start again from it. */
async function switchProject(route: 'open' | 'save-as', name: string): Promise<boolean> {
  if (flipped) unflip();
  await flushSaves();
  // On the web a project nothing was changed in has no file yet: write it, so a copy has something to copy.
  if (WEB && route === 'save-as' && !readOnly) await saveNow();
  try {
    const r = await api(`/api/projects/${route}`, { method: 'POST', body: JSON.stringify({ name }) });
    if (!r.ok) {
      setMessage((await r.json()).error ?? `Could not ${route === 'open' ? 'open' : 'save as'} ${name}`, true);
      return false;
    }
  } catch {
    setMessage('File server not running. Start the app with npm run dev.', true);
    return false;
  }
  // Everything (project, history, snapshots, proof) comes from the folder, so the
  // simplest exact way to open one is to load the page again.
  location.reload();
  return true;
}

// The web version: a project as a file (core/bundle.ts). A zip of the project folder, the
// same on a computer and here, or a bare project.json.
const OPEN_FILE = ':open-file', DOWNLOAD_FILE = ':download-file';
const projectFile = $<HTMLInputElement>('project-file');

async function downloadProject() {
  if (!kv) return;
  await flushSaves();
  const name = state.projectName || 'untitled';
  const files = await readProjectFiles(kv, name);
  // A project not changed yet has nothing saved: its file is the project as it stands.
  if (!files['project.json']) files['project.json'] = serializeProject(state.project);
  downloadFile(`${name}.zip`, zipFiles(projectToFiles(name, files)), 'application/zip');
  setMessage(`Downloaded ${name}.zip. On a computer, unzip it into the app's projects folder; here, open it from the project menu.`);
}

projectFile.addEventListener('change', async () => {
  const file = projectFile.files?.[0];
  projectFile.value = '';
  if (!file || !kv) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isJson = /\.json$/i.test(file.name);
    const files = isJson ? projectFromFiles({ [file.name]: bytes }, file.name) : projectFromFiles(await unzipFiles(bytes));
    await flushSaves();
    const name = await writeProjectFiles(kv, file.name.replace(/\.(zip|json)$/i, '').replace(/\.chart$/i, ''), files);
    remember('project', name);
    location.reload();
  } catch (e) {
    setMessage(`Could not open ${file.name}: ${e instanceof Error ? e.message : 'it is not a project'}`, true);
  }
});

projectSelect.addEventListener('change', () => {
  const name = projectSelect.value;
  if (name === OPEN_FILE || name === DOWNLOAD_FILE) {
    projectSelect.value = state.projectName;
    projectSelect.blur();
    if (name === OPEN_FILE) projectFile.click();
    else void downloadProject();
    return;
  }
  void switchProject('open', name).then((ok) => {
    if (!ok) void listProjects(state.projectName);
  });
});

const endSaveAs = () => {
  saveAsName.hidden = true;
  saveAsButton.hidden = false;
  saveAsName.value = '';
};
saveAsButton.addEventListener('click', () => {
  saveAsButton.hidden = true;
  saveAsName.hidden = false;
  saveAsName.value = fontInfoOf(state.project).family === 'Untitled' ? '' : fontInfoOf(state.project).family;
  saveAsName.focus();
  saveAsName.select();
});
saveAsName.addEventListener('keydown', (e) => {
  e.stopPropagation(); // the view keys stay out of the name
  if (e.key === 'Escape') endSaveAs();
  if (e.key === 'Enter') {
    const name = saveAsName.value.trim();
    if (name) void switchProject('save-as', name).then((ok) => ok || saveAsName.select());
  }
});
saveAsName.addEventListener('blur', () => {
  if (!saveAsName.value.trim()) endSaveAs();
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
  update({ ...fresh, brief: state.project.brief, ...(state.project.font ? { font: state.project.font } : {}) });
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
  const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
  // The editor's keys (phase 10): arrows nudge the selection, V P E choose a tool, and so on.
  if (!typing && editor.key(e)) {
    e.preventDefault();
    if (el.tagName === 'BUTTON') el.blur();
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'b' || e.key === 'B') {
    e.preventDefault();
    flip();
    return;
  }
  if (e.code === 'Space') {
    // Held, Space pans the editor with a drag; tapped, it shows the filled letter. Which
    // one it was is known when it is let go.
    e.preventDefault();
    if (el.tagName === 'BUTTON') el.blur(); // Space must not also press the focused button
    if (!e.repeat) {
      spaceArmed = true;
      editor.holdSpace(true);
    }
    return;
  }
  if (e.key === 'm' || e.key === 'M') state.view.mirror = !state.view.mirror;
  else if (e.key === 'w' || e.key === 'W') state.view.white = !state.view.white;
  else if (e.key === 'g' || e.key === 'G') state.view.guides = !state.view.guides;
  else if (e.key === 'o' || e.key === 'O') state.view.overlay = !state.view.overlay;
  else if (e.key === 'r' || e.key === 'R') {
    state.view.rhythm = !state.view.rhythm;
    remember('rhythm', state.view.rhythm ? '1' : '0');
  } else return;
  e.preventDefault();
  if (el.tagName === 'BUTTON') el.blur();
  redraw();
});

let spaceArmed = false;
window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || !spaceArmed) return;
  spaceArmed = false;
  const panned = editor.holdSpace(false);
  if (panned) return;
  state.view.filled = !state.view.filled;
  redraw();
});
// Space let go while the window was elsewhere: the pan does not stick.
window.addEventListener('blur', () => {
  if (!spaceArmed) return;
  spaceArmed = false;
  editor.holdSpace(false);
});

// ---------- project file ----------

let serverUp = false;
let saveTimer: number | undefined;
let saving = 0;

/** A file from a newer version of the app: shown, never saved over. */
let readOnly = false;
/** The text of a file written by an older version, kept beside it on the first save. */
let backup: { file: string; text: string } | null = null;

/** Write project.json and history.json now. */
async function saveNow() {
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!serverUp || readOnly) return;
  saving++;
  try {
    if (backup) {
      const b = await api(`/api/files/${backup.file}`, { method: 'PUT', body: backup.text });
      if (!b.ok) throw new Error();
      backup = null;
    }
    const r = await api('/api/project', { method: 'PUT', body: serializeProject(history.present) });
    if (!r.ok) throw new Error();
    const h = await api('/api/files/history.json', { method: 'PUT', body: serializeHistory(history) });
    if (!h.ok) throw new Error();
    if (message.startsWith('Could not save')) setMessage('');
  } catch {
    setMessage('Could not save project.json', true);
  } finally {
    saving--;
  }
}

let aidsTimer: number | undefined;

/** Write editor.json now: the sketches, the locked and hidden layers, the reference font's settings. */
async function saveAidsNow() {
  window.clearTimeout(aidsTimer);
  aidsTimer = undefined;
  if (!serverUp || readOnly) return;
  saving++;
  try {
    const r = await api('/api/files/editor.json', { method: 'PUT', body: serializeAids(aids) });
    if (!r.ok) throw new Error();
  } catch {
    setMessage('Could not save editor.json', true);
  } finally {
    saving--;
  }
}

function scheduleAidsSave() {
  if (!serverUp || readOnly) return;
  window.clearTimeout(aidsTimer);
  aidsTimer = window.setTimeout(() => void saveAidsNow(), 400);
}

/** Save project.json and history.json a moment after the last change. */
function scheduleSave() {
  if (!serverUp || readOnly) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveNow(), 400);
}

/** Wait for every save to finish, the pending one included. */
async function flushSaves() {
  if (saveTimer !== undefined) await saveNow();
  if (aidsTimer !== undefined) await saveAidsNow();
  while (saving > 0) await new Promise((ok) => setTimeout(ok, 20));
}

// A change made just before the tab closes is not lost.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && saveTimer !== undefined) void saveNow();
  if (document.visibilityState === 'hidden' && aidsTimer !== undefined) void saveAidsNow();
});

async function loadProject() {
  try {
    const status = await (await api('/api/status')).json();
    serverUp = true;
    const r = await api('/api/project');
    if (r.ok) {
      const text = await r.text();
      const read = readProject(text);
      const project = read.project;
      if (read.newer) {
        readOnly = true;
        setMessage(`Made by a newer version of CHart (file version ${read.from}, this app reads ${PROJECT_VERSION}). Opened read-only: nothing is saved.`, true);
      } else if (read.from < PROJECT_VERSION) {
        backup = { file: `project.v${read.from}.json`, text };
        setMessage(`Opened a version ${read.from} file and brought it up to version ${PROJECT_VERSION}${read.notes.length ? ` (${read.notes.join('; ')})` : ''}. The old file is kept as ${backup.file}.`);
      } else if (read.notes.length) {
        setMessage(read.notes.join(' '), true);
      }
      // The saved history picks up where it left off, as long as it ends on this project.
      const h = await api('/api/files/history.json');
      const saved = h.ok ? parseHistory(await h.text()) : null;
      history = saved && serializeProject(saved.present) === serializeProject(project) ? saved : createHistory(project);
      show(history.present, false);
    }
    // Phase 10: the drawing aids, from their own file.
    const a = await api('/api/files/editor.json');
    if (a.ok) {
      aids = readAids(await a.text());
      redrawEditor();
      void loadReference();
    }
    await loadSnapshots();
    state.projectName = status.project;
    await listProjects(status.project);
    if (WEB) {
      // No fontmake in a browser: these hand over what it would build from.
      buildButton.title = 'Download the UFO of the master on screen as a zip. Building OTF and TTF from it with fontmake needs the app on a computer';
      buildVariableButton.title = 'Download the designspace and the three masters\' UFOs as a zip. Building the variable font from them with fontmake needs the app on a computer';
      void navigator.storage?.persist?.().catch(() => false); // ask the browser not to clear this site's storage
      if (!message) setMessage('Web version: your work is saved in this browser. Download the project from the project menu to keep a copy.');
    } else if (!status.fontmake.available) {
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

const download = (name: string, data: ArrayBuffer) => downloadFile(name, data, 'font/otf');

/** Names for a static font of the master on screen: the Light and Bold are styles of the family. */
const shownInfo = () => (state.master === 'regular' ? fontInfoOf(state.project) : { ...fontInfoOf(state.project), style: MASTER_LABEL[state.master] });

$<HTMLButtonElement>('export-otf').addEventListener('click', async () => {
  const src = toFontSource(state.model, shownInfo(), state.shown);
  const bytes = buildOtf(src, await getEngine());
  const name = fontFileName(src, 'otf');
  try {
    const r = await api(`/api/files/exports/${name}`, { method: 'PUT', body: bytes });
    if (!r.ok) throw new Error();
    const problems = namingProblems(fontInfoOf(state.project));
    const saved = await r.json();
    setMessage(`${saved.downloaded ? 'Downloaded' : 'Saved'} ${saved.path}${problems.length ? `. ${problems.join(' ')}` : ''}`, problems.length > 0);
  } catch {
    download(name, bytes);
    setMessage(`Downloaded ${name}`);
  }
});

// SVG export (after phase 10): the letter in the editor, the word strip's text, or every
// glyph, as the font has them, to exports/svg/<font name>/ in the project folder.
const svgSelect = $<HTMLSelectElement>('export-svg');
svgSelect.addEventListener('change', async () => {
  const what = svgSelect.value;
  svgSelect.value = '';
  svgSelect.blur(); // the next key belongs to the editor
  if (!what) return;
  if (flipped) unflip();
  const engine = await getEngine();
  const merge = (shape: Parameters<typeof engine.union>[0]) => engine.union(shape);
  const dir = `exports/svg/${postScriptNameOf(shownInfo())}`;
  const files: Record<string, string> =
    what === 'letter' ? { [svgFileName(state.selected)]: glyphSvg(state.model, state.selected, merge) }
    : what === 'text' ? { [textFileName(state.text)]: textSvg(state.shown, state.model, state.text, merge) }
    : allGlyphSvgs(state.model, merge);
  const names = Object.keys(files);
  if (WEB && names.length > 1) {
    // No folder to write to on the web: every glyph leaves as one zip.
    const zip = `${postScriptNameOf(shownInfo())}-svg.zip`;
    downloadFile(zip, zipFiles(files), 'application/zip');
    setMessage(`Downloaded ${zip}: ${names.length} SVG files`);
    return;
  }
  try {
    let where = '', downloaded = false;
    for (const name of names) {
      const r = await api(`/api/files/${dir}/${encodeURIComponent(name)}`, { method: 'PUT', body: files[name] });
      if (!r.ok) throw new Error();
      const saved = await r.json();
      where = saved.path;
      downloaded = !!saved.downloaded;
    }
    const folder = where.replace(/[\\/][^\\/]*$/, '');
    setMessage(names.length === 1 ? `${downloaded ? 'Downloaded' : 'Saved'} ${where}` : `Saved ${names.length} SVG files in ${folder}`);
  } catch {
    // No file server: one file can still be handed over as a download.
    if (names.length === 1) {
      const url = URL.createObjectURL(new Blob([files[names[0]]], { type: 'image/svg+xml' }));
      Object.assign(document.createElement('a'), { href: url, download: names[0] }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`Downloaded ${names[0]}`);
    } else setMessage('File server not running: every glyph needs the project folder. Start the app with npm run dev.', true);
  }
});

const buildButton = $<HTMLButtonElement>('build-release');
buildButton.addEventListener('click', async () => {
  buildButton.disabled = true;
  setMessage(WEB ? 'Writing the UFO…' : 'Building with fontmake…');
  try {
    const src = toFontSource(state.model, shownInfo(), state.shown);
    const r = await api('/api/build', { method: 'POST', body: JSON.stringify({ name: postScriptName(src), ufo: writeUfo(src) }) });
    const body = await r.json();
    if (body.ok) {
      const built = (body.outputs as string[]).filter((p) => p.includes(postScriptName(src)));
      const failed = ((body.checks ?? []) as { path: string; ok: boolean; problems: string[] }[]).filter((c) => !c.ok);
      const checked = body.checks ? (failed.length ? `. Checks failed: ${failed.map((c) => `${c.path.split(/[\\/]/).pop()}: ${c.problems.join('; ')}`).join(' · ')}` : '. Install checks passed') : '';
      setMessage(`Built ${built.map((p) => p.split(/[\\/]/).pop()).join(', ')} in ${built[0]?.replace(/[\\/][^\\/]*$/, '')}, from the UFO beside it in exports${checked}`, failed.length > 0);
    }
    else setMessage(body.error ?? body.log ?? 'Build failed', !body.downloaded);
  } catch {
    setMessage('File server not running. Start the app with npm run dev.', true);
  } finally {
    buildButton.disabled = false;
  }
});

// Phase 9: the variable font, from the three masters.
const buildVariableButton = $<HTMLButtonElement>('build-variable');
buildVariableButton.addEventListener('click', async () => {
  buildVariableButton.disabled = true;
  setMessage(WEB ? 'Writing the designspace and its UFOs…' : 'Building the variable font with fontmake…');
  try {
    const { files, designspace, base } = writeDesignspace(state.project);
    const r = await api('/api/build-variable', { method: 'POST', body: JSON.stringify({ name: base, designspace, files }) });
    const body = await r.json();
    if (body.ok) {
      const failed = ((body.checks ?? []) as { path: string; ok: boolean; problems: string[] }[]).filter((c) => !c.ok);
      const checked = body.checks ? (failed.length ? `. Checks failed: ${failed.map((c) => c.problems.join('; ')).join(' · ')}` : '. Install checks passed') : '';
      setMessage(`Variable font built: ${(body.outputs as string[]).map((p) => p.split(/[\\/]/).pop()).join(', ')} in exports/release, Light to Bold, from ${designspace} in exports${checked}`, failed.length > 0);
    } else setMessage(body.error ?? body.log ?? 'Variable build failed', !body.downloaded);
  } catch {
    setMessage('File server not running. Start the app with npm run dev.', true);
  } finally {
    buildVariableButton.disabled = false;
  }
});

// ---------- start ----------

const savedMaster = recall('master');
if (savedMaster && (MASTERS as readonly string[]).includes(savedMaster)) state.master = savedMaster as MasterId;
showMasterButtons();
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
    resolve: (id: string) => createResolver(state.shown).get(id),
    canUndo: () => canUndo(history) || aidsPast.length > 0,
    canRedo: () => canRedo(history) || aidsFuture.length > 0,
    savedAll: () => saveTimer === undefined && aidsTimer === undefined && saving === 0,
    editor,
    aids: () => aids,
    referenceName: () => reference?.name ?? null,
    editorPoint: (key: string, name: string) => editor.pointOf(key, name),
    editorPointAt: (x: number, y: number) => editor.pointAt(x, y),
    /** True once the project folder has been read. */
    loaded: false,
  },
});
listSnapshots();
showHistory();
await loadProject();
(window as unknown as { sansBuilder: { loaded: boolean } }).sansBuilder.loaded = true;
proof.layout();
proof.schedule(performance.now());
