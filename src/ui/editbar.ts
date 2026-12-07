// The bar above the editor (phase 10): the tool, what a drag edits, snapping, where the
// selection is, and the zoom. Text only, like everything else.

import { SKETCH_SIZE_RANGE } from '../core/aids.ts';
import type { EditScope } from '../core/editing.ts';
import type { Tool } from './editor.ts';

export interface BarEditor {
  tool(): Tool;
  setTool(t: Tool): void;
  scope(): EditScope;
  setScope(s: EditScope): void;
  snapping(): boolean;
  setSnapping(on: boolean): void;
  zoom(): number;
  zoomBy(factor: number): void;
  fit(): void;
  selectionInfo(): { x: number; y: number; w: number; h: number; count: number; label: string } | null;
  moveSelectionTo(to: { x?: number; y?: number }): boolean;
}

export interface BarActions {
  /** The letter in the editor. */
  letter(): string;
  sketchSize(): number;
  setSketchSize(size: number): void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => String(Math.round(n * 10) / 10);

export function createEditBar(editor: BarEditor, actions: BarActions) {
  const tools: Record<Tool, HTMLButtonElement> = { select: $('tool-select'), pencil: $('tool-pencil'), eraser: $('tool-eraser') };
  const scopes: Record<EditScope, HTMLButtonElement> = { letter: $('scope-letter'), part: $('scope-part') };
  const snapButton = $<HTMLButtonElement>('snap');
  const size = $<HTMLInputElement>('sketch-size'), sizeBox = $('sketch-size-box');
  const x = $<HTMLInputElement>('sel-x'), y = $<HTMLInputElement>('sel-y'), box = $('sel-size');
  const zoomLabel = $('zoom-label');

  const press = (b: HTMLButtonElement, on: () => void) => b.addEventListener('click', () => {
    on();
    b.blur(); // the next key belongs to the editor
  });
  for (const t of Object.keys(tools) as Tool[]) press(tools[t], () => editor.setTool(t));
  for (const s of Object.keys(scopes) as EditScope[]) press(scopes[s], () => editor.setScope(s));
  press(snapButton, () => editor.setSnapping(!editor.snapping()));
  press($<HTMLButtonElement>('zoom-in'), () => editor.zoomBy(1.25));
  press($<HTMLButtonElement>('zoom-out'), () => editor.zoomBy(0.8));
  press($<HTMLButtonElement>('zoom-fit'), () => editor.fit());

  /** A number field: Enter or leaving it applies, Escape gives up, arrows step by 1 (Shift: 10). */
  const field = (input: HTMLInputElement, apply: (v: number) => void, current: () => number | null) => {
    const commit = () => {
      const v = Number(input.value.replace(',', '.'));
      if (input.value.trim() !== '' && Number.isFinite(v) && current() !== null && Math.abs(v - current()!) > 1e-6) apply(v);
      refresh();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // the view keys stay out of the field
      if (e.key === 'Enter') {
        commit();
        input.select();
      } else if (e.key === 'Escape') {
        input.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const now = current();
        if (now === null) return;
        const typed = Number(input.value.replace(',', '.'));
        const from = input.value.trim() !== '' && Number.isFinite(typed) ? typed : now;
        apply(from + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
        refresh(true);
        input.select();
      }
    });
    input.addEventListener('change', commit);
    input.addEventListener('focus', () => input.select());
  };
  field(x, (v) => editor.moveSelectionTo({ x: v }), () => editor.selectionInfo()?.x ?? null);
  field(y, (v) => editor.moveSelectionTo({ y: v }), () => editor.selectionInfo()?.y ?? null);
  field(size, (v) => actions.setSketchSize(Math.min(SKETCH_SIZE_RANGE.max, Math.max(SKETCH_SIZE_RANGE.min, v))), () => actions.sketchSize());

  // The bar is refreshed with every redraw of the editor. It touches the page only where
  // something changed: a write here would make the next canvas measure the page again.
  const last = new Map<string, string>();
  const put = (key: string, value: string, write: () => void) => {
    if (last.get(key) === value) return;
    last.set(key, value);
    write();
  };

  /** Show what the editor is set to. A field being typed in is left alone unless `force`. */
  function refresh(force = false) {
    const tool = editor.tool(), scope = editor.scope();
    for (const t of Object.keys(tools) as Tool[]) put(`tool-${t}`, String(t === tool), () => tools[t].setAttribute('aria-pressed', String(t === tool)));
    for (const s of Object.keys(scopes) as EditScope[]) put(`scope-${s}`, String(s === scope), () => scopes[s].setAttribute('aria-pressed', String(s === scope)));
    put('letter', actions.letter(), () => (scopes.letter.textContent = `${actions.letter()} only`));
    put('snap', String(editor.snapping()), () => {
      snapButton.textContent = editor.snapping() ? 'Snap: on' : 'Snap: off';
      snapButton.setAttribute('aria-pressed', String(editor.snapping()));
    });
    put('size-box', String(tool === 'select'), () => (sizeBox.hidden = tool === 'select'));
    const set = (input: HTMLInputElement, text: string) => {
      if (document.activeElement === input && !force) return;
      if (input.value !== text) input.value = text;
    };
    set(size, fmt(actions.sketchSize()));
    const info = editor.selectionInfo();
    const off = !info || tool !== 'select';
    put('fields-off', String(off), () => (x.disabled = y.disabled = off));
    set(x, info ? fmt(info.x) : '');
    set(y, info ? fmt(info.y) : '');
    const boxText = info && (info.w > 0.05 || info.h > 0.05) ? `W ${fmt(info.w)}  H ${fmt(info.h)}` : '';
    put('box', boxText, () => (box.textContent = boxText));
    put('box-title', info ? info.label : '', () => (box.title = info ? info.label : ''));
    const zoom = `${Math.round(editor.zoom() * 100)}%`;
    put('zoom', zoom, () => (zoomLabel.textContent = zoom));
  }

  return { refresh };
}
