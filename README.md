# CHart

A local web app for drawing sans serif typefaces from shared parts. See [PLAN.md](PLAN.md) for the full plan and [DECISIONS.md](DECISIONS.md) for choices made along the way.

Current state: **phase 5 complete.** The full lowercase, a to z, is built from recipes of shared parts (stem, arch, round, crossbar, bowl, hook, diagonal, dot, spine) and spaced by the area engine. A new font can start from a grotesque, humanist or geometric preset, or blank. The a, l and t each have a second construction, chosen per letter. Every node and handle of a part can be dragged: a plain drag edits the part, so every letter using it follows, and Alt-drag edits one letter. Undo and redo cover every change, with no limit, and are saved with the project. Snapshots can be flipped against the current state with B. A proof below the editor sets real text in the live font.

## Setup

Needs Node 22.12 or newer and Python 3.10 or newer.

```sh
npm install
npm run setup:fontmake   # creates .venv with fontmake, for release builds and font checks
```

## Use

```sh
npm run dev
```

Open http://127.0.0.1:5173.

| Region | Shows | You do |
| --- | --- | --- |
| Parameters | Font, Traits, the parts of the selected letter, Spacing, the Letter group (the letter's construction, if it has a choice, and the offsets it carries), then its two sides. Each row has the value, what it inherits in grey, and a reset when the two differ | Type a number. Arrow keys step it, Shift steps by ten. Drag a name sideways to scrub. Hover a name for what it controls. Edit: all letters / Edit: m only sets whether typing changes the shared value or the selected letter's own |
| Editor | The selected letter with metric lines, nodes and handles, and its sidebearings. Edited nodes are orange, nodes set by a cut are hollow, and a ring marks an edit made when the part was much larger or smaller. The status line names what is under the cursor and measures it | Drag a node or handle to edit the part, so every letter using it follows. Alt-drag to edit this letter only. Double-click a node to remove its edit (Alt: the letter's edit) |
| Word strip | The text in the field, drawn from the current letters. Letters that do not exist yet keep their place | Type test words. Click a letter to select it. Hover the white beside a letter to see its side. Drag it to change the side class, Alt-drag to change this letter only, double-click to reset (Alt+double-click for the letter's own offset). Control fills the field with `nnxnn ooxoo` for the selected letter |
| Rhythm strip | A slice at half the x-height (stems and gaps as bars), and the white between each pair of letters against the ideal line. Orange means a gap is off by more than the tolerance | Look. R hides it |
| Word line | Real words made only of the letters that exist | Click a letter to select it |
| Letters | Every letter that exists, in build order. A dark border marks the letters the last edit changed, an orange name a letter that carries its own offsets | Click to select |
| Proof | A paragraph and a waterfall from 8 to 72 pt, set in the live font | Edit the text. Change the size (defaults to the brief's size) and the line spacing. Hide or show it |

| Control | Does |
| --- | --- |
| New from… | Starts a new font from a preset (grotesque, humanist, geometric) or blank. Presets write the starting offsets (m, r, u narrower than the n, c narrower than the o, a shorter t, a longer g tail) as letter offsets you can change or remove. One step of undo |
| Construction | In the Letter group of a, l and t: single- or double-storey a, plain or tailed l, hooked or straight t |
| Undo / Redo | Every change, with no limit. Cmd+Z and Shift+Cmd+Z (Ctrl+Z and Ctrl+Y elsewhere). A drag or a scrub is one step. Saved with the project as `history.json` |
| Snapshot | Saves the current state to `snapshots/`. The list next to it chooses which snapshot B compares against |
| B | Flips between the current state and the chosen snapshot (the latest by default), proof included |
| M | Mirrors the selected letter to expose asymmetry |
| Edit: all letters / m only | What typing changes: every letter that shares the value, or the selected letter only (stored as an offset) |
| Show: default / all | The thirteen main parameters, or every parameter the selected letter reads |
| W | White shapes: counters and side spaces filled, letters empty. White the spacing engine does not count (deeper than the depth) is grey |
| O | Overlay: related letters (n h u, o c e, b d p q, i l j, f t, v w y, x z k and more) as outlines on the selected one |
| Space | Filled letters, no nodes |
| G | Metric lines on or off |
| R | Rhythm strip on or off |
| Export OTF | Writes `projects/untitled/exports/SansBuilderTest-Regular.otf` from the current letters. Downloads it instead if the file server is not running. The family name inside the font stays "Sans Builder Test" until phase 6 sets font naming |
| Build release | Writes the UFO to `exports/` and compiles OTF and TTF with fontmake into `exports/release/` |
| Reset all | Every parameter, offset and hand edit back to its default. The button becomes Undo reset until the next change, and the undo key takes it back too |
| Theme | Cycles system, light and dark |

### Spacing

Each side's sidebearing is placed where the white beside the letter (within the zone, and no deeper than the depth) equals the target: the space ratio times the area of the n counter. Open the counters and the spacing opens with them. Raise the space ratio and every letter loosens evenly.

Sides built from the same part share one value (side classes, PLAN.md, "Linked sides"). The n's left side is shared with m r i j p, its right side with m h, the h's left with b k l, the i's right with l d q u, the o's left with c e, the d's left with q and the b's right with p. Other sides are measured on their own letter, and so is any letter that carries its own shape (letter offsets, hand edits on the letter, or another construction). Each side can carry a class offset and a letter offset on top of the automatic value. The Sides rows in the panel show the class value, with the automatic value in grey.

The project saves itself to `projects/untitled/project.json` a moment after each change and opens again on reload. The file holds only what differs from the defaults. Its undo history goes in `history.json` beside it, and snapshots in `snapshots/`.

When a value asks for a shape that cannot be drawn (a join above the top of the counter, a stroke thicker than the letter is tall), the generator holds it at the nearest shape that can, and the status line says what it held, in orange.

## Tests

```sh
npm test               # everything, about three minutes
UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts   # rewrite the stored outlines after an intended change
npm run typecheck
npm run spike:boolean  # reruns the boolean comparison and rewrites spikes/boolean/RESULTS.md
```

Tests that need fontmake skip with a message if `.venv` is missing. The browser tests (`tests/app*.test.ts` and the typing test) run only where Playwright is installed. To run them on this machine: `npm install -D playwright && npx playwright install chromium`.

## Layout

| Path | Contents |
| --- | --- |
| `src/core/schema.ts` | Every parameter: name, unit, level, default or formula, soft range. The panel and the tests are generated from it |
| `src/core/project.ts` | The project file: what is stored (values, offsets, hand edits), loading, saving |
| `src/core/history.ts` | Undo and redo: a list of whole projects, gestures as one step, saved as history.json |
| `src/core/resolve.ts` | Inherit-plus-offset resolution across the four levels |
| `src/core/parts/` | One generator per part (stem, arch, round, crossbar, bowl, hook, diagonal, dot, spine), each with a fixed list of named nodes, and `clip.ts`, which cuts the round for c and e and the arch for r |
| `src/core/recipes.ts` | Which parts make each letter, in build order, as data. Alternates. Overlay groups |
| `src/core/presets.ts` | The grotesque, humanist and geometric presets, and the starting offsets they write |
| `src/core/transform.ts` | Move, mirror and turn a part |
| `src/core/assemble.ts` | Reads the recipes: resolves each letter, runs the generators (cached), places and cuts parts, spaces the letters, builds the font source for export |
| `src/core/spacing.ts` | The area engine: scanning, side measures, n counter, side classes, gap tolerance |
| `src/core/words.ts` | Built-in word list, filtered to the letters that exist, and control strings |
| `src/core/` (rest) | Geometry, boolean engine, OTF and UFO writers, the phase 0 reference n. No DOM access anywhere in core |
| `src/ui/` | The interface: parameter panel, editor, word strip, rhythm strip, word line, letter list, proof |
| `server/` | Local file server and the fontmake runner |
| `scripts/` | fontmake setup, and `check_font.py` (fontTools and OTS checks on compiled fonts) |
| `spikes/boolean/` | Comparison of PathKit, CanvasKit and paper.js, with results |
| `tests/` | One file per check in the Done-when column, plus `part-checks.ts`, the soundness checks every generated shape has to pass. Phase 2: `spacing.test.ts` (engine rules), `spacing-even.test.ts` (nnoonoon at stem 40 to 200, and every pair of letters), `app-spacing.test.ts` (proof timing and the spacing interface), `words.test.ts`. Phase 3: `propagation.test.ts` (the Done-when checks), `transforms.test.ts`, `app-letters.test.ts`, and the resolution-order tests in `resolve.test.ts`. Phase 4: `refine.test.ts`, `history.test.ts`, `app-refine.test.ts`. Phase 5: `golden.test.ts` with its stored outlines in `tests/golden/`, `app-presets.test.ts`, and the bowl, hook, diagonal, dot and spine suites in `parts.test.ts` |
| `projects/` | Project folders. Exports are not tracked by git |
