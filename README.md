# Sans Typeface Builder

A local web app for drawing sans serif typefaces from shared parts. See [PLAN.md](PLAN.md) for the full plan and [DECISIONS.md](DECISIONS.md) for choices made along the way.

Current state: **phase 2 complete.** The n and the o are drawn from parameters and spaced automatically. The area engine (a port of HT Letterspacer) sets every sidebearing from the white beside the letter, tied to the n counter by the space ratio. A proof below the editor sets real text in the live font, rebuilt within about 50 ms of each edit.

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
| Parameters | Font, Traits, the parts of the selected letter, Spacing, then the two sides of the selected letter. Each row has the value, what it inherits in grey, and a reset when the two differ | Type a number. Arrow keys step it, Shift steps by ten. Drag a name sideways to scrub. Hover a name for what it controls |
| Editor | The selected letter with metric lines, nodes and handles, and its sidebearings. The status line names the part or node under the cursor and its measurements | Look. Dragging nodes arrives in phase 4 |
| Word strip | The text in the field, drawn from the current letters. Letters that do not exist yet keep their place | Type test words. Click a letter to select it. Hover the white beside a letter to see its side. Drag it to change the side class, Alt-drag to change this letter only, double-click to reset (Alt+double-click for the letter's own offset). Control fills the field with `nnxnn ooxoo` for the selected letter |
| Rhythm strip | A slice at half the x-height (stems and gaps as bars), and the white between each pair of letters against the ideal line. Orange means a gap is off by more than the tolerance | Look. R hides it |
| Word line | Real words made only of the letters that exist | Click a letter to select it |
| Letters | Every letter that exists | Click to select |
| Proof | A paragraph and a waterfall from 8 to 72 pt, set in the live font | Edit the text. Change the size (defaults to the brief's size) and the line spacing. Hide or show it |

| Control | Does |
| --- | --- |
| Show: default / all | The eleven main parameters, or every parameter the selected letter reads |
| W | White shapes: counters and side spaces filled, letters empty. White the spacing engine does not count (deeper than the depth) is grey |
| Space | Filled letters, no nodes |
| G | Metric lines on or off |
| R | Rhythm strip on or off |
| Export OTF | Writes `projects/untitled/exports/SansBuilderTest-Regular.otf` from the current letters. Downloads it instead if the file server is not running |
| Build release | Writes the UFO to `exports/` and compiles OTF and TTF with fontmake into `exports/release/` |
| Reset all | Every parameter and every spacing offset back to its default. The button becomes Undo reset until the next change |
| Theme | Cycles system, light and dark |

### Spacing

Each side's sidebearing is placed where the white beside the letter (within the zone, and no deeper than the depth) equals the target: the space ratio times the area of the n counter. Open the counters and the spacing opens with them. Raise the space ratio and every letter loosens evenly.

Sides built from the same part share one value (side classes, PLAN.md, "Linked sides"). The n's left side is shared with m r i j p u, its right side with m h, and the o's sides with c e d q and b p. Each side can carry a class offset and a letter offset on top of the automatic value. The Sides rows in the panel show the class value, with the automatic value in grey.

The project saves itself to `projects/untitled/project.json` a moment after each change and opens again on reload. The file holds only what differs from the defaults.

When a value asks for a shape that cannot be drawn (a join above the top of the counter, a stroke thicker than the letter is tall), the generator holds it at the nearest shape that can, and the status line says what it held, in orange.

## Tests

```sh
npm test               # everything, about 45 seconds
npm run typecheck
npm run spike:boolean  # reruns the boolean comparison and rewrites spikes/boolean/RESULTS.md
```

Tests that need fontmake skip with a message if `.venv` is missing. The browser tests (`tests/app.test.ts`, `tests/app-spacing.test.ts` and the typing test) run only where Playwright is installed. To run them on this machine: `npm install -D playwright && npx playwright install chromium`.

## Layout

| Path | Contents |
| --- | --- |
| `src/core/schema.ts` | Every parameter: name, unit, level, default or formula, soft range. The panel and the tests are generated from it |
| `src/core/project.ts` | The project file: what is stored, loading, saving |
| `src/core/resolve.ts` | Inherit-plus-offset resolution across the four levels |
| `src/core/parts/` | One generator per part (stem, arch, round), each with a fixed list of named nodes |
| `src/core/assemble.ts` | Recipes for n and o, the rebuild pipeline, the part cache, the font source for export |
| `src/core/spacing.ts` | The area engine: scanning, side measures, n counter, side classes, gap tolerance |
| `src/core/words.ts` | Built-in word list, filtered to the letters that exist, and control strings |
| `src/core/` (rest) | Geometry, boolean engine, OTF and UFO writers, the phase 0 reference n. No DOM access anywhere in core |
| `src/ui/` | The interface: parameter panel, editor, word strip, rhythm strip, word line, letter list, proof |
| `server/` | Local file server and the fontmake runner |
| `scripts/` | fontmake setup, and `check_font.py` (fontTools and OTS checks on compiled fonts) |
| `spikes/boolean/` | Comparison of PathKit, CanvasKit and paper.js, with results |
| `tests/` | One file per check in the Done-when column, plus `part-checks.ts`, the soundness checks every generated shape has to pass. Phase 2: `spacing.test.ts` (engine rules), `spacing-even.test.ts` (nnoonoon at stem 40 to 200), `app-spacing.test.ts` (proof timing and the spacing interface), `words.test.ts` |
| `projects/` | Project folders. Exports are not tracked by git |
