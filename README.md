# CHart

A local web app for drawing sans serif typefaces from shared parts. See [PLAN.md](PLAN.md) for the full plan and [DECISIONS.md](DECISIONS.md) for choices made along the way.

Current state: **phase 7 complete: capitals and figures, with a review pass on the shapes of g s t z, B D P R S, c r k** (DECISIONS.md). The full lowercase, a to z, the capitals A to Z and the figures 0 to 9 are built from the same shared parts and spaced by the area engine, the capitals and figures in zones of their own. A new font can start from a grotesque, humanist or geometric preset, or blank. Every node and handle of a part can be dragged; a plain drag edits the part, Alt-drag one letter. Undo and redo cover every change and are saved with the project. Each font is a folder in `projects/`, opened from the header and saved as a copy with Save as. The font is named in the panel and exports as an installable OTF from the browser, or as a UFO plus OTF and TTF through fontmake, checked for what installers need. The proof sets real text in the live font, and prints a proof page.

## Setup

Needs Node 22.12 or newer and Python 3.10 or newer.

```sh
npm install
npm run setup:fontmake   # creates .venv with fontmake, for release builds and font checks; run again when requirements.txt changes
```

## Use

```sh
npm run dev
```

Open http://127.0.0.1:5173.

| Region | Shows | You do |
| --- | --- | --- |
| Parameters | Name and brief (family, style, what the font is for, the size it is read at), Font, Traits, Caps (cap and figure height, cap weight, cap and figure widths, cap bar height, cap spacing; shown for a capital or a figure, or with Show: all), the parts of the selected letter, Spacing, the Letter group (the letter's construction, if it has a choice, and the offsets it carries), then its two sides. Each row has the value, what it inherits in grey, and a reset when the two differ | Type a number. Arrow keys step it, Shift steps by ten. Drag a name sideways to scrub. Hover a name for what it controls. Edit: all letters / Edit: m only sets whether typing changes the shared value or the selected letter's own |
| Editor | The selected letter with metric lines, nodes and handles, and its sidebearings. Edited nodes are orange, nodes set by a cut are hollow, and a ring marks an edit made when the part was much larger or smaller. The status line names what is under the cursor and measures it | Drag a node or handle to edit the part, so every letter using it follows. Alt-drag to edit this letter only. Double-click a node to remove its edit (Alt: the letter's edit) |
| Word strip | The text in the field, drawn from the current letters. Letters that do not exist yet keep their place | Type test words. Click a letter to select it. Hover the white beside a letter to see its side. Drag it to change the side class, Alt-drag to change this letter only, double-click to reset (Alt+double-click for the letter's own offset). Control fills the field with `nnxnn ooxoo` for the selected letter, `HHxHH OOxOO` for a capital and `00x00 11x11` for a figure. Kerning: hold Shift and the join between two letters shows its kerning. Shift-drag it to kern the pair's groups, Shift-Alt-drag to kern these two glyphs only, Shift-double-click to remove the pair (Alt: the exception) |
| Rhythm strip | A slice at half the x-height (stems and gaps as bars), and the white between each pair of letters against the ideal line. Orange means a gap is off by more than the tolerance | Look. R hides it |
| Word line | Real words made only of the letters that exist | Click a letter to select it |
| Letters | Every glyph, in build order: a to z, the capitals, the figures, then the marks, punctuation and symbols, then the accented letters. Cells out of sight are drawn when they scroll into view. A dark border marks the letters the last edit changed, an orange name a letter that carries its own offsets | Click to select |
| Proof | A paragraph and a waterfall from 8 to 72 pt, set in the live font with its kerning: sentences with punctuation, numbers and accented words. The Weight slider sets it at any weight from Light to Bold, interpolated as the variable font does it; double-click it to follow the master on screen | Edit the text. Change the size (defaults to the brief's size) and the line spacing. Print a proof page. Hide or show it |

| Control | Does |
| --- | --- |
| Project menu | The open project folder. Choose another folder in `projects/` to open it. The last one opened opens next time |
| Save as | Type a folder name and press Enter: the open project, its history and snapshots are copied to a new folder, which opens |
| Filter | In the panel head: shows only the parameters whose name contains what you type, from every group. Escape clears it |
| New from… | Starts a new font from a preset (grotesque, humanist, geometric) or blank. Presets write the starting offsets (m, r, u narrower than the n, c narrower than the o, a shorter t) as letter offsets you can change or remove. One step of undo |
| Construction | In the Letter group of a, l and t: single- or double-storey a, plain or tailed l, hooked or straight t |
| Light / Regular / Bold | The master on screen. The Regular is the project's own values. The Light and Bold are made from it by the weight macro (their stem weight moves contrast, counter widths, spacing, the dot and the hooks with it) and the trait rules, plus whatever you change while they are shown, stored as theirs. In them, grey is what the rules give, and reset goes back to it |
| Weight rules | In the panel with a Light or Bold shown (or Show: all): for each trait, consistent (the same at every weight) or exaggerated (further from neutral in the Bold, nearer in the Light) |
| Drawn for | In Name and brief: the optical size. Setting it moves x-height, counter width, spacing, aperture and contrast together, from the size the values are drawn for; setting it back undoes it |
| Undo / Redo | Every change, with no limit. Cmd+Z and Shift+Cmd+Z (Ctrl+Z and Ctrl+Y elsewhere). A drag or a scrub is one step. Saved with the project as `history.json` |
| Snapshot | Saves the current state to `snapshots/`. The list next to it chooses which snapshot B compares against |
| B | Flips between the current state and the chosen snapshot (the latest by default), proof included |
| M | Mirrors the selected letter to expose asymmetry |
| Edit: all letters / m only | What typing changes: every letter that shares the value, or the selected letter only (stored as an offset) |
| Show: default / all | The thirteen main parameters, or every parameter the selected letter reads |
| W | White shapes: counters and side spaces filled, letters empty. White the spacing engine does not count (deeper than the depth) is grey |
| O | Overlay: related letters (n h u, o c e, b d p q, i l j, f t, v w y, x z k, H I L E F, O C G Q, P B R, 6 9 and more) as outlines on the selected one |
| Space | Filled letters, no nodes |
| G | Metric lines on or off |
| R | Rhythm strip on or off |
| Export OTF | Writes `exports/<PostScript name>.otf` in the project folder, named from Name and brief (`Untitled-Regular.otf` until you name it). Downloads it instead if the file server is not running |
| Release | Writes the UFO of the master on screen to `exports/`, compiles OTF and TTF with fontmake into `exports/release/`, and checks them for what installers and font menus need. The status line says whether the checks passed |
| Variable | Writes the designspace and the Light, Regular and Bold UFOs to `exports/`, compiles a variable TTF (weight 300 to 700) with fontmake into `exports/release/`, and checks it |
| Print | In the Proof bar: one page set in the font, for reading on paper |
| Reset all | Every parameter, offset and hand edit back to its default (the names and the brief stay). The button becomes Undo reset until the next change, and the undo key takes it back too |
| Theme | Cycles system, light and dark |

### Spacing

Each side's sidebearing is placed where the white beside the letter (within the zone, and no deeper than the depth) equals the target: the space ratio times the area of the n counter. Open the counters and the spacing opens with them. Raise the space ratio and every letter loosens evenly.

Sides built from the same part share one value (side classes, PLAN.md, "Linked sides"). The n's left side is shared with m r i j p, its right side with m h, the h's left with b k l, the i's right with l d q u, the o's left with c e, the d's left with q and the b's right with p. For capitals, the H's left side is shared with B D E F I K L M N P R, its right with I M N, and the O's left with Q.

Punctuation and symbols are each spaced in their own height, from the bottom of their ink to the top, with the lowercase's white per unit of height times Punctuation spacing (1), more for small marks such as the period and comma, and never less than half a stem a side. Dashes have fixed widths (the en dash half an em, the em dash an em). Accented letters keep their base letter's spacing.

Kerning pairs are stored by group: the side classes above, or a letter with its accented forms where its side has no class. A pair of two glyphs is an exception and wins over the groups. The UFO gets groups and kerning, from which fontmake writes the kern feature; the live font and the proof get the same pairs.

Capitals are spaced in a zone from the baseline to the cap height, figures to the figure height. Their target keeps the lowercase's white per unit of height, times Cap spacing (1.15), so capitals sit a little looser. Other sides are measured on their own letter, and so is any letter that carries its own shape (letter offsets, hand edits on the letter, or another construction). Each side can carry a class offset and a letter offset on top of the automatic value. The Sides rows in the panel show the class value, with the automatic value in grey.

### Files

Each font is a folder in `projects/` (not tracked by git: they are your files):

| File | Holds |
| --- | --- |
| `project.json` | Everything about the font that differs from the defaults: names, brief, values, offsets, hand edits, constructions, spacing offsets, kerning. Saved a moment after each change, written whole so a crash cannot leave half a file |
| `history.json` | The undo history |
| `snapshots/` | Snapshots for the A/B flip |
| `exports/` | Exported OTF, the UFOs and the designspace, and `release/` with fontmake's OTF, TTF and variable TTF |

The file carries a version number. A file from an older version is brought up to date when it opens, and the first save keeps the old one as `project.v1.json`. A file from a newer version opens read-only. `PROJECT_DIR=projects/<name> npm run dev` opens a given folder.

When a value asks for a shape that cannot be drawn (a join above the top of the counter, a stroke thicker than the letter is tall), the generator holds it at the nearest shape that can, and the status line says what it held, in orange.

## Tests

```sh
npm test               # everything, about ten minutes with fontmake and Playwright
UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts tests/caps.test.ts tests/charset.test.ts   # rewrite the stored outlines after an intended change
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
| `src/core/recipes.ts` | Which parts make each lowercase letter, in build order, as data. Alternates. Overlay groups |
| `src/core/caps.ts` | The capitals and figures: a recipe per glyph, as a short function over a kit of placing calls that `assemble.ts` provides, their build order, glyph names and overlay groups |
| `src/core/symbols.ts` | Punctuation, symbols, marks and the extra letters (æ ø ß and others): a recipe per glyph over the capitals' kit (phase 8) |
| `src/core/charset.ts` | The character set (Basic Latin and Windows Western) and production glyph names |
| `src/core/accents.ts` | The marks, and which base and marks make each accented letter |
| `src/core/kerning.ts` | Kerning groups from the side classes, pair lookup, storage, and the UFO groups and kerning |
| `src/core/gpos.ts` | The GPOS kern table for the live font, and adding a table to a compiled font |
| `src/core/masters.ts` | The Light and Bold masters: the weight macro, the trait rules, a master's own values, the optical-size macro |
| `src/core/variable.ts` | The masters as fonts, their compatibility, interpolation between them, and the designspace |
| `src/core/naming.ts` | Font names: defaults, PostScript name, the four-style menu model, problems an installer would have |
| `src/core/migrate.ts` | Reads a project file of any version: one migration per version step |
| `src/core/presets.ts` | The grotesque, humanist and geometric presets, and the starting offsets they write |
| `src/core/transform.ts` | Move, mirror and turn a part |
| `src/core/assemble.ts` | Reads the recipes: resolves each letter, runs the generators (cached), places and cuts parts, spaces the letters, builds the font source for export |
| `src/core/spacing.ts` | The area engine: scanning, side measures, n counter, side classes, gap tolerance |
| `src/core/words.ts` | Built-in word list, filtered to the letters that exist, and control strings |
| `src/core/` (rest) | Geometry, boolean engine, OTF and UFO writers, the phase 0 reference n. No DOM access anywhere in core |
| `src/ui/` | The interface: parameter panel, editor, word strip, rhythm strip, word line, letter list, proof |
| `server/` | Local file server and the fontmake runner |
| `scripts/` | fontmake setup, and `check_font.py` (fontTools and OTS checks on compiled fonts, with the install checks) |
| `spikes/boolean/` | Comparison of PathKit, CanvasKit and paper.js, with results |
| `tests/` | One file per check in the Done-when column, plus `part-checks.ts`, the soundness checks every generated shape has to pass. Phase 2: `spacing.test.ts` (engine rules), `spacing-even.test.ts` (nnoonoon at stem 40 to 200, and every pair of letters), `app-spacing.test.ts` (proof timing and the spacing interface), `words.test.ts`. Phase 3: `propagation.test.ts` (the Done-when checks), `transforms.test.ts`, `app-letters.test.ts`, and the resolution-order tests in `resolve.test.ts`. Phase 4: `refine.test.ts`, `history.test.ts`, `app-refine.test.ts`. Phase 5: `golden.test.ts` with its stored outlines in `tests/golden/`, `app-presets.test.ts`, and the bowl, hook, diagonal, dot and spine suites in `parts.test.ts`. Phase 6: `files.test.ts` (versions, migration, naming, reopening), `projects-server.test.ts`, `release.test.ts` (UFO read back, fontmake fonts through the install checks), `app-files.test.ts`. Phase 7: `caps.test.ts` (with golden capitals and figures in `tests/golden/*-caps.json`), the capital and figure pairs in `spacing-even.test.ts`, `app-caps.test.ts`. The review after phase 7: `shapes.test.ts` (the constructions of the redrawn letters). Phase 8: `charset.test.ts` (with golden glyphs in `tests/golden/*-phase8.json`), `kerning.test.ts`, `app-kerning.test.ts`. Phase 9: `masters.test.ts` (masters, macros, rules, compatibility, kinks), `variable.test.ts` (designspace, fontTools' interpolation check, the variable TTF from fontmake), `app-masters.test.ts` |
| `projects/` | Project folders, one per font. Not tracked by git |
