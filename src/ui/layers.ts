// The layer list beside the editor (phase 10). Each part of the selected letter is a
// layer: the last one drawn is on top, as in the editor. A row selects its part (Shift
// adds), locks it so the pointer passes through it, or hides it while working. The
// sketch and the reference font have rows of their own above the parts.
//
// Locking and hiding are working settings, kept in editor.json: a hidden part is still
// in the letter, in the word strip, the proof and every export.

import type { PartInstance } from '../core/assemble.ts';
import { ACCENTED } from '../core/accents.ts';
import { type Aids, type ReferenceFit, isHidden, isLocked, sketchOf } from '../core/aids.ts';
import type { State } from './state.ts';

export interface LayerActions {
  aids(): Aids;
  /** Lock or hide a part of the selected letter. */
  setFlag(key: string, flag: 'locked' | 'hidden', on: boolean): void;
  selectedParts(): Set<string>;
  select(key: string, add: boolean): void;
  hover(key: string | null): void;
  showSketch(on: boolean): void;
  clearSketch(): void;
  /** Choose a font file to show behind the letter. */
  loadReference(): void;
  showReference(on: boolean): void;
  fitReference(fit: ReferenceFit): void;
  removeReference(): void;
  /** Why the reference cannot be shown, when it cannot. */
  referenceNote(): string;
}

const FIT_LABEL: Record<ReferenceFit, string> = { x: 'x-height', cap: 'cap height', em: 'em' };
const FIT_NEXT: Record<ReferenceFit, ReferenceFit> = { x: 'cap', cap: 'em', em: 'x' };

export function createLayers(root: HTMLElement, getState: () => State, actions: LayerActions) {
  let drawn = '';

  const button = (text: string, title: string, pressed: boolean | null, on: () => void, id?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = title;
    if (id) b.dataset.act = id;
    if (pressed !== null) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      on();
      // A key pressed next belongs to the editor, not to this button.
      b.blur();
    });
    return b;
  };

  const row = (cls: string, name: string, note: string) => {
    const r = document.createElement('div');
    r.className = `layer ${cls}`;
    const label = document.createElement('span');
    label.className = 'layer-name';
    label.textContent = name;
    r.append(label);
    if (note) {
      const n = document.createElement('span');
      n.className = 'layer-note muted';
      n.textContent = note;
      r.append(n);
    }
    const tools = document.createElement('span');
    tools.className = 'layer-tools';
    r.append(tools);
    return { r, tools };
  };

  const refresh = () => {
    const { model, selected } = getState();
    const letter = model.byName[selected];
    const aids = actions.aids();
    const picked = actions.selectedParts();
    const strokes = sketchOf(aids, selected).length;
    const composed = !!ACCENTED[selected];
    // Rebuilt only when what it shows changed: a drag redraws the editor on every move.
    const sig = JSON.stringify([
      selected, letter.parts.map((p: PartInstance) => [p.key, p.type, !!p.moved, Object.keys(p.edited).length]), aids.letters[selected]?.locked, aids.letters[selected]?.hidden,
      strokes, aids.sketch.show, aids.reference, actions.referenceNote(), [...picked].sort(),
    ]);
    if (sig === drawn) return;
    drawn = sig;
    root.textContent = '';

    const sketch = row('aid', 'Sketch', strokes ? `${strokes} stroke${strokes === 1 ? '' : 's'}` : 'empty');
    sketch.r.dataset.layer = 'sketch';
    sketch.tools.append(
      button(aids.sketch.show ? 'hide' : 'show', 'Show or hide the sketch layer. It is never part of the letter', !aids.sketch.show, () => actions.showSketch(!aids.sketch.show), 'hide'),
      ...(strokes ? [button('clear', `Remove the sketch on ${selected}. Undo brings it back`, null, () => actions.clearSketch(), 'clear')] : []),
    );
    root.append(sketch.r);

    const ref = aids.reference;
    const reference = row('aid', 'Reference', ref ? actions.referenceNote() || ref.name : 'no font');
    reference.r.dataset.layer = 'reference';
    if (ref) reference.r.title = ref.name;
    reference.tools.append(
      ...(ref ? [
        button(ref.show ? 'hide' : 'show', 'Show or hide the reference font behind the letter', !ref.show, () => actions.showReference(!ref.show), 'hide'),
        button(FIT_LABEL[ref.fit], 'How the reference is sized: so its x-height matches, so its cap height matches, or unit for unit. Click to change', null, () => actions.fitReference(FIT_NEXT[ref.fit]), 'fit'),
        button('remove', 'Stop showing this font. Its file stays in the project folder', null, () => actions.removeReference(), 'remove'),
      ] : []),
      button(ref ? 'change' : 'load', 'Choose a font file (OTF, TTF or WOFF) to show behind the letter. A copy is kept in the project folder', null, () => actions.loadReference(), 'load'),
    );
    root.append(reference.r);

    // The part drawn last is on top, so it is listed first.
    for (const part of [...letter.parts].reverse()) {
      const locked = isLocked(aids, selected, part.key), hidden = isHidden(aids, selected, part.key);
      const edits = Object.keys(part.edited).length;
      const note = [part.key === part.type ? '' : part.type, part.moved ? 'moved' : '', edits ? `${edits} edit${edits === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
      const { r, tools } = row('part', part.key, note);
      r.dataset.layer = part.key;
      r.classList.toggle('selected', picked.has(part.key));
      r.classList.toggle('locked', locked || composed);
      r.classList.toggle('hidden-layer', hidden);
      if (composed) r.title = `Part of ${ACCENTED[selected].base} or its mark: edit it there`;
      else {
        r.title = `Select the ${part.key} of ${selected}. Shift-click adds it to the selection`;
        r.addEventListener('click', (e) => actions.select(part.key, e.shiftKey));
        tools.append(
          button(locked ? 'locked' : 'lock', 'A locked layer cannot be selected or changed in the editor', locked, () => actions.setFlag(part.key, 'locked', !locked), 'lock'),
          button(hidden ? 'hidden' : 'hide', 'Hide this layer in the editor while working. It stays in the letter and in the font', hidden, () => actions.setFlag(part.key, 'hidden', !hidden), 'hide'),
        );
      }
      root.append(r);
    }
  };

  // The part of the row under the pointer lights up in the editor. Listened for on the
  // list itself: the rows are rebuilt under the pointer when one is clicked.
  root.addEventListener('pointermove', (e) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('.layer.part');
    actions.hover(r?.dataset.layer ?? null);
  });
  root.addEventListener('pointerleave', () => actions.hover(null));

  return { refresh };
}
