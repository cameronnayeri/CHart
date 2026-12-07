// The parameter panel, generated from the schema: Font, Traits, the parts of the
// selected letter, then Spacing and the two sides of the selected letter. Each row has
// a name, a number, the inherited value in grey, and a reset that shows when the value
// differs from what it inherits.
//
// A number can be typed, stepped with the arrow keys (Shift for ten steps), or
// scrubbed by dragging its name sideways.

import { type ParamDef, type PartType, SCHEMA, decimals } from '../core/schema.ts';
import { createResolver } from '../core/resolve.ts';
import { PART_INFO } from '../core/parts/index.ts';
import { ALTERNATES } from '../core/recipes.ts';
import { type FontInfoKey, FONT_INFO_DEFAULTS, fontInfoOf, namingProblems } from '../core/naming.ts';
import type { Side } from '../core/spacing.ts';
import { type Letter, groupOf } from '../core/assemble.ts';
import type { State } from './state.ts';
import { type TraitRule, MASTER_DEFAULTS, MASTER_LABEL, TRAIT_IDS, opticalSizeOf, traitRuleOf } from '../core/masters.ts';

export interface PanelActions {
  /** Set a value in the current scope: the shared value, or the selected letter's. */
  set(id: string, value: number): void;
  /** Reset in the current scope: the shared value, or the selected letter's offset. */
  reset(id: string): void;
  /** Set or remove the selected letter's own value, whatever the scope (Letter group). */
  setLetter(id: string, value: number): void;
  resetLetter(id: string): void;
  /** Set a side's shared value (automatic plus class offset) by storing the class offset. */
  setSide(side: Side, value: number): void;
  /** Remove the class offset, or this letter's own offset. */
  resetSide(side: Side, scope: 'class' | 'letter'): void;
  /** Remove every hand edit on a part. */
  resetShape(part: PartType): void;
  /** Remove everything the selected letter carries: offsets, hand edits, spacing offsets. */
  resetWholeLetter(): void;
  /** Choose the selected letter's construction (an alternate recipe). */
  setRecipe(choice: string): void;
  /** Set a font name (phase 6). Empty goes back to the default. */
  setFontInfo(key: FontInfoKey, value: string): void;
  /** Set the brief: what the font is for, and at what size. */
  setBrief(brief: { use?: string; size?: number }): void;
  /** Set a trait's weight rule (phase 9). */
  setTraitRule(id: string, rule: TraitRule): void;
  /** Set the size the font is drawn for: the optical-size macro (phase 9). */
  setOpticalSize(size: number): void;
  /** A scrub starts and ends: one step of undo. */
  begin(): void;
  end(): void;
}

interface SideRow {
  side: Side;
  scope: 'class' | 'letter';
  el: HTMLDivElement;
  input: HTMLInputElement;
  inherited: HTMLSpanElement;
  resetButton: HTMLButtonElement;
}

/** A text row: a font name or the brief. Committed with Enter or on leaving the field. */
interface TextRow {
  id: string;
  input: HTMLInputElement;
  read: (state: State) => string;
}

interface Row {
  /** `main` rows follow the scope. `offset` rows (Letter group) always edit the letter. */
  kind: 'main' | 'offset';
  def: ParamDef;
  el: HTMLDivElement;
  input: HTMLInputElement;
  inherited: HTMLSpanElement;
  resetButton: HTMLButtonElement;
  value: number;
}

const format = (def: ParamDef, n: number) => {
  const text = n.toFixed(decimals(def));
  return Number(text) === 0 ? (0).toFixed(decimals(def)) : text; // never "-0"
};

const UNIT: Record<ParamDef['unit'], string> = { units: 'font units', ratio: 'ratio', degrees: 'degrees' };

