// The proof: real text set in the font itself (PLAN.md, "Workflow and interface").
//
// After an edit the current letters are compiled to an OTF in memory with opentype.js
// (overlaps removed by the boolean engine, as an export does), loaded through the
// FontFace API under a new family name, and swapped in. Builds never overlap: while
// one runs, further edits wait and the next build takes the newest model. The target
// is the proof showing an edit within 300 ms (phase 2, Done when).

import type { BooleanEngine } from '../core/boolean.ts';
import { toFontSource } from '../core/assemble.ts';
import { buildOtf } from '../core/otf.ts';
import { wordsFor } from '../core/words.ts';
import { fontInfoOf } from '../core/naming.ts';
import type { State } from './state.ts';
import type { FontSource } from '../core/font.ts';
import { MASTER_LABEL, locationOf } from '../core/masters.ts';
import { interpolateSources, masterSources } from '../core/variable.ts';

/** Waterfall sizes in points. The brief's size is added if it is not one of these. */
const SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 36, 48, 72];

/** First pause after an edit, so a burst of keystrokes or a scrub becomes one build. */
const SETTLE_MS = 40;

export interface ProofInfo {
  /** performance.now() of the edit the proof now shows. */
  forEdit: number;
  /** performance.now() when that proof became visible. */
  appliedAt: number;
  family: string;
  /** Time to compile and load the last build. */
  buildMs: number;
  /** The weight the proof is set at (phase 9), or null when it follows the master on screen. */
  weight: number | null;
}

export interface ProofElements {
  root: HTMLElement;
  text: HTMLTextAreaElement;
  waterfall: HTMLElement;
  size: HTMLInputElement;
  leading: HTMLInputElement;
  /** Phase 9: the weight slider and its label. */
  weight: HTMLInputElement;
  weightLabel: HTMLElement;
  toggle: HTMLButtonElement;
  status: HTMLElement;
}

interface Settings {
  size: number | null; // null follows the brief
  leading: number;
  open: boolean;
  /** Text typed by hand. Null means the generated word list. */
  text: string | null;
  /** Phase 9: a weight between the masters, or null to follow the master on screen. */
  weight: number | null;
}

/**
 * Words with accents, from the languages the Western set covers, mostly ones English
 * borrowed. The proof sets one now and then when every letter of it exists (phase 8).
 */
const ACCENTED_WORDS = [
  'café', 'naïve', 'façade', 'déjà', 'über', 'señor', 'crème', 'brûlée', 'Zürich', 'São', 'Ångström', 'smörgåsbord',
  'piñata', 'fiancée', 'rôle', 'coöperate', 'Øresund', 'Ærø', 'œuvre', 'Straße', 'jalapeño', 'Málaga', 'Île', 'Ça',
];

/**
 * A paragraph of words from the built-in list, in a fixed shuffled order. From phase 7,
 * when the capitals and figures exist, every few words starts with a capital, as a
 * sentence or a name would, and now and then a number stands among the words: the proof
 * shows capitals and figures beside the lowercase. From phase 8, when the punctuation
 * exists, the words run in sentences, with commas, a question now and then, a quoted
 * word and a dash, and every few words one with accents. Only glyphs that exist are used.
 */
export function proofText(letters: string[], count = 90): string {
  const have = new Set(letters);
  const list = wordsFor(letters);
  if (!list.length) return letters.join('');
  const out: string[] = [];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
  const figures = '0123456789'.split('').every((d) => have.has(d));
  const all = (w: string) => [...w].every((c) => have.has(c));
  const punctuation = all('.,?“”—');
  const accented = ACCENTED_WORDS.filter(all);
  // Sentences start with a capital once punctuation exists; before, every ninth word does.
  let start = true;
  for (let i = 0; i < count; i++) {
    let word: string;
    if (figures && i % 13 === 7) {
      // A year, a count or a page number.
      const n = next();
      word = String(i % 2 ? 1900 + (n % 130) : 2 + (n % 98));
    } else if (accented.length && i % 11 === 5) {
      word = accented[next() % accented.length];
    } else {
      word = list[next() % list.length];
    }
    const cap = word[0].toUpperCase() + word.slice(1);
    if (punctuation ? start : i % 9 === 0) word = all(cap) ? cap : word;
    start = false;
    if (punctuation) {
      if (i % 17 === 12) word = `“${word}”`;
      const end = i % 9 === 8 || i === count - 1;
      if (end) {
        word += i % 27 === 17 ? '?' : '.';
        start = true;
      } else if (i % 9 === 3) word += ',';
      else if (i % 23 === 14) word += ' —';
    }
    out.push(word);
  }
  return out.join(' ');
}

