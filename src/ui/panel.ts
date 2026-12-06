// The parameter panel, generated from the schema: Font, Traits, then the parts of the
// selected letter. Each row has a name, a number, the inherited value in grey, and a
// reset that shows when the value differs from what it inherits.
//
// A number can be typed, stepped with the arrow keys (Shift for ten steps), or
// scrubbed by dragging its name sideways.

import { type ParamDef, type PartType, SCHEMA, decimals } from '../core/schema.ts';
import { createResolver } from '../core/resolve.ts';
import { PART_INFO } from '../core/parts/index.ts';
import type { State } from './state.ts';

export interface PanelActions {
  set(id: string, value: number): void;
  reset(id: string): void;
}

interface Row {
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
  let built = '';

  const group = (title: string, about?: string) => {
    const el = document.createElement('div');
    el.className = 'group';
    el.textContent = title;
    if (about) {
      const span = document.createElement('span');
      span.className = 'about';
      span.textContent = about;
      el.append(span);
    }
    root.append(el);
  };

  const makeRow = (def: ParamDef): Row => {
    const el = document.createElement('div');
    el.className = 'row';
    el.dataset.id = def.id;
    const label = document.createElement('label');
    label.textContent = def.label;
    label.htmlFor = `p-${def.id}`;
    label.title = `${def.help}\n${UNIT[def.unit]}, usually ${def.soft[0]} to ${def.soft[1]}. Drag sideways to scrub.`;
    const input = document.createElement('input');
    input.id = `p-${def.id}`;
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
    root.append(el);
    const row: Row = { def, el, input, inherited, resetButton, value: 0 };

    const commit = (v: number) => {
      if (!Number.isFinite(v)) return;
      row.value = v;
      actions.set(def.id, v);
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
      label.setPointerCapture(e.pointerId);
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
      if (scrub && !scrub.moved) input.focus(); // a plain click on the name goes to the field
      scrub = null;
      if (label.hasPointerCapture(e.pointerId)) label.releasePointerCapture(e.pointerId);
    };
    label.addEventListener('pointerup', end);
    label.addEventListener('pointercancel', end);

    resetButton.addEventListener('click', () => actions.reset(def.id));
    return row;
  };

  /** Rebuild the rows when the selected letter or the Show setting changed. */
  const build = (state: State) => {
    const partTypes = state.model.byName[state.selected]?.partTypes ?? [];
    const key = `${state.selected}|${state.showAll}|${partTypes.join()}`;
    if (key === built) return;
    built = key;
    root.textContent = '';
    rows = [];
    const visible = (d: ParamDef) => state.showAll || d.defaultView;
    for (const g of ['Font', 'Traits'] as const) {
      const defs = SCHEMA.filter((d) => d.group === g && visible(d));
      if (!defs.length) continue;
      group(g);
      for (const d of defs) rows.push(makeRow(d));
    }
    for (const part of partTypes as PartType[]) {
      const defs = SCHEMA.filter((d) => d.part === part && visible(d));
      if (!defs.length) continue;
      const info = PART_INFO[part];
      group(`Part: ${part}`, `Designed on ${info.designedOn}. Inherited by ${info.inheritedBy}.`);
      for (const d of defs) rows.push(makeRow(d));
    }
    if (!state.showAll) {
      const hidden = SCHEMA.filter((d) => !d.defaultView && (d.group !== 'Part' || partTypes.includes(d.part!))).length;
      group(`${hidden} more with Show: all`);
    }
  };

  /** Bring every row up to date with the project. The field being typed in is left alone. */
  const refresh = (state: State) => {
    build(state);
    const r = createResolver(state.project);
    for (const row of rows) {
      const e = r.explain(row.def.id);
      row.value = e.shared;
      if (document.activeElement !== row.input) row.input.value = format(row.def, e.shared);
      row.inherited.textContent = format(row.def, e.inherited);
      row.inherited.title = row.def.formula ? `Inherits ${row.def.formula}` : 'Default';
      row.el.classList.toggle('changed', e.changed);
      row.resetButton.title = `Back to ${format(row.def, e.inherited)}`;
      row.resetButton.tabIndex = e.changed ? 0 : -1;
    }
  };

  return { refresh };
}