export function createPanel(root: HTMLElement, actions: PanelActions) {
  let rows: Row[] = [];
  let sideRows: SideRow[] = [];
  let textRows: TextRow[] = [];
  let ruleButtons: { id: string; button: HTMLButtonElement }[] = [];
  let built = '';
  let namesAbout: HTMLSpanElement | null = null;

  const group = (title: string, about?: string, into: HTMLElement = root) => {
    const el = document.createElement('div');
    el.className = 'group';
    el.textContent = title;
    if (about) {
      const span = document.createElement('span');
      span.className = 'about';
      span.textContent = about;
      el.append(span);
    }
    into.append(el);
    return el;
  };

  /** A small text button at the end of a group heading. */
  const groupButton = (el: HTMLElement, text: string, title: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'group-action';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    el.prepend(b);
  };

  const makeRow = (def: ParamDef, kind: 'main' | 'offset' = 'main', into: HTMLElement = root): Row => {
    const el = document.createElement('div');
    el.className = kind === 'main' ? 'row' : 'offset-row';
    el.dataset.id = def.id;
    const id = `${kind === 'main' ? 'p' : 'l'}-${def.id}`;
    const label = document.createElement('label');
    label.textContent = kind === 'main' ? def.label : `${def.group === 'Part' ? `${def.part} ` : ''}${def.label.toLowerCase()}`;
    label.htmlFor = id;
    label.title = `${def.help}\n${UNIT[def.unit]}, usually ${def.soft[0]} to ${def.soft[1]}. Drag sideways to scrub.`;
    const input = document.createElement('input');
    input.id = id;
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.spellcheck = false;
    const inherited = document.createElement('span');
    inherited.className = 'inherited';
    const resetButton = document.createElement('button');
    resetButton.type = 'button';
    resetButton.className = 'reset';
    resetButton.textContent = 'reset';
    el.append(label, input, inherited, resetButton);
    into.append(el);
    const row: Row = { kind, def, el, input, inherited, resetButton, value: 0 };

    const commit = (v: number) => {
      if (!Number.isFinite(v)) return;
      row.value = v;
      if (kind === 'main') actions.set(def.id, v);
      else actions.setLetter(def.id, v);
    };

    input.addEventListener('input', () => {
      const text = input.value.trim().replace(',', '.');
      const v = text === '' || text === '-' || text === '.' ? NaN : Number(text);
      el.classList.toggle('invalid', !Number.isFinite(v));
      commit(v);
    });
    input.addEventListener('blur', () => {
      el.classList.remove('invalid');
      input.value = format(def, row.value);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const dir = e.key === 'ArrowUp' ? 1 : -1;
        const v = row.value + dir * def.step * (e.shiftKey ? 10 : 1);
        commit(v);
        input.value = format(def, v);
      } else if (e.key === 'Enter') {
        input.value = format(def, row.value);
        input.select();
      } else if (e.key === 'Escape') input.blur();
    });
    input.addEventListener('focus', () => input.select());

    // Scrub: one step for every 3 px of sideways movement, ten with Shift.
    let scrub: { x: number; from: number; moved: boolean } | null = null;
    label.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      scrub = { x: e.clientX, from: row.value, moved: false };
      scrubbing = true;
      label.setPointerCapture(e.pointerId);
      actions.begin();
      e.preventDefault();
    });
    label.addEventListener('pointermove', (e) => {
      if (!scrub) return;
      const steps = Math.trunc((e.clientX - scrub.x) / 3);
      if (steps === 0 && !scrub.moved) return;
      scrub.moved = true;
      const v = scrub.from + steps * def.step * (e.shiftKey ? 10 : 1);
      commit(v);
      input.value = format(def, v);
    });
    const end = (e: PointerEvent) => {
      scrubbing = false;
      if (scrub && !scrub.moved) input.focus(); // a plain click on the name goes to the field
      if (scrub) actions.end();
      scrub = null;
      later();
      if (label.hasPointerCapture(e.pointerId)) label.releasePointerCapture(e.pointerId);
    };
    label.addEventListener('pointerup', end);
    label.addEventListener('pointercancel', end);

    resetButton.addEventListener('click', () => (kind === 'main' ? actions.reset(def.id) : actions.resetLetter(def.id)));
    return row;
  };

  /**
   * One side of the selected letter. The class row shows the side's shared value
   * (automatic plus class offset) with the automatic value in grey: typing stores the
   * class offset. The letter row shows only this letter's own offset (from Alt-drag in
   * the word strip) and appears only when there is one.
   */
  const makeSideRow = (letter: Letter, side: Side, scope: 'class' | 'letter'): SideRow => {
    const info = letter.sides[side];
    const el = document.createElement('div');
    el.className = 'siderow';
    el.dataset.side = side;
    el.dataset.scope = scope;
    const label = document.createElement('label');
    const name = side === 'left' ? 'Left' : 'Right';
    label.textContent = scope === 'class' ? name : `${name}, ${letter.name} only`;
    label.title = scope === 'class'
      ? info.members.length > 1
        ? `Sidebearing shared by ${info.members.join(' ')}, measured on ${info.measuredOn}. Grey is the automatic value. Typing changes the whole class.`
        : `Sidebearing of this side, which no other letter shares. Grey is the automatic value.`
      : `This letter's own offset on top of the class. Set it with Alt-drag in the word strip.`;
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (scope === 'class') input.id = `s-${side}`;
    else input.readOnly = true;
    const inherited = document.createElement('span');
    inherited.className = 'inherited';
    const resetButton = document.createElement('button');
    resetButton.type = 'button';
    resetButton.className = 'reset';
    resetButton.textContent = 'reset';
    el.append(label, input, inherited, resetButton);
    root.append(el);
    if (scope === 'class') {
      input.addEventListener('input', () => {
        const v = Number(input.value.trim().replace(',', '.'));
        el.classList.toggle('invalid', !Number.isFinite(v) || input.value.trim() === '');
        if (Number.isFinite(v) && input.value.trim() !== '') actions.setSide(side, Math.round(v));
      });
      input.addEventListener('blur', () => el.classList.remove('invalid'));
      input.addEventListener('focus', () => input.select());
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const v = Number(input.value) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1);
        input.value = String(v);
        actions.setSide(side, v);
      });
    }
    resetButton.addEventListener('click', () => actions.resetSide(side, scope));
    return { side, scope, el, input, inherited, resetButton };
  };

  /**
   * Font names and the brief (phase 6). Typing is kept until Enter or until the field
   * is left, so a name is one step of undo; Escape puts the stored value back.
   */
  const makeTextRow = (id: string, label: string, title: string, read: (state: State) => string, commit: (v: string) => void, placeholder = ''): TextRow => {
    const el = document.createElement('div');
    el.className = 'text-row';
    const l = document.createElement('label');
    l.textContent = label;
    l.htmlFor = id;
    l.title = title;
    const input = document.createElement('input');
    input.id = id;
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = placeholder;
    let stored = '';
    input.addEventListener('focus', () => (stored = input.value));
    const done = () => {
      if (input.value !== stored) commit(input.value);
      stored = input.value;
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // view keys stay out of names
      if (e.key === 'Enter') done();
      else if (e.key === 'Escape') {
        input.value = stored;
        input.blur();
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'y')) {
        // Undo works here as in every other field: put the window's handler back in charge.
        input.blur();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }));
        e.preventDefault();
      }
    });
    input.addEventListener('blur', done);
    el.append(l, input);
    root.append(el);
    return { id, input, read };
  };

  const fontField = (key: FontInfoKey, label: string, title: string) =>
    makeTextRow(`font-${key}`, label, title, (st) => st.project.font?.[key] ?? '', (v) => actions.setFontInfo(key, v), FONT_INFO_DEFAULTS[key]);

  // The first step of an edit in letter scope stores a new offset, which adds a row to the
  // Letter group, and the rows are rebuilt. While a value is being scrubbed the rebuild
  // waits until the drag ends: rebuilding would remove the row under the pointer and end
  // the drag after one step. While a value is typed, the rows are rebuilt and the cursor
  // is put back in the same field, where it was.
  let scrubbing = false;
  let last: State | null = null;
  const later = () => setTimeout(() => {
    if (last && !scrubbing) refresh(last);
  }, 0);

  /** Rebuild the rows when the selected letter or the Show setting changed. */
  const build = (state: State) => {
    const letter = state.model.byName[state.selected];
    const partTypes = letter?.partTypes ?? [];
    // A letter-only row exists only for a shared side that carries its own offset.
    const own = (side: Side) => !!letter && letter.sides[side].members.length > 1 && letter.sides[side].letterOffset !== 0;
    const offsets = SCHEMA.filter((d) => state.project.letters[state.selected]?.offsets?.[d.id] !== undefined);
    const edits = JSON.stringify([Object.keys(state.project.letters[state.selected] ?? {}), Object.keys(state.project.letters[state.selected]?.nodes ?? {}).length, Object.keys(state.project.letters[state.selected]?.moves ?? {}).length, partTypes.map((t) => Object.keys(state.project.parts[t]?.nodes ?? {}).length)]);
    const recipe = state.project.letters[state.selected]?.recipe ?? '';
    const filter = state.filter.trim().toLowerCase();
    const key = `${state.master}|${state.selected}|${state.showAll}|${state.scope}|${partTypes.join()}|${own('left')}|${own('right')}|${offsets.map((d) => d.id).join()}|${edits}|${recipe}|${filter}`;
    if (key === built) return;
    if (scrubbing && rows.length) return;
    built = key;
    const active = document.activeElement instanceof HTMLInputElement && root.contains(document.activeElement) ? document.activeElement : null;
    const typing = active ? { id: active.id, value: active.value, from: active.selectionStart, to: active.selectionEnd } : null;
    if (typing) queueMicrotask(() => {
      const el = document.getElementById(typing.id);
      if (!(el instanceof HTMLInputElement) || el === document.activeElement) return;
      el.value = typing.value;
      el.focus();
      el.setSelectionRange(typing.from, typing.to);
    });
    const scroll = root.scrollTop;
    root.textContent = '';
    rows = [];
    sideRows = [];
    textRows = [];
    ruleButtons = [];
    namesAbout = null;
    if (filter) {
      // Filtering searches every parameter by name and id, whatever the letter reads
      // and whatever Show says.
      const match = SCHEMA.filter((d) => d.label.toLowerCase().includes(filter) || d.id.toLowerCase().includes(filter));
      for (const g of ['Font', 'Traits', 'Part', 'Spacing'] as const) {
        const defs = match.filter((d) => d.group === g);
        if (g === 'Part') {
          for (const part of [...new Set(defs.map((d) => d.part!))]) {
            group(`Part: ${part}`);
            for (const d of defs.filter((x) => x.part === part)) rows.push(makeRow(d));
          }
        } else if (defs.length && (g !== 'Spacing' || state.scope === 'all')) {
          group(g);
          for (const d of defs) rows.push(makeRow(d));
        }
      }
      if (!rows.length) group(`Nothing called "${state.filter.trim()}"`);
      root.scrollTop = 0;
      return;
    }
    // Names and the brief, first: what the font is called, what it is for, at what size.
    const names = group('Name and brief');
    namesAbout = document.createElement('span');
    namesAbout.className = 'about';
    names.append(namesAbout);
    textRows.push(fontField('family', 'Family', 'Family name, as font menus show it'));
    textRows.push(fontField('style', 'Style', 'Style name: Regular, Bold, Light, Text. Regular and Bold join the family in four-style menus; any other style is its own family there'));
    if (state.showAll) {
      textRows.push(fontField('version', 'Version', 'Version, with three digits after the point: 1.000'));
      textRows.push(fontField('designer', 'Designer', 'Written into the font\'s name table'));
      textRows.push(fontField('copyright', 'Copyright', 'Written into the font\'s name table'));
    }
    textRows.push(makeTextRow('brief-use', 'For', 'The brief: what the font is for', (st) => st.project.brief.use, (v) => actions.setBrief({ use: v }), 'what it is for'));
    textRows.push(makeTextRow('brief-size', 'At size', 'The brief: the size it will be read at, in points. The proof opens at this size', (st) => String(st.project.brief.size), (v) => {
      const n = Number(v.trim().replace(',', '.'));
      if (Number.isFinite(n) && n > 0) actions.setBrief({ size: n });
    }));
    // Phase 9: the optical-size macro. Setting it moves x-height, widths, spacing,
    // aperture and contrast together, from the size the values were drawn for.
    textRows.push(makeTextRow('optical-size', 'Drawn for', 'Optical size: the size in points the font is drawn for. Changing it moves x-height, counter widths, spacing, aperture and contrast together, larger and looser for small text, tighter for display. Changing it back undoes the move', (st) => String(opticalSizeOf(st.project)), (v) => {
      const n = Number(v.trim().replace(',', '.'));
      if (Number.isFinite(n) && n > 0) actions.setOpticalSize(n);
    }, '12'));
    const visible = (d: ParamDef) => state.showAll || d.defaultView;
    // The capitals' and figures' values have a group of their own (phase 7), shown for a
    // capital or a figure, or with Show all; they stay out of Font and Spacing.
    for (const g of ['Font', 'Traits'] as const) {
      const defs = SCHEMA.filter((d) => d.group === g && !d.caps && visible(d));
      if (!defs.length) continue;
      group(g);
      for (const d of defs) rows.push(makeRow(d));
    }
    // Phase 9: each trait's rule for how it changes with weight, shown with a Light or
    // Bold master on screen (where the rules apply) or with Show: all.
    if (state.master !== 'regular' || state.showAll) {
      group('Weight rules', `How each trait changes from the Regular to the Light and the Bold: consistent keeps its value, exaggerated moves it further from neutral as the weight moves away. ${state.master === 'regular' ? '' : `Showing the ${MASTER_LABEL[state.master]}.`}`);
      for (const id of TRAIT_IDS) {
        const el = document.createElement('div');
        el.className = 'rule-row';
        const label = document.createElement('span');
        label.textContent = SCHEMA.find((d) => d.id === id)!.label;
        const button = document.createElement('button');
        button.type = 'button';
        button.id = `rule-${id}`;
        button.className = 'rule';
        button.title = 'Switch between consistent and exaggerated';
        button.addEventListener('click', () => actions.setTraitRule(id, button.textContent === 'consistent' ? 'exaggerated' : 'consistent'));
        el.append(label, button);
        root.append(el);
        ruleButtons.push({ id, button });
      }
    }
    const capsShown = state.showAll || groupOf(state.selected) !== 'lower';
    if (capsShown) {
      // The cap spacing ratio is font-wide spacing, so like the Spacing group it is shown only with Edit set to all.
      const defs = SCHEMA.filter((d) => d.caps && (d.group !== 'Spacing' || state.scope === 'all'));
      group('Caps', 'Capitals and figures: their heights, stem weight against the lowercase, widths, bar height and spacing.');
      for (const d of defs) rows.push(makeRow(d));
    }
    for (const part of partTypes as PartType[]) {
      const defs = SCHEMA.filter((d) => d.part === part && visible(d));
      if (!defs.length) continue;
      const info = PART_INFO[part];
      const edits = Object.keys(state.project.parts[part]?.nodes ?? {}).length;
      const g = group(`Part: ${part}`, `Designed on ${info.designedOn}. Inherited by ${info.inheritedBy}.${edits ? ` ${edits} hand edit${edits > 1 ? 's' : ''}.` : ''}`);
      if (edits) groupButton(g, 'reset shape', `Remove the hand edits on the ${part}, in every letter`, () => actions.resetShape(part));
      for (const d of defs) rows.push(makeRow(d));
    }
    // Spacing values are font-wide (the engine measures sides by class), so they have
    // no letter scope. The sides of the selected letter are per letter already.
    const spacing = SCHEMA.filter((d) => d.group === 'Spacing' && !d.caps && visible(d));
    if (spacing.length && state.scope === 'all') {
      group('Spacing');
      for (const d of spacing) rows.push(makeRow(d));
    }
    if (letter) {
      // Letter: every offset this letter carries, editable here whatever the scope.
      const box = document.createElement('div');
      box.className = 'letter-group';
      root.append(box);
      const own = state.project.letters[letter.name];
      const nodeEdits = Object.keys(own?.nodes ?? {}).length;
      const moves = Object.keys(own?.moves ?? {}).length;
      const about = [
        offsets.length ? `Offsets ${letter.name} carries on top of what it inherits.` : `No offsets. Switch Edit to ${letter.name} only to give ${letter.name} its own values.`,
        nodeEdits ? `${nodeEdits} hand edit${nodeEdits > 1 ? 's' : ''} on ${letter.name} only.` : '',
        moves ? `${moves} shape${moves > 1 ? 's' : ''} moved in ${letter.name}.` : '',
      ].filter(Boolean).join(' ');
      const title = group(`Letter: ${letter.name}`, about, box);
      // The chosen construction is kept by reset letter, so the button shows only for edits.
      const carries = own && Object.keys(own).some((k) => k !== 'recipe');
      if (carries) groupButton(title, 'reset letter', `Remove the offsets, hand edits and spacing offsets ${letter.name} carries. Its construction stays`, () => actions.resetWholeLetter());
      const alt = ALTERNATES[letter.name];
      if (alt) {
        // Alternates (PLAN.md, "Alternates"): which construction this letter uses.
        const el = document.createElement('div');
        el.className = 'offset-row recipe-row';
        const label = document.createElement('label');
        label.textContent = 'construction';
        label.htmlFor = 'l-recipe';
        label.title = `Which recipe ${letter.name} is built from. The first is the default.`;
        const select = document.createElement('select');
        select.id = 'l-recipe';
        alt.names.forEach((name, i) => select.add(new Option(alt.labels[i], name)));
        select.value = own?.recipe ?? alt.names[0];
        select.addEventListener('change', () => actions.setRecipe(select.value));
        el.append(label, select);
        box.append(el);
      }
      for (const d of offsets) rows.push(makeRow(d, 'offset', box));
    }
    if (letter) {
      const cls = (side: Side) => {
        const i = letter.sides[side];
        return i.members.length > 1 ? `${i.classLabel} (${i.members.join(' ')})` : 'unique';
      };
      group(`Sides of ${letter.name}`, `Left: ${cls('left')}. Right: ${cls('right')}. Drag a side in the word strip, Alt-drag for ${letter.name} only.`);
      for (const side of ['left', 'right'] as const) {
        sideRows.push(makeSideRow(letter, side, 'class'));
        if (own(side)) sideRows.push(makeSideRow(letter, side, 'letter'));
      }
    }
    if (!state.showAll) {
      const hidden = SCHEMA.filter((d) => !d.defaultView && (d.group !== 'Part' || partTypes.includes(d.part!))).length;
      group(`${hidden} more with Show: all`);
    }
    root.scrollTop = scroll;
  };

  /** Bring every row up to date with the project. The field being typed in is left alone. */
  const refresh = (state: State) => {
    last = state;
    build(state);
    for (const t of textRows) if (document.activeElement !== t.input) t.input.value = t.read(state);
    if (namesAbout) {
      const problems = namingProblems(fontInfoOf(state.project));
      namesAbout.textContent = problems.join(' ');
      namesAbout.classList.toggle('warn', problems.length > 0);
    }
    for (const { id, button } of ruleButtons) {
      const rule = traitRuleOf(state.project, id);
      button.textContent = rule;
      button.classList.toggle('exaggerated', rule === 'exaggerated');
    }
    const font = createResolver(state.project);
    const own = createResolver(state.project, state.selected);
    // In a Light or Bold master, a value is compared with what the weight macro and the
    // trait rules give it (phase 9): that is the grey value, and a row is marked when the
    // master has its own.
    const ruled = state.ruled ? createResolver(state.ruled) : null;
    for (const row of rows) {
      // In letter scope (and in the Letter group) a row shows the letter's value, with
      // what the letter inherits in grey, and is marked when the letter carries an offset.
      const forLetter = row.kind === 'offset' || state.scope === 'letter';
      const e = (forLetter ? own : font).explain(row.def.id);
      const value = forLetter ? e.value : e.shared;
      let fromRules = !forLetter && ruled ? ruled.explain(row.def.id).shared : null;
      let changed = forLetter ? e.offsetChanged : fromRules !== null ? Math.abs(value - fromRules) > 1e-9 : e.changed;
      // A master's stem is the weight macro's input: grey is the default, the Regular's
      // stem times the master's ratio, and it is marked once set.
      if (fromRules !== null && row.def.id === 'weight.stem' && state.family && state.master !== 'regular') {
        const regular = createResolver(state.family).get('weight.stem');
        fromRules = Math.round(regular * MASTER_DEFAULTS[state.master].ratio);
        changed = state.family.masters?.[state.master]?.stem !== undefined;
      }
      const inherited = forLetter ? e.shared : fromRules ?? e.inherited;
      row.value = value;
      if (document.activeElement !== row.input) row.input.value = format(row.def, value);
      row.inherited.textContent = format(row.def, inherited);
      row.inherited.title = forLetter ? `What ${state.selected} inherits` : fromRules !== null ? `What the ${MASTER_LABEL[state.master]}'s weight and rules give` : row.def.formula ? `Inherits ${row.def.formula}` : 'Default';
      row.el.classList.toggle('changed', changed);
      row.resetButton.title = forLetter ? `Remove ${state.selected}'s offset: back to ${format(row.def, inherited)}` : `Back to ${format(row.def, inherited)}`;
      row.resetButton.tabIndex = changed ? 0 : -1;
    }
    const letter = state.model.byName[state.selected];
    for (const row of sideRows) {
      if (!letter) continue;
      const info = letter.sides[row.side];
      const value = row.side === 'left' ? letter.lsb : letter.rsb;
      if (row.scope === 'class') {
        // A shared side shows the class value (without this letter's own offset); a
        // unique side shows the letter's value, since its offset is the letter's.
        const shared = info.members.length > 1;
        const changed = shared ? info.classOffset !== 0 : info.letterOffset !== 0;
        if (document.activeElement !== row.input) row.input.value = String(Math.round(shared ? value - info.letterOffset : value));
        row.inherited.textContent = String(Math.round(value - info.letterOffset - info.classOffset));
        row.inherited.title = 'Automatic, from the area engine';
        row.el.classList.toggle('changed', changed);
        row.resetButton.title = 'Back to automatic';
        row.resetButton.tabIndex = changed ? 0 : -1;
      } else {
        row.input.value = info.letterOffset > 0 ? `+${info.letterOffset}` : String(info.letterOffset);
        row.inherited.textContent = '';
        row.el.classList.add('changed');
        row.resetButton.title = `Remove ${letter.name}'s own offset`;
        row.resetButton.tabIndex = 0;
      }
    }
  };

  return { refresh };
}