export function createProof(els: ProofElements, getState: () => State, getEngine: () => Promise<BooleanEngine>, store: { get(k: string): string | null; set(k: string, v: string): void }) {
  const info: ProofInfo = { forEdit: 0, appliedAt: 0, family: '', buildMs: 0, weight: null };
  /** The masters as fonts, kept while the project is the same, so moving the weight only interpolates. */
  let masters: { project: unknown; sources: ReturnType<typeof masterSources> } | null = null;
  let generation = 0;
  let current: FontFace | null = null;
  let building = false;
  let pendingEdit = 0;
  let timer: number | undefined;
  let lettersKey = '';

  const read = (): Settings => {
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(store.get('proof') ?? '{}');
    } catch {
      saved = {};
    }
    return {
      size: typeof saved.size === 'number' && saved.size > 0 ? saved.size : null,
      leading: typeof saved.leading === 'number' && saved.leading > 0 ? saved.leading : 1.35,
      open: saved.open !== false,
      text: typeof saved.text === 'string' ? saved.text : null,
      weight: typeof saved.weight === 'number' && saved.weight >= 1 && saved.weight <= 1000 ? saved.weight : null,
    };
  };
  const settings = read();
  const save = () => store.set('proof', JSON.stringify(settings));

  const size = () => settings.size ?? getState().project.brief.size;

  const layout = () => {
    showWeight();
    els.root.classList.toggle('collapsed', !settings.open);
    els.toggle.textContent = settings.open ? 'Hide' : 'Show';
    const pt = size();
    els.text.style.fontSize = `${pt}pt`;
    els.text.style.lineHeight = String(settings.leading);
    if (document.activeElement !== els.size) els.size.value = String(pt);
    if (document.activeElement !== els.leading) els.leading.value = settings.leading.toFixed(2);
    // Text: the hand-typed text, or words made of the letters that exist.
    const letters = [...getState().model.names];
    const key = letters.join('');
    if (settings.text === null && (key !== lettersKey || !els.text.value)) els.text.value = proofText(letters);
    lettersKey = key;
    const sample = (els.text.value.split(/\n/)[0] || '').slice(0, 80);
    const sizes = [...new Set([...SIZES, pt])].sort((a, b) => a - b);
    els.waterfall.textContent = '';
    for (const s of sizes) {
      const row = document.createElement('div');
      if (s === getState().project.brief.size) row.className = 'brief';
      const label = document.createElement('span');
      label.className = 'pt';
      label.textContent = String(s);
      const text = document.createElement('span');
      text.className = 'sample';
      text.textContent = sample;
      text.style.fontSize = `${s}pt`;
      text.style.fontFamily = els.text.style.fontFamily;
      row.append(label, text);
      els.waterfall.append(row);
    }
  };

  const apply = (family: string) => {
    els.text.style.fontFamily = `'${family}', var(--mono)`;
    for (const el of els.waterfall.querySelectorAll<HTMLElement>('.sample')) el.style.fontFamily = els.text.style.fontFamily;
  };

  const build = async () => {
    timer = undefined;
    building = true;
    const edit = pendingEdit;
    const t0 = performance.now();
    try {
      const engine = await getEngine();
      // With the project, so the proof font has the kerning (phase 8).
      const st = getState();
      // The master on screen, or (phase 9) the font at the chosen weight, interpolated
      // between the masters on either side as the variable font does it.
      const weight = settings.weight;
      let src: FontSource;
      if (weight === null) src = toFontSource(st.model, fontInfoOf(st.project), st.shown ?? st.project);
      else {
        if (!masters || masters.project !== st.project) masters = { project: st.project, sources: masterSources(st.project) };
        src = interpolateSources(masters.sources, weight);
      }
      const bytes = buildOtf(src, engine);
      const family = `Proof ${++generation}`;
      const face = new FontFace(family, bytes);
      await face.load();
      document.fonts.add(face);
      apply(family);
      if (current) document.fonts.delete(current);
      current = face;
      info.family = family;
      info.forEdit = edit;
      info.buildMs = performance.now() - t0;
      info.weight = weight;
      info.appliedAt = performance.now();
      els.status.textContent = `proof ${info.buildMs.toFixed(0)} ms`;
      els.status.classList.remove('error');
    } catch (e) {
      els.status.textContent = `proof failed: ${(e as Error).message}`;
    } finally {
      building = false;
      if (pendingEdit > edit) schedule(pendingEdit);
    }
  };

  /** Ask for a new proof covering an edit made at `editAt` (performance.now()). */
  const schedule = (editAt: number) => {
    pendingEdit = Math.max(pendingEdit, editAt);
    if (building || timer !== undefined) return;
    timer = window.setTimeout(() => void build(), SETTLE_MS);
  };

  // Phase 9: the weight slider. It follows the master on screen until moved; a
  // double-click puts it back to following.
  const showWeight = () => {
    const st = getState();
    const shownAt = locationOf(st.project, st.master);
    if (document.activeElement !== els.weight) els.weight.value = String(settings.weight ?? shownAt);
    els.weightLabel.textContent = settings.weight === null ? `${shownAt}, the ${MASTER_LABEL[st.master]}` : String(settings.weight);
  };
  els.weight.addEventListener('input', () => {
    const v = Number(els.weight.value);
    if (!Number.isFinite(v)) return;
    settings.weight = v;
    save();
    showWeight();
    schedule(performance.now());
  });
  els.weight.addEventListener('dblclick', () => {
    settings.weight = null;
    save();
    showWeight();
    schedule(performance.now());
  });

  els.toggle.addEventListener('click', () => {
    settings.open = !settings.open;
    save();
    layout();
  });
  const number = (input: HTMLInputElement, set: (v: number) => void) => {
    input.addEventListener('input', () => {
      const v = Number(input.value.trim().replace(',', '.'));
      if (Number.isFinite(v) && v > 0) {
        set(v);
        save();
        layout();
      }
    });
    input.addEventListener('blur', () => layout());
  };
  number(els.size, (v) => (settings.size = v === getState().project.brief.size ? null : v));
  number(els.leading, (v) => (settings.leading = v));
  els.text.addEventListener('input', () => {
    settings.text = els.text.value.trim() ? els.text.value : null;
    save();
    layout();
  });

  /**
   * The print proof (phase 6): one page set in the live font, for reading on paper. The
   * sheet is hidden on screen and is all that prints (style.css, @media print).
   */
  const fillPrint = (sheet: HTMLElement) => {
    const st = getState();
    const name = fontInfoOf(st.project);
    const family = els.text.style.fontFamily;
    const letters = st.model.letters.map((l) => l.name).sort();
    const text = els.text.value.trim() || proofText([...st.model.names]);
    const brief = st.project.brief;
    sheet.textContent = '';
    const add = (tag: string, cls: string, content: string, pt?: number) => {
      const el = document.createElement(tag);
      el.className = cls;
      el.textContent = content;
      if (pt) el.style.fontSize = `${pt}pt`;
      if (cls.includes('print-text')) {
        el.style.fontFamily = family;
        el.style.lineHeight = String(settings.leading);
      }
      sheet.append(el);
      return el;
    };
    const today = new Date().toISOString().slice(0, 10);
    add('div', 'print-head', `${name.family} ${name.style}  ·  version ${name.version}  ·  ${today}${brief.use ? `  ·  for ${brief.use}` : ''}  ·  read at ${brief.size} pt`);
    add('div', 'print-text print-alphabet', letters.join(''), 40);
    // Phase 7: the capitals and the figures, each on a line of its own.
    if (st.model.caps.length) add('div', 'print-text print-alphabet print-caps', st.model.caps.map((l) => l.name).sort().join(''), 32);
    if (st.model.figures.length) add('div', 'print-text print-alphabet print-figures', st.model.figures.map((l) => l.name).sort().join(''), 32);
    add('div', 'print-text print-words', 'hamburgefonstiv nnoonoon', 28);
    if (st.model.caps.length) add('div', 'print-text print-words', 'HAMBURGEFONSTIV HHOOHOOH Hamburg 1904', 24);
    // Phase 8: the punctuation and symbols, and the accented letters.
    const names = new Set(st.model.names);
    const symbols = [...'.,:;…!?¡¿\'"‘’“”‚„«»‹›()[]{}/\\|¦-–—_*†‡§¶@&#%‰+−±×÷=<>~^°©®™$€£¥¢ƒ¤'].filter((c) => names.has(c)).join('');
    if (symbols) add('div', 'print-text print-symbols', symbols, 24);
    const accents = st.model.names.filter((n) => [...n].length === 1 && n.normalize('NFD').length > 1).join('');
    if (accents) add('div', 'print-text print-accents', accents, 24);
    if (names.has('é')) add('div', 'print-text print-words', '«Ça, où?» Größe, Øresund, café — “Æsop’s œuvre”', 24);
    add('div', 'print-label', `${brief.size} pt, line spacing ${settings.leading.toFixed(2)}`);
    add('p', 'print-text print-body', text, brief.size);
    // Three smaller and larger sizes beside the brief's, a few lines each, so the page is one page.
    const sizes = [8, 9, 10, 11, 12].filter((x) => Math.abs(x - brief.size) > 0.25).slice(0, 3);
    const excerpt = text.slice(0, 260).replace(/\s+\S*$/, '');
    const cols = document.createElement('div');
    cols.className = 'print-columns';
    sheet.append(cols);
    for (const pt of sizes) {
      const col = document.createElement('div');
      const label = document.createElement('div');
      label.className = 'print-label';
      label.textContent = `${pt} pt`;
      const body = document.createElement('p');
      body.className = 'print-text';
      body.textContent = excerpt;
      body.style.fontSize = `${pt}pt`;
      body.style.fontFamily = family;
      body.style.lineHeight = String(settings.leading);
      col.append(label, body);
      cols.append(col);
    }
    const sample = text.split(/\s+/).slice(0, 8).join(' ');
    for (const pt of [14, 18, 24, 36]) {
      const row = add('div', 'print-text print-waterfall', sample, pt);
      row.dataset.pt = String(pt);
    }
  };

  layout();
  return { info, schedule, layout, fillPrint };
}
