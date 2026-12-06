# Sans Typeface Builder

A local web app for drawing sans serif typefaces from shared parts. See [PLAN.md](PLAN.md) for the full plan and [DECISIONS.md](DECISIONS.md) for choices made along the way.

Current state: **phase 1 complete.** The n and the o are drawn from parameters. A stem, an arch and a round are generated from a schema of 23 parameters, resolved through four levels (font, traits, part, letter). Every change redraws the editor, the word strip and the letter list in the same frame.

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
| Parameters | Font, Traits, then the parts of the selected letter. Each row has the value, what it inherits in grey, and a reset when the two differ | Type a number. Arrow keys step it, Shift steps by ten. Drag a name sideways to scrub. Hover a name for what it controls |
| Editor | The selected letter with metric lines, nodes and handles. The status line names the part or node under the cursor and its measurements | Look. Dragging nodes arrives in phase 4 |
| Word strip | The text in the field, drawn from the current letters. Letters that do not exist yet keep their place | Type test words. Click a letter to select it |
| Letters | Every letter that exists | Click to select |

| Control | Does |
| --- | --- |
| Show: default / all | The ten main parameters, or every parameter the selected letter reads |
| W | White shapes: counters and side spaces filled, letters empty |
| Space | Filled letters, no nodes |
| G | Metric lines on or off |
| Export OTF | Writes `projects/untitled/exports/SansBuilderTest-Regular.otf` from the current letters. Downloads it instead if the file server is not running |
| Build release | Writes the UFO to `exports/` and compiles OTF and TTF with fontmake into `exports/release/` |
| Reset all | Every parameter back to its default. The button becomes Undo reset until the next change |
| Theme | Cycles system, light and dark |

The project saves itself to `projects/untitled/project.json` a moment after each change and opens again on reload. The file holds only what differs from the defaults.

When a value asks for a shape that cannot be drawn (a join above the top of the counter, a stroke thicker than the letter is tall), the generator holds it at the nearest shape that can, and the status line says what it held, in orange.

## Tests

```sh
npm test               # everything, about 30 seconds
npm run typecheck
npm run spike:boolean  # reruns the boolean comparison and rewrites spikes/boolean/RESULTS.md
```

Tests that need fontmake skip with a message if `.venv` is missing. The browser tests (`tests/app.test.ts` and the typing test) run only where Playwright is installed. To run them on this machine: `npm install -D playwright && npx playwright install chromium`.

## Layout

| Path | Contents |
| --- | --- |
| `src/core/schema.ts` | Every parameter: name, unit, level, default or formula, soft range. The panel and the tests are generated from it |
| `src/core/project.ts` | The project file: what is stored, loading, saving |
| `src/core/resolve.ts` | Inherit-plus-offset resolution across the four levels |
| `src/core/parts/` | One generator per part (stem, arch, round), each with a fixed list of named nodes |
| `src/core/assemble.ts` | Recipes for n and o, the rebuild pipeline, the part cache, the font source for export |
| `src/core/spacing.ts` | Provisional sidebearings. Replaced by the area engine in phase 2 |
| `src/core/` (rest) | Geometry, boolean engine, OTF and UFO writers, the phase 0 reference n. No DOM access anywhere in core |
| `src/ui/` | The interface: parameter panel, editor, word strip, letter list |
| `server/` | Local file server and the fontmake runner |
| `scripts/` | fontmake setup, and `check_font.py` (fontTools and OTS checks on compiled fonts) |
| `spikes/boolean/` | Comparison of PathKit, CanvasKit and paper.js, with results |
| `tests/` | One file per check in the Done-when column, plus `part-checks.ts`, the soundness checks every generated shape has to pass |
| `projects/` | Project folders. Exports are not tracked by git |
