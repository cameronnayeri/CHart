# Decisions

Choices made while building, newest last. Each entry says what was decided, why, and what would make us revisit it.

## Phase 0: foundations and spikes (6 Dec 2026)

### Boolean library: PathKit (Skia PathOps)

**Decision.** Overlap removal and area work use Skia PathOps compiled to WebAssembly, through the `pathkit-wasm` package (1.0.0). It lives in `src/core/boolean.ts` behind a two-method interface: `union(shape)` and `intersect(a, b)`.

**Test results.** All three candidates ran the same 18 cases in `spikes/boolean/` (full table in [RESULTS.md](spikes/boolean/RESULTS.md)). The cases cover overlapping and shared edges, a curve passing exactly through a corner, identical and near-identical circles 0.001 units apart, a 0.01 unit sliver, a 0.05 unit hairline, a self-crossing contour, an e whose crossbar splits the counter into two holes, ten stacked copies of the n, 40 random ellipses, and two intersections used by spacing.

| | PathKit | CanvasKit | paper.js |
| --- | --- | --- | --- |
| Cases passed | 18 of 18 | 18 of 18 | 18 of 18 |
| Union of the n | 0.06 ms | 0.05 ms | 0.46 ms |
| n intersected with a strip (the spacing primitive) | 0.04 ms | 0.05 ms | 0.18 ms |
| Union of 40 ellipses | 4.8 ms | 5.4 ms | 8.8 ms |
| Download | 350 KB | 7.3 MB | 304 KB |

Area error was at most 0.016% on every case for every engine, and all three left the same node count with no missing extremes on the n and the e. Correctness did not separate them.

**Why PathKit.**

- It is the same algorithm fontmake uses for release builds (`--overlaps-backend pathops` runs skia-pathops). The n compiled by opentype.js after PathKit and the n compiled by fontmake both measure 101,710.6 square units. The live font and the release font will not drift apart.
- It is 4 to 7 times faster than paper.js on glyph-sized operations. Spacing in phase 2 runs one intersection per side per letter on every edit, so this matters for the 16 ms budget.
- CanvasKit is the same engine plus a full renderer we do not need, at 20 times the size. Version 0.42 also ships `makeSimplified` without its public wrapper, so it needs a private call to work.

**Trade-offs accepted.**

- WebAssembly loads asynchronously, once, at startup.
- Skia works in 32-bit floats. At 1000 units per em that is about 0.0001 units of error, far below the whole-unit rounding fonts use.
- Every PathKit object has to be freed by hand. The engine does this inside each call, so nothing outside `boolean.ts` sees a PathKit object.
- `pathkit-wasm` was last published in April 2025. If it stops working, paper.js is the fallback: it passes the same tests, and swapping it in means changing one file.

**Results are tidied.** Skia returns collinear points and does not guarantee direction. `tidyShape` merges collinear points, drops zero-length segments, and orients outer contours counter-clockwise and holes clockwise (PostScript direction, as UFO and CFF expect).

### Variable fonts will compile through fontmake, not opentype.js

opentype.js 2.0.0 reads variable fonts but cannot write them. It writes CFF outlines only (no CFF2), and its `gvar` writer is a stub that logs "Writing of gvar tables is not yet supported." Phase 9 will export a designspace and compile the variable TTF with fontmake. The live proof can still show any point between masters by building a static instance in memory.

### Release builds: fontmake 3.12.2 in a project virtual environment

`npm run setup:fontmake` creates `.venv` from `requirements.txt` (fontmake 3.12.2, skia-pathops 0.9.2, opentype-sanitizer 9.2.0). The server looks for fontmake in `$FONTMAKE`, then `.venv`, then the system path. Builds run with `--overlaps-backend pathops` and write OTF and TTF to `exports/release/`.

The test build matched the opentype.js OTF exactly in advance, bounds and contour count. Filled area matched exactly for the OTF and within 0.04% for the TTF, which converts curves to quadratics. Both pass fontTools and OTS (the sanitizer browsers run on web fonts).

### The UFO keeps overlaps

The UFO stores the stem and arch as two overlapping contours, the way parts will be assembled. fontmake removes overlaps at compile time, and Glyphs or Fontra can still see and edit the separate parts. The in-memory OTF removes them with PathKit before writing, so it matches a release build.

### PostScript name is Family-Style

opentype.js defaults to `SansBuilderTestRegular`. The app sets `SansBuilderTest-Regular`, the convention macOS, Adobe apps and fontmake use, so every output shares one name. A test caught the mismatch.

### One command runs everything

The file server is a plain Node request handler (`server/api.ts`). `npm run dev` mounts it inside the Vite dev server, so the app and the server start together on `http://127.0.0.1:5173`. `npm run server` runs it alone for scripts. It listens on 127.0.0.1 only and refuses any path that leaves the project folder.

The project folder defaults to `projects/untitled`. Set `PROJECT_DIR` to use another.

### Main machine is macOS

This answers the first open question in the plan. The setup script uses the `python3` that ships with Xcode command line tools or comes from python.org or Homebrew. Windows testing of exported fonts stays in phase 6.

### TypeScript 6.0, not 7.0

TypeScript 7.0 (the native rewrite) is out, but 6.0.3 is the safer pairing with Vite 8 and Vitest 5 today. Revisit when phase 1 starts.

### Outline data in phase 0

A contour is a start point plus line and cubic segments, closed, counter-clockwise for outer shapes. Parts may overlap. Phase 1 will add named nodes and generators on top of this without changing it.

### Still to check by hand

- Install `exports/SansBuilderTest-Regular.otf` on the Mac and type `n` in TextEdit. The automated test loads the font in Chromium and checks that typed text lays out at the right width, which is the closest check available here.

## Phase 1: n and o from parameters (6 Dec 2026)

### Done-when results

| Check | Result |
| --- | --- |
| Every default-view parameter redraws n and o live | Yes, with two honest exceptions listed below. Checked in the core (`tests/letters.test.ts`) and on screen in Chromium (`tests/app.test.ts`) |
| Property tests pass on the three generators | Yes. Each input swept across its range and three range-widths past it, 3,000 random combinations inside the ranges and 3,000 up to two range-widths outside, per generator. A separate survey of 80,000 random shapes found none with a stroke under 1 unit |
| Rebuild stays under 16 ms | 0.08 ms for n and o with nothing cached, which is 1 ms at 26 letters. Rebuild plus redraw of every region measures 0.5 to 0.7 ms in Chromium |

The two exceptions: join depth and join thinning redraw the n and not the o, because an o has no join. Ascender and descender move the guides and the exported font metrics, because no letter reaches them yet.

### Ten parameters in the default view, not thirteen

The plan lists 13. Aperture and terminal angle have no letter to act on until e, c and r exist (phase 3), and spacing area belongs to the spacing engine (phase 2). A control that does nothing is worse than no control, so each one is added to the schema in the phase that gives it something to move. Adding one is a single schema entry.

### Two parameters the plan did not list

- **Curve weight** (Font, 1.06). The thickest part of a round stroke relative to the stem. Without it the o looks lighter than the n at the same nominal weight. It is the standard optical correction and belongs with the weight values.
- **Shoulder** (arch, 0.42). How far down the landing stem the curve starts, as a share of the x-height. It is the landing-side twin of join depth, and it is what makes an arch tight and square or long and round. Without it the shoulder was stuck at one roundness.

Both are behind Show: all.

### Tension: 0 is circular, the default is 0.15

Tension maps to the handle length of a quarter curve: 0 is 0.552 (a circle), 1 is 0.95 (a rounded rectangle). The default 0.15 gives 0.61, about where a neutral grotesque sits. The example project file in the plan shows 0.58, which on this scale would be nearly square. That file was illustrating the format, so the default does not follow it.

### How the inner edge is found

Parts are two edges, as the plan requires. The outer edge comes from the parameters. The inner edge is found from the outer one in two steps.

1. **Extremes.** An elliptical pen, stem weight wide and thin weight tall, is carried round the outer edge. Each inner extreme is the matching outer extreme moved inward by the pen. With an upright pen this is the plain result: side weight on the sides, thin weight at top and bottom. Stress angle rotates the pen, which moves the inner extremes off-axis and tilts the counter. A monoline has a round pen, so stress does nothing to it, which is correct.
2. **Between the extremes.** The inner handles are fitted so the stroke on the diagonal is as thick as the pen is wide in that direction. This is what **inside/outside agreement at 0** means here: the stroke runs evenly from the side weight to the thin weight. Positive agreement lengthens the inner handles (squarer counter, thinner diagonals, up to 45% of the stroke). Negative shortens them as far as a plain ellipse and no further.

A first version used the pen's contact point on the diagonals too. That is the true broad-nib model, and it gives pointed, lemon-shaped counters at any contrast below 1. It was replaced before anything else was built on it.

One consequence worth knowing when reviewing: at agreement 0 the counter of a squarish o is a little squarer than its outside. That is what an even stroke requires. If it reads wrong, negative agreement is the control.

### Stress reaches the arch as well as the round

The plan describes stress as a property of rounds. The landing side of an arch is a quarter of a round, and the same pen builds both, so the trait applies to both. An o with tilted stress next to an n with upright stress would not be one typeface.

### The arch is two ovals cut by the stem

On the branch side the outer and inner edges are each the top of an oval that the stem cuts off before it comes back down. **Join depth** is where the inner edge meets the stem's right edge. **Join thinning** sets the stroke's thickness there, measured across the stroke, which places the outer edge. A join deeper than the oval's middle arrives tangent to the stem, like the bowl of a b.

Three rules hold whatever the values:

- The outer edge never leaves the stem above the stem's top corner. Past that it is held, which thins the join.
- The inner join never rises above 94% of the way to the top of the counter. At the default weight that is a join depth of about 0.15, so the bottom of the soft range (0.05) is only reachable in light weights.
- Both edges continue a short way into the stem and are closed there, so the arch and the stem overlap with no sliver. Those two closing nodes are named (`outer.tail`, `inner.tail`) and marked hidden: they are never drawn or offered for editing.

### Generators hold a shape instead of failing

Fields accept any number, as the plan asks. A generator that cannot draw what was asked holds the nearest shape it can and returns a line saying what it held. The status line shows it in orange. The order of giving up is fixed: halve the stress angle (three times), then drop positive agreement, then use a plain curve, then a last-resort inner edge that is always inside the outer one. Inside the soft ranges the last resort is never reached.

Hard floors: strokes 2 units, counters 4 units, x-height 100 units. The tests require every stroke to measure at least 1 unit.

### Sidebearings are provisional

Each side gets a fixed share of the n counter width by the kind of shape on it: 0.25 for a stem, 0.235 under an arch, 0.14 for a round. The word space is 0.93 of the counter. This is one small file (`src/core/spacing.ts`) that phase 2 replaces with the area engine. It exists so the word strip and exported fonts have plausible advances now, and so they open and close with the counters from the first day. Do not judge spacing in phase 1.

### Letter offsets resolve, with no interface yet

The resolver handles all four levels and the tests cover the plan's worked example (the m keeps -70 when the n arch changes, and returns to the n when the offset is deleted). A letter may offset any parameter, including a trait, and the offset reaches that letter's part defaults only. The Letter group of the panel, and the marks for offsets, are phase 3.

### Project saving came early, in its simplest form

Phase 6 owns save, load, autosave and migrations. Phase 1 already writes `project.json` after each change and reads it on start, because reviewing by eye across reloads is not practical otherwise, and the server routes existed from phase 0. A file that fails to parse or holds unknown keys opens as far as it can. Migrations, snapshots and file naming stay in phase 6. Reset all has one level of undo until phase 4 brings undo proper.

### Live font proof moved to phase 2, as planned

Phase 0 set a line of text in the in-memory OTF. The word strip now draws straight from the outlines, in the same frame as the edit, and the plan puts the FontFace proof in phase 2. Export OTF and Build release still compile the current letters on demand, and the tests check both against fontTools, OTS and fontmake.

### TypeScript stays at 6.0.3

Phase 0 said to revisit this. Nothing in phase 1 needed 7.0 and the toolchain works, so it was left alone.

### For review by eye

The plan asks for a list of what looks wrong at the end of each phase. These are the things to look at first.

- **Bold.** At stem weight 200 with default contrast, three values are held (shoulder, join, thin strokes) and the shapes get blunt. Heavy weights want lower contrast, which is what the weight macro in phase 9 is for. Until then, lower Contrast by hand as weight goes up.
- **Tension 0.** The o is right. The n reads as a ramp unless Apex shift comes down toward 0 and Join depth goes up toward 0.4, at which point it is a clean geometric n. The default apex shift suits the default tension and not this end of the range.
- **Default n.** Apex shift 0.12 and Shoulder 0.42 were chosen against the o by eye in rendered tests. They are the two numbers most worth your opinion.
- **The notch.** The outer edge leaves the stem about 60 units below its top at the defaults. Join thinning moves it.

## Phase 2: spacing and live proof (6 Dec 2026)

### Review notes from phase 1

The session prompt's list of fixes still held its template placeholder, so there was nothing to fix before phase 2. Any notes from the phase 1 review are still open.

### Done-when results

| Check | Result |
| --- | --- |
| `nnoonoon` stays even from stem weight 40 to 200 with no manual spacing, measured as gap areas within a tolerance set in this phase | Yes. 17 weights, 40 to 200 in steps of 10. Every gap is within 1.5 units of the ideal gap. The worst is 0.92 units (stem 140) and the largest spread inside one word is 1.23 units (stem 110). `tests/spacing-even.test.ts` prints the full table |
| The proof updates within 300 ms of an edit | Yes. 44 to 51 ms after typing a value, 25 to 45 ms after the last step of a 40-step scrub, measured in Chromium (`tests/app-spacing.test.ts`). Each build compiles and loads the font in 3 to 6 ms. The rest is the 40 ms pause that merges a burst of edits into one build |

### The gap-area tolerance: 1.5 font units

**Decision.** A gap counts as even when its area, divided by the zone height, is within 1.5 font units of the ideal gap. The ideal gap is twice the target area: the space ratio times the n counter.

**Why 1.5.** It is the rounding budget, worked out before anything was measured. Sidebearings are whole units, so each side can be up to half a unit from its exact value, which is one unit per gap. A compiled font rounds every point to a whole unit, which can move an edge by up to half a unit more. At 1000 units per em, 1.5 units is 0.11 pt at 72 pt and 0.02 pt at 12 pt. A tighter tolerance would fail on rounding alone. A looser one would hide a real fault in the engine.

**How it is measured.** The test does not reuse the engine. At each weight it compiles the font the way the proof does (overlaps removed, points rounded), reads it back with opentype.js and sets `nnoonoon` by its advances. Then it measures every gap one font unit at a time, solving the curves exactly. It measures the n counter a second, independent way, with boolean operations. The engine scans flattened outlines with bands about 3 units tall, so the two methods share only the definition.

**What this does and does not prove.** It proves that the engine does what it claims in the real compiled font, at every weight, with nothing set by hand. It does not prove the spacing looks right, because the definition of "even" is HT Letterspacer's. That judgement is made by eye, and the word strip renders at stem weights 40, 84 and 200 are the first evidence (see "For review by eye").

The constant is `GAP_TOLERANCE` in `src/core/spacing.ts`. The rhythm strip also uses it: a gap further than this from the ideal is drawn in orange.

### The area engine

`src/core/spacing.ts` replaces the provisional rule. It ports the method from the HT Letterspacer tutorial, with these choices:

- **Zone.** Baseline to x-height, extended at both ends by Zone overshoot. Zone overshoot is in font units, as the plan's parameter table says, and it defaults to the font's overshoot.
- **Rows.** 160 bands across the zone (about 3.25 units each at the defaults), measured through their middles. A row never sits exactly on a zone edge, so a straight stem that fills the zone measures zero white, exactly.
- **Depth.** A share of the x-height, 0.15 by default, as in HT Letterspacer. Depth is measured from the outermost ink inside the zone, not anywhere in the letter.
- **Empty rows.** A row that misses the letter counts as white down to the depth. This covers the zone overshoot beside a flat-topped stem.
- **Nonzero rule.** Rows are scanned on the raw overlapping parts, so no boolean operation runs on the live path.
- **Target.** Space ratio × n counter area. HT Letterspacer's area parameter and its per-category factors are not used. One ratio tied to the counter is the plan's design, and categories arrive with capitals in phase 7.
- **Not ported.** HT Letterspacer's polygon clean-up steps (its diagonal clamp and closing of open counters) are left out. Depth already stops open shapes from soaking up space, and none of the phase 2 letters has an open counter. Revisit with c, r and the diagonals in phases 3 and 5.

**Sidebearings are whole units.** The engine computes exact values, then the model rounds the left sidebearing and the advance, as the font stores them. The live strip and the exported font are therefore the same font. The right sidebearing takes up the fraction of the letter width, which is not a whole number until the outline is rounded on export.

### The n counter is followed, not sliced

The first version took the white between the first two runs of ink on each row. At stem 40 the evenness test failed by 12 units. Near the top of the n, the notch where the arch leaves the stem is a separate white gap, and the engine had been counting it instead of the counter. The counter is now the widest enclosed white at half the x-height, followed up and down row by row while it stays connected. The notch is never counted. A test checks the counter against the boolean measurement at five weights (within 0.2%), and a notch case was added to the unit tests.

### Default space ratio: 0.32

Chosen so the n keeps the left sidebearing phase 1 gave it, a quarter of its counter width. At the defaults the n now has 69 and 58 and the o 37 on both sides. Phase 1's fixed shares gave 70, 66 and 39. The arch side came out tighter than the old rule guessed, because the shoulder already holds white. Space ratio is in the default view, as the plan asks, which makes eleven default parameters.

### Word space

`spacing.wordSpace`, in font units, defaults to 0.93 × counter width (260 at the defaults), the phase 1 rule. The plan says it starts as a ratio of the counter width and is editable. It is.

### Side classes and where offsets are stored

- The full table from the plan is in `SIDE_CLASSES` (all 26 letters), so phases 3 and 5 only add letters. The engine measures each class on its first member that exists. h is listed first in the ascender stem class, because it comes from the arch family and exists before b.
- **Letter offsets** go where the project file already had a place for them: `letters.n.spacing.left`.
- **Class offsets** go in a new key, `sideClasses: { "xstem-left": 6 }`. It is optional and absent when empty, so the file version stays 1 and older files open unchanged. No migration is needed. A unique side has no class to share, so its offset is stored on the letter.
- The `spacing` section now keeps only known parameters, like the other sections. Nothing had ever been written there before.
- Spacing parameters are font-wide. A letter offset on, say, the depth is stored but not read, because sides are measured per class and not per letter.

### Drag convention: plain drag moves the class (departs from the plan)

The plan says a sidebearing drag stores a letter offset, and a modifier key stores a class offset. That is the reverse of the plan's own rule for shapes: a plain drag edits the part and every letter that uses it, and Alt-drag edits this letter only. Two opposite rules in one app would be a trap. Spacing therefore follows the shape rule:

- Drag: the side class (every letter whose side is built from the same part).
- Alt-drag: this letter only.
- Double-click: removes the class offset. Alt+double-click removes the letter offset.
- Typing in the Sides rows of the panel sets the class value, as typing in any other row sets the shared value.

Dragging away from the letter opens the space and dragging towards it closes it, on either side.

### Hold: a letter is never narrower than its own ink

If the target becomes smaller than the white a letter already holds, the engine would give negative sidebearings that overlap the next letter. This only happens with a space ratio far below its range, or a counter near zero. Following the phase 1 rule for generators, the sidebearings are then held so that the advance is never narrower than the ink, and the status line reports it in orange. The soft-range property tests needed this hold, at the low end of the space ratio and at extreme stem weights.

### Rhythm strip

There are two rows under the word strip, lined up with it. R toggles them.

1. A slice through the text at half the x-height: stems and bowls as black bars, white between them. This is the plan's "stem and gap widths as alternating bars".
2. The white between each pair of letters as the engine counts it, as bars against a line at the ideal. A bar off the line by more than the tolerance turns orange, which shows a hand-set offset or a hold at a glance. The gap under the cursor in the word strip turns blue.

### Word line and control strings

`src/core/words.ts` holds about 880 everyday English words, written for this app. The line under the rhythm strip draws as many as fit, filtered to the letters that exist. With n and o that is "no", "on" and "noon". Control strings (`nnxnn ooxoo`) are in from this phase as a Control button beside the strip text. They are one line of code and help judge the selected letter's spacing.

### Live proof

- The proof compiles the current letters with opentype.js, after removing overlaps with PathKit, exactly as Export OTF does. It loads them through FontFace under a new family name each time (`Proof 1`, `Proof 2`, and so on) and deletes the old face.
- Builds never overlap. The first edit waits 40 ms, edits made during a build are covered by the next one, and every build takes the newest model.
- Proof size defaults to the brief's size (10 pt). Size, line spacing, the open or closed state and hand-typed text are remembered per browser. They are viewing settings and are not saved in the project.
- The default text is a fixed shuffle of the filtered word list. It updates when letters are added, unless you have typed your own text.
- A letter that does not exist yet falls back to the interface's monospace font.
- The waterfall shows sizes 8 to 72 pt. The brief's size is marked in blue.

### Phase 1 tests that changed, and why

None was deleted and none was loosened. The changes:

- `tests/schema.test.ts`, "shows ten parameters by default in phase 1" became "shows eleven parameters by default in phase 2". The plan puts the space ratio in the default view. The list is otherwise the same.
- `tests/schema.test.ts`, the level order now includes Spacing after Part. Spacing values are read after the letters are drawn.
- `tests/letters.test.ts`, the outline comparison now measures each letter's shape from its own ink, not from its origin. Spacing now ties every letter to the n counter, so a join-depth change moves the o sideways by a unit without changing its shape. The test still asserts exactly which shapes each parameter changes. Spacing effects are tested separately in `tests/spacing.test.ts`. The four spacing parameters were added to its effect table (they change no shapes). The cache test's last line was changed to use the same comparison.
- `tests/app.test.ts`, the per-parameter redraw test no longer hard-codes "join parameters do not redraw the o". Whether the o moves now depends on rounding (join depth +0.04 moves it by one unit, join thinning +0.04 does not). The test now asserts that the editor redraws exactly when the letter it shows changed in the model (shape, spacing or guides). Phase 1's check that every default-view parameter redraws the n stays, now also asserted against the model.

One app bug was found this way: the console hook the browser tests use was set only after the project had loaded. It is now set before.

### Performance

A rebuild of n and o with nothing cached takes 0.37 ms, which scales to 4.8 ms at 26 letters (phase 1: 1 ms). Scanning for spacing costs about 0.15 ms per letter and is not cached yet. That is well inside the 16 ms budget. If phase 5 needs the time, the measures can be cached against the part cache keys. A rebuild plus redraw of every region takes 1.1 to 1.6 ms in Chromium.

### Git

The folder was not a git repository. It now is. The first commit is phases 0 and 1 exactly as found, and the second is phase 2. Commits are authored as Claude. Change `user.name` and `user.email` in the repository if you want your own name on later ones.

### For review by eye

Renders of `nnoonoon noon on no` at stem weights 40, 84 and 200, normal and white view, are in `build/review/` (not tracked by git).

- **Rounds against straights.** At 84 the o has 37 a side and the n 69 and 58. In the renders `oo` reads a little tighter than `nn`. This is the depth (0.15) at work. Raising Depth toward 0.2 gives rounds more room.
- **Bold.** At stem 200 the o gets 16 a side and `oo` nearly touches. HT Letterspacer behaves the same way at heavy weights. Phase 1's held shapes at 200 (shoulder, join, thin strokes) also show here.
- **Light.** At stem 40 the spacing reads even and fairly open. That is the space ratio holding while the counter grows.
- **The space ratio default (0.32).** It was set to keep phase 1's n. It is the main number worth your opinion.
- **The drag convention.** Plain drag moves the class, Alt-drag moves the letter only. This departs from the plan (see above).
- **The rhythm strip.** Check whether the second row (gap areas against the ideal line) reads at a glance, or whether the slice alone is enough.
- **The white view (W).** The white the engine ignores, deeper than the depth, is shaded grey. Check that the grey is distinct enough from black in both themes.
- **Word space.** It is 260 at the defaults. Judge it in the proof paragraph.

## Phase 3: propagation and offsets (6 Dec 2026)

### Review notes from phase 2

None were given before this phase started. The phase 2 list under "For review by eye" is still open.

### Done-when results

| Check | Result |
| --- | --- |
| Widening the n arch updates h, m, r, u in the same frame | Yes. In the core, one rebuild gives every arch the new width (`tests/propagation.test.ts`). On screen, the letter cells of n h m r u have redrawn by the time the input event returns, with no waiting (`tests/app-letters.test.ts`) |
| The m keeps its offset | Yes. With -70 on the m, widening the n arch from 280 to 300 takes the m from 210 to 230. Tested in the core and through the panel |
| Removing the offset restores inheritance | Yes. The m's arches return to the shared width and the project holds no letter data. Tested in the core and through the Letter group's reset |
| Tests cover the resolution order | Yes. `tests/resolve.test.ts`, "resolution order": default or formula, then part adjustment, then letter offset; a letter offset on a level above reaching only that letter's formulas; reset removing only the offset |

### Recipes are data

`src/core/recipes.ts` lists each letter's steps: stem (to the x-height or the ascender), arch (leaving a stem or the landing stem of an earlier arch, optionally clipped), round (optionally clipped), crossbar (across a round). A recipe can instead be another letter turned over: `u: { from: 'n', transform: 'rotate180' }`. `assemble.ts` reads the steps. Every letter resolves its own values, so an offset on the m reaches only the m's parts.

The arch always leaves an x-height stem, even on the h, so the h arch is the n arch exactly (the same cached shape).

### The u is the n turned 180 degrees

As the plan says. Its left side is the n's landing curve turned over, not a straight stem. See the side-class change below.

### Clipping: c, e and r

`src/core/parts/clip.ts`. The part's own generator runs, then its edges are cut with a straight line, and the kept curves are split exactly (de Casteljau), so they stay monotone and nodes stay at extremes. Each clipped part has its own fixed node list (`ROUND_C_NODES`, `ROUND_E_NODES`, `ARCH_R_NODES`), and `nodeNames()` returns the right one.

- **Aperture** (new trait, default view, 0.4): the c and e terminals sit at aperture × 90 degrees round from the right, on the outer edge.
- **Terminal angle** (new trait, default view, 0 degrees): the cut's angle. 0 is level (grotesque). On the c and e the cut tilts toward the stroke's perpendicular as it rises, and an angle equal to aperture × 90 cuts square across (humanist). The plan's "degrees, or perpendicular" is therefore one number. A separate "perpendicular" switch would only matter once the aperture moves often, so it can wait for the treatments in phase 5.
- **Terminal reach** (new trait, Show: all, 0.3): how far the r's arm runs, from level with the top of the counter (0) down to the shoulder (1). It is measured against the inner edge, so a level cut always finds both edges. My first version measured it from the outer apex, and a level cut at the default missed the counter.
- **The e** is the round cut level under the crossbar and open at the aperture below. When the bar sits low enough that the cut falls below the bowl's widest point, the outer curve keeps the right extreme. To keep one node list either way, the e has a `side` node: the right extreme when the cut is below it, the midpoint of the curve from the cut to the top when the cut is above. Hand edits on `side` (phase 4) will jump if the bar crosses that point. Revisit in phase 4.
- **Holds.** A cut that cannot be made as asked is held and named in the status line, in this order: the aperture is held to where both edges reach (a tilted stress moves the inner extremes); a cut that would run through the stroke it ends is made square across; then the aperture is held at 45 degrees; and, as a last resort far outside any design, a narrow opening is cut at the right extremes. The r's last resort searches for the nearest clean cut. The property tests run 3000 random combinations inside the ranges and 3000 outside for each clipped part. No hold fires at the defaults.

### Crossbar arrived early

The plan puts the crossbar generator in phase 5, but the e needs it now. It is a plain rectangle (`crossbar.height` 0.56 of the x-height, `crossbar.weight` 1.0 × the thin stroke). Overhang and angled ends come with f and t.

### Starting offsets stay in phase 5 (as planned)

The plan's default offsets (m arches narrower than the n, r narrower, u slightly narrower, c narrower than o) are "starting offsets" written into a new font by the presets of phase 5. I first built them as a built-in level between part and letter. That broke the plan's own worked example: delete the m's -70 and it returns to the n, not to something narrower. It also hid offsets the user never set, so I removed it. Until phase 5, every letter takes its parts exactly. **The m and r are therefore as wide as their n arches.** Give them offsets by hand to judge the narrower versions.

### Letter offsets in the interface

- **Edit: all letters / Edit: m only.** A button at the top of the panel sets what typing changes: the shared value, or the selected letter's own. In letter scope every row shows the letter's value, with what it inherits in grey. A row is marked when the letter carries an offset, and reset removes the offset. Spacing parameters are font-wide, so they are hidden in letter scope. The plan described Alt-drag for this on nodes. A typed number has no drag, so the scope button does the same job for values.
- **Letter group.** Every offset the selected letter carries is listed here, editable and resettable in either scope.
- **Marks in the letter grid.** A dark border marks the letters the last edit changed, in shape or in spacing, by comparing each letter before and after. An orange letter name marks a letter that carries its own offsets. The selected letter keeps its blue border.
- **Overlay (O).** Related letters are drawn as orange outlines from the same origin: n h u, o c e, m n, r n, and later b d p q and i l.

### Side-class change: u is measured on itself (departs from the plan)

The plan puts u's left side in the x-height stem class with n m r i j p. The u here is the n turned over, so its left side is the n's landing curve, which holds about 11 units more white than a stem. Sharing the n's stem value left every gap before a u 11 units loose (found by measuring every pair, see below). The u's left side is now measured on the u. Its right side stays in the stem class with i l d q, because it is the n's straight stem turned over.

### A sidebearing bug from phase 2, fixed

Phase 2 placed each letter using the difference between its outermost ink inside the zone and its bounding box, but with the sign reversed. For n and o the two are the same, so nothing showed. The c and r have sharp terminal corners that the 3-unit rows can miss, which put up to 2.4 extra units after them. The engine now also takes the exact outermost point inside the zone from the nodes and curve extremes (`zoneExtremes`), and the placement uses the right sign.

### A new test: every pair of letters at the default weight

`tests/spacing-even.test.ts` now also measures all 64 pairs of the eight letters, the same independent way as the phase 2 check, against the same 1.5-unit tolerance. Every pair now passes. This test caught the u. The phase 2 evenness table is unchanged.

### Phase 1 and 2 tests that changed, and why

None was deleted and none was loosened.

- `tests/schema.test.ts`: the default view is now the plan's thirteen (the list adds aperture and terminal angle).
- `tests/project.test.ts`: the plan's example file keeps `aperture: 0.4` now that the parameter exists. The old comment said it would arrive "with the letters that use it".
- `tests/letters.test.ts`:
  - The new parameters are in the effect table; none changes the n or the o.
  - The cache test used to count three cached parts. There are now eight letters, so it checks by kind instead: a round change rebuilds the rounds of o, c and e and the bar across the e, and nothing else.
  - The OTF export now has every letter of the phase, n and o first.
- `tests/part-checks.ts`: node lists come from `nodeNames()`, so clipped parts are checked against their own lists. The full-round checks (a clockwise counter inside the outer edge) apply to unclipped rounds only. A straight part's thickness is its narrower extent, which the crossbar needs (for a stem it is still the weight).
- `tests/parts.test.ts`: the node-name check uses `nodeNames()`. New suites for the crossbar and the three clipped parts were added.
- `tests/app.test.ts`:
  - The grid now shows every letter, not two.
  - Show: all lists the parts the n reads (the crossbar is the e's).
  - The per-parameter test now runs over every letter, not just n and o. The word strip has to redraw exactly when its n or o changed, and every default-view parameter has to reach some letter. Aperture and terminal angle reach c, e and r, not n.
- `tests/app-spacing.test.ts`: the proof text and word line are checked against whatever letters exist, not only n and o. The x-height stem class no longer lists u.
- `tests/spacing.test.ts`: the same class change.

### Performance

A rebuild of all eight letters with nothing cached takes 1.5 ms, which scales to 4.8 ms at 26 letters. A rebuild plus redraw of every region in Chromium takes 1.8 ms (median). Telling which letters an edit changed compares every letter's outline before and after, which is cheap at eight letters. If it shows at 26 letters, compare cached part identities instead.

### For review by eye

Renders are in `build/review/` (not tracked by git): `letters-*.png` and `words-*.png` at stem weights 40, 84 and 200, the editor for e, c, r, m, u and h, the n overlay, and the whole app.

- **m and r widths.** Both are as wide as the n arch until the phase 5 starting offsets arrive. Try Edit: m only with arch width around 240, and r around 200.
- **c and e terminals.** The default is level cuts at aperture 0.4. Try terminal angle 36 (square across) and aperture 0.5 to 0.6 for a humanist feel.
- **The e bar.** It is at 0.56 of the x-height, as thick as the thin strokes. The opening under it, at the default aperture, is the number to judge.
- **The r arm.** Terminal reach 0.3 ends the arm level with a point a little below the top of the counter. The r's right side is spaced by area (4 units), so `rn` sits close; judge it in the proof.
- **u.** It is the n turned over, so its top-left is the n's flat stem foot and its bottom-right is the n's notch turned over. A real u usually has a spur and no notch. That is a recipe question for later.
- **Bold (200).** c and e keep their shapes but the openings get small. The phase 1 held shapes still show on the arches.

## Phase 4: hand refinement (6 Dec 2026)

### Review notes from phase 3

None were given before this phase started. Cameron asked for undo, which was already in this phase of the plan; it is built here. The phase 2 and 3 lists under "For review by eye" are still open.

### Done-when results

| Check | Result |
| --- | --- |
| A node dragged on the n arch moves h, m, r, u | Yes. In the core, the same node moves by the same share of the part in every letter that uses the arch; on the u it moves the other way, because the u is turned over (`tests/refine.test.ts`). On screen, a real drag in the editor redraws the cells of n h m r u and leaves o e c alone (`tests/app-refine.test.ts`) |
| Changing stem weight afterwards keeps the edit | Yes. At stem 40, 120 and 200 the node is still its share of the new part size away from where the generator puts it, in all five letters. Every letter stays sound from stem 40 to 200 with that edit |
| Alt-drag on m changes only m | Yes. Only the m changes, and only the arch it was made on (the m's second arch). It is stored on the letter as `arch2.inner.apex` |
| Undoing 200 steps returns a byte-identical project | Yes. In the core, after 200 random edits of every kind. On screen, 200 edits, then 200 presses of Cmd+Z (Ctrl+Z off macOS), and project.json on disk is byte for byte the file that was opened |

### How a hand edit is stored

As the plan says. A drag stores how far the node moved, as a share of the part's width (dx) and height (dy), never an absolute position.

- The part's frame is its size as generated, before any edit, so the frame does not change during a drag.
- A node carries its handles. A handle (`outer.apex.out`) can also move on its own.
- Plain drag stores the edit on the part (`parts.arch.nodes`), so every letter using the part follows. Alt-drag stores it on the letter, keyed by part instance (`letters.m.nodes["arch2.inner.apex"]`), so the m's two arches can differ. Both add up when both exist.
- Edits are applied to the generated part before it is cut or turned. So an edit to the round reaches c and e, an edit to the arch reaches the r, and the u gets the n's edits turned over.
- Each edit also stores the part's size when it was made (`w`, `h`). A node whose part is now more than 25% larger or smaller than that gets an orange ring, and the status line says "made at a very different size". This answers the plan's risk "Hand edits distort after large parameter changes" with the mark it proposed.

### What can be dragged

Every visible node of a part, and its handles. Not:

- **Hidden nodes**, which sit inside another part.
- **Nodes a cut made**: the terminals of c, e and r, and the e's `eye` and `side`. They come from aperture, terminal angle and reach. They are drawn hollow, and the status line says "set by the cut".
- **Handles of a cut part.** A cut splits curves, so a handle on the c is not the round's handle. The round's handles are edited on the o, and the c follows. The c's nodes that come from the round (top, left, bottom) can be dragged.

The plan keeps the node list fixed: no adding or removing nodes. That holds.

### Undo and redo

- **What it covers.** Every change to the project: values, letter offsets, spacing offsets, hand edits, resets, Reset all. There is no limit (tested to 5000 steps).
- **Gestures.** A drag in the editor, a drag in the word strip and a scrub of a value are one step each.
- **Keys.** Cmd+Z and Shift+Cmd+Z on a Mac (Ctrl+Z and Ctrl+Y elsewhere) work everywhere except the word strip's text and the proof text, which keep their own text undo. There are also Undo and Redo buttons in the header.
- **How it is stored.** The history is a list of whole projects. Every change already makes a new project and never alters the old one, so undo returns the very object that was there, which is why it is byte-identical.
- **Persistence.** The history is saved with the project as `history.json` in the project folder, a moment after each change, and picked up on reload if it ends on the project being opened. Each entry is a whole project, about 1 to 3 KB, so a long session could reach a few MB. If that becomes a problem, phase 6 can store differences instead.
- Reset all keeps its one-click Undo reset from phase 1, and it is also an ordinary step.

### The project file now writes keys in a fixed order

With hand edits, the order of keys in the file depended on the order of edits, so two equal projects could be saved as different bytes, and a saved history would not read back byte for byte. `serializeProject` now writes the top level in the old order and sorts keys below it. Existing files are rewritten in this order the next time they are saved. Nothing else changes, and the phase 1 save-and-load test still passes as it was.

New keys: `letters.<letter>.nodes`, and `w` and `h` on any node edit. Both are optional, so the file version stays 1 and older files open unchanged.

### Snapshots and the A/B flip

- **Snapshot** in the header saves the current state to `snapshots/<time>.json` as "Snapshot 1, 19:12" and so on. The plan allows no dialogs, so the name is automatic.
- The list next to it chooses which snapshot to compare against; the default is the latest.
- **B** puts that snapshot on screen in place of the current state, the proof included, and B again returns. Any edit made while a snapshot is showing returns to the current state first, so nothing is ever edited by mistake.
- There is no "restore a snapshot" yet. Restoring means replacing the project, which belongs with save and load in phase 6.

### Mirror (M) and the status line

- **M** flips the selected letter left to right inside its advance. Editing is off while mirrored, so a drag never runs backwards.
- **Status line.** Over a node it shows the node's name, position and edit state. Over a part it shows the part's measurements, as before, plus the width of the black or white run at the cursor's height. In the white it shows "white 280 at y 200", or the distance to the advance in the side spaces. This is the plan's "stem thickness, counter width, sidebearing".

### Reset

- A double-click on a node removes its part edit (Alt: its letter edit).
- A Part group shows how many hand edits the part has, with a "reset shape" button.
- The Letter group has a "reset letter" button that removes everything the letter carries: offsets, hand edits and spacing offsets.

### Small changes made along the way

- Clicking the editor leaves any field being typed in, so the view keys work straight away.
- The file server gained two read-only routes, for history and snapshots: `GET /api/files/<path>` reads a file in the project folder, and `GET /api/list/<folder>` lists one. Both refuse paths outside the project folder (tested).
- Cutting is now separate from generating (`cutC`, `cutE`, `cutR`), so a hand-edited round or arch can be cut. The generator-style `roundC`, `roundE` and `archR` stay for the property tests.

### Phase 1 to 3 tests that changed, and why

None was deleted and none was loosened. The only new expectation in an existing file is in `tests/server.test.ts`, which gained a test for the two new routes. Every other phase 1 to 3 test passes as it was.

### Performance

A rebuild of eight letters with nothing cached takes 1.8 ms, which scales to 5.8 ms at 26 letters. A rebuild plus redraw of every region in Chromium takes 1.8 ms. The proof shows an edit in about 50 ms.

### For review by eye

Renders are in `build/review/phase4-*.png`. They show the n apex pushed right with a longer outer handle, an Alt-drag on the m's second arch, and the same font at stem 160.

- **How a drag feels.** The edit follows the pointer at the editor's scale. Handles are small (5 px). Check whether they are easy enough to grab.
- **Edits at other weights.** The apex edit made at stem 84 still reads at 160 but gets stretched. That is what an edit stored as a share of the part does. The ring appears once the part changes by a quarter.
- **The u.** A plain drag on the u's arch edits the n's arch too, turned over, because it is the same part. Alt-drag keeps an edit on the u alone.
- **Snapshot names.** They are numbered and timed. Renaming one is a phase 6 job, with save and load.

## Phase 5: full lowercase and presets (6 Dec 2026)

### Review notes from phase 4, and Cameron's choices

No review notes came back from phase 4. Cameron settled three open questions from the plan before this phase:

- **The a.** Single-storey by default in every preset, double-storey as an option. Both are built.
- **A geometric preset**, if it was not too hard. It was a set of values like the other two, so it is in.
- **The name.** The app is called **CHart**, with that capitalisation: page title, header, README and the package name. The exported font's family name stays "Sans Builder Test" until phase 6, which owns font naming, and the browser console object stays `sansBuilder` because the tests use it.

### Done-when results

| Check | Result |
| --- | --- |
| a to z exists in both presets | Yes, in the blank font and in all three presets (`tests/golden.test.ts`, `tests/app-presets.test.ts`). No preset holds a value: none reports a limit |
| Golden tests are stored | Yes. `tests/golden/blank.json`, `grotesque.json`, `humanist.json`, `geometric.json` hold each letter's outline (to a hundredth of a unit), advance and left sidebearing. `UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts` rewrites them after an intended change |
| Your review: each preset reads as its genre at 12 pt and 72 pt | For you. Renders are in `build/review/phase5-*.png` (see the list at the end) |

Every pair of the 26 letters is spaced within the gap tolerance in the blank font and in each preset (676 pairs each, measured the independent way from phase 3). A full rebuild of 26 letters takes 4.4 ms (median, nothing cached), against the 16 ms budget.

### The new parts

Each has a fixed node list and a property suite in `tests/parts.test.ts`: every input swept across its range and three range-widths past it, 3000 random combinations inside the ranges and 3000 up to two range-widths outside, and non-numbers.

- **Bowl** (b, and by mirroring d p q a g). Two arches, the shoulder of the n, the lower one turned upside down. They meet at one node at the bowl's widest point, so the round side is smooth. Each has its own join, so top and bottom joins can differ. The side weight is the o's curve weight. Holds, in the order they apply: the two joins are kept from passing each other on the stem (together at most 85% of the height); the round side is never thinner than 6 units; a counter that has closed is laid flat as a one-unit sliver; and, far outside any design, the counter is narrowed toward the stem until the stroke is whole.
- **Hook** (j, f, t, g, the double-storey a and the tailed l). See the next section: the first version did not survive the renders.
- **Diagonal** (v w x y z k). A straight stroke with level ends. The v is two of them meeting at a point that thins (vertex thinning) and may overshoot the baseline. w is two v's side by side, x two crossing strokes, y a v with its right stroke run on to the descender, z two bars and a diagonal, k an arm off the stem and a leg off the arm.
- **Dot** (i, j). A circle by default; roundness takes it toward a square with soft corners. Sits a gap above the x-height, held under the ascender.
- **Spine** (s). See below: rebuilt after the renders.
- **Crossbar on a stem** (f, t). The phase 3 crossbar placed at the x-height on a stem.

### Hooks: rebuilt after looking at the renders

The first hook was the arch generator with a 2-unit leaving stem, cut like the r. The tests passed, but at 72 pt every hook was a flat foot: the r's cut ends the stroke just past the top of the counter, so the curl was 30 to 40 units tall, and the stem's corner stayed square because an arch's outer edge leaves its stem at the top. Tests do not judge how letters look; the renders did.

The hook now has its own generator (`src/core/parts/hook.ts`). In its frame it sits on top of a stem and curls right, like the f's. The outer edge leaves the stem's outer side at the hook's depth below the line and rounds over to a terminal; the inner edge leaves the stem's other side lower down, so the inside corner is round too. The terminal is cut level at terminal angle 0, at a height set by terminal reach. It keeps the r's node names, so editing, frames and the overlay treat both alike. Holds: the apex stroke stays inside the depth, the reach clears the stem, the apexes are kept where the outer curve stays above the inner one, and, far outside any design, the curl is shortened until the stroke is whole.

The hook's parameters changed meaning with it: depth is now the size of the outer corner (x-height × 0.24, was × 0.5), reach is how far the terminal runs past the stem's far side (counter width × 0.5, was × 0.6), and join is the inner corner's height as a share of the depth. A positive terminal angle lowers the inner end, so a hook's cut faces out and away from the line; the old construction held it at about 22 degrees.

The double-storey a's hook spans the bowl below it (`reach: 'bowl'` in its recipe), so its terminal ends over the bowl's round side.

### The s: rebuilt after looking at the renders

The first s was two cut rounds laid over each other. Where they overlapped, the cut end of each half stuck out of the other: a notch on each side of the spine, small at 12 pt and plain at 72.

The s is now one stroke with two edges (`src/core/parts/spine.ts`). One edge runs outside the upper bowl, along the bottom of the spine and inside the lower bowl; the other is the same construction turned 180 degrees. The spine crosses the middle at about 30 degrees and is the side weight thick across that slant. Balance sets how much taller the lower half is, slope pushes the halves apart sideways. Terminals are cut level when a level cut is short (no more than 1.4 times the square cut); otherwise square across the stroke, which is the normal shape at a closed aperture and not reported as a hold. The minimum stroke is 6 units. The s will want hand edits more than any letter, as the plan expects; see the review list.

### Recipes and alternates

`src/core/recipes.ts` holds all 26 letters as data, in the plan's build order. Recipes can now mirror their own steps: a, g and j are built with the stem on the left, like the b, and mirrored. d is the b mirrored and q the p mirrored.

Alternates built: **a** single-storey (default) or double-storey, **l** plain (default) or tailed, **t** hooked (default) or straight. The choice is stored as `letters.<letter>.recipe`, and the default choice is stored as nothing. It shows in the Letter group as "construction". Reset letter keeps it: it is a choice, not an edit.

Not built: **y with a hooked tail** and **u with a spur**. The y's straight tail and the u as the n turned over are the defaults the plan names, and each alternate needs its own placement work. Both stay on the list for later.

### Presets and starting offsets

`src/core/presets.ts` holds three presets as values, and "New from…" in the header starts a new font from one (or blank). That is one step of undo, so Undo brings the previous font back. The brief is kept.

- **Grotesque.** x-height 520, closed aperture (0.26), level terminals, contrast 0.9, tension 0.3, deep joins (0.26), a squarer shoulder.
- **Humanist.** x-height 480, open aperture (0.52), contrast 0.74, tension 0.08, a stress angle of 6 degrees, shallow joins (0.16), terminals tilted 20 degrees, the e bar higher (0.6) to clear the open cut.
- **Geometric.** x-height 470, tall ascender (760), contrast 0.97, tension 0, a round o (round ratio 1.2: about as wide as it is tall), centred arches and bowls, joins at 0.3, shoulder 0.5, a balanced s.

Two compromises. The plan's humanist has "perpendicular terminals"; on the c and e that would be a terminal angle of aperture × 90, about 47 degrees, and the hooks share that angle. The humanist preset uses 20. A separate terminal angle for hooks would let the c be square and the hooks level. I also tried angled stem tops for the humanist (top cut 12 degrees) and took them out: a mirrored or turned stem carries its cut to the other side (j, q, u), which put those sides 2 units off their classes.

**Starting offsets.** Each preset writes the plan's starting offsets as ordinary letter offsets, sized from the preset's own values, so they show in the Letter group and can be changed or removed: m arch width −13% of the counter, r −25%, u −3%, c round width −6%, and the t's ascender lowered by 30% of the ascender's height above the x-height. I added one the plan does not list: the g's hook reaches 40% of the counter further, so its tail runs under the bowl instead of stopping like a j. The plan's other conventions are default formulas already (bowls narrower than the o, overshoot, thinner horizontals, the e bar above the middle, the dot wider than the stem). The blank font holds no offsets, so the tests still measure every letter taking its parts exactly.

### Spacing changes

- **Bowl classes (departs from the plan).** The plan shares the o's sides with the bowls of b d p q. The bowl is built from arches, not from the o, and holds about 2 units more white on its round side, which put every gap next to a bowl 1.4 to 2 units off. The bowls now share among themselves: `bowl-left` (d q) and `bowl-right` (b p). The o keeps c and e on the left and is alone on the right.
- **Zone overshoot 0 (was the font's overshoot).** With the zone running past the baseline, a stem that continues to the descender (p) measured differently from one that stops (n), and they share a class. At 0 they measure the same.
- **Space ratio 0.30 (was 0.32).** Rechecked against the phase 2 rule that the n keeps a left sidebearing of 70 at the defaults, after the zone change. It does.
- **A letter with its own shape is measured on itself.** A side class shares one measurement because its sides are the same part. With starting offsets the m's arches are narrower than the n's, and the humanist m's right side came out 2 units off. A letter that carries letter offsets, letter hand edits or another construction is now measured on its own sides; its class offset still applies. Without this a tailed l would have been spaced as a stem.
- **Gap tolerance** stays at 1.5 units of equivalent width.
- **Holding a letter against itself.** The hold that stops a letter overlapping the next copy of itself is now measured inside the zone. A j's hook reaches under the letter before it and an f's under the letter after, as in any font. Rounding no longer undoes the hold (a y at stem 238 came out 1 unit narrower than its own ink).

### Smaller choices

- **Crossbar of f and t.** It runs a little under half as far left of the stem as right (0.45 of the reach, was 0.55). At 0.55 the white beside the f's bar was deeper than the spacing depth, which left the f a few units from overlapping itself at the default depth.
- **A stem that ends in a hook has no top cut there** (the f), so the cut does not leave a sliver under the hook.
- **Mirroring** reverses each contour and keeps the edge order, so a mirrored letter's nodes keep their names.

### Phase 1 to 4 tests that changed, and why

None was deleted and none was loosened.

- `tests/part-checks.ts`: `checkLetter` compares the advance with the letter's width inside the spacing zone instead of its full width. A j's hook and an f's top reach past the advance, as they should, and the old check would fail any real j or f. The same change in `tests/spacing-even.test.ts` ("never lets two letters touch").
- `tests/spacing.test.ts`: the side-class expectation follows the bowl classes (above). A new test covers measuring a letter with its own shape on itself.
- `tests/app-spacing.test.ts`: the o's right side has no class now, so the Alt-drag check moved to the n's right side (class n m h), which tests the same thing. The panel check expects "Right: unique" for the o and "Right: bowl (b p)" for the b.
- `tests/propagation.test.ts`: the build order check keeps phase 3's first eight letters and adds that all 26 exist.
- `tests/letters.test.ts`: the table of what each parameter redraws lists the new parameters. None of them changes the n or the o.
- `tests/perf.test.ts`: only its comment, since it now measures 26 real letters.
- New: `tests/golden.test.ts`, `tests/app-presets.test.ts`, the four part suites, the alternates tests in `tests/project.test.ts`, and the every-pair check for each preset in `tests/spacing-even.test.ts`.

### For review by eye

Renders are in `build/review/`: `phase5-blank.png`, `phase5-grotesque.png`, `phase5-humanist.png` and `phase5-geometric.png` set each font at 12, 24 and 72 pt; `phase5-app-*.png` show the app with the grotesque, the double-storey a, the s and the humanist g.

- **Does each preset read as its genre** at 12 and 72 pt? This is the phase's Done-when.
- **The s.** It reads as an s, but the spine has a slight wobble where it meets each bowl, and its terminals are cut square at closed apertures. It will want hand edits.
- **Hooks.** The t's hook is short at the grotesque's terminal reach; the j's is compact. Hook depth, reach and terminal reach set them.
- **The g.** Single-storey, with its tail lengthened by a starting offset. Check whether 40% is enough.
- **Diagonals.** v w x y z k are plain strokes of even weight with thinned points. Check the weight against the stems (diagonal weight 0.92) and the k's junction.
- **The double-storey a and the tailed l** (choose them in the Letter group).
- **Humanist terminals** at 20 degrees rather than fully square, and its stems with level tops (see above).

## Phase 6: files, export and proofing (6 Dec 2026)

### Review notes from phase 5

None came back before this phase started. The phase 5 list under "For review by eye" is still open, including the preset review that is phase 5's own Done-when.

### Done-when results

| Check | Result |
| --- | --- |
| Exported fonts install on macOS and Windows | For you to try (see the review list). What a machine can check, it does: every release font passes the install checks below and OTS, in `tests/release.test.ts`, and Build release runs the same checks every time and reports them in the status line |
| ...and pass fontTools checks | Yes. The OTF and TTF of all three presets, named Regular, Bold and Light, pass `scripts/check_font.py`: required tables, Windows names, PostScript name, the four-style menu model, fsType, weight class, bold bits, clipping metrics, the Windows cmap, OTS |
| The UFO opens in Glyphs or Fontra with matching outlines and spacing | The UFO validates with fontTools' UFO reader and reads back with ufoLib2 (the library Fontra and fontmake read with) with every point, advance, unicode and name of every glyph equal to the app's. Opening it in Glyphs or Fontra is for you |
| A project reopens identically | Yes. In the core, the blank font, all three presets and a file with something at every level write the same bytes after being read back, and draw the same letters; so does a history. On screen, a folder reopened from the menu, and the page reloaded, show the same letters, the same undo history, and save the same bytes (`tests/app-files.test.ts`) |
| One page of real text is set in a layout app | For you: export, install, set a page |

### Project folders

Every font is a folder in `projects/`, holding `project.json`, `history.json`, `snapshots/` and `exports/`. The header shows the open folder in a menu; choosing another opens it. **Save as** turns into a name field (the plan allows no dialogs except file open and save, and a folder name needs no more than a field): Enter copies the folder, without its exports, and opens the copy. The undo history and the snapshots go with it.

- Opening a folder finishes any pending save, then reloads the page. Everything on screen comes from the folder, so a reload is the simplest way to open one exactly; view settings and the proof's settings are kept in the browser as before.
- The server remembers the last folder opened in `projects/.chart-last`, and `npm run dev` opens it next time. `PROJECT_DIR` still picks one.
- Folder names: a letter or digit first, then letters, digits, spaces, dots, hyphens and underscores, 64 at most. Anything else is refused, as is a name that exists.
- `projects/` is no longer tracked by git. Your fonts are your files, not the app's, and a project folder can be its own git repository. Your `projects/untitled/project.json` stays where it is.
- **New from…** still replaces the open project in place, as one step of undo, keeping the brief and now the names too. Save as first to keep the old one as a folder.

### Saving

- Autosave is as before: a moment after each change. A save is now written to a temporary file and renamed over the old one, so a crash mid-save cannot leave half a project. A pending save is also written when the tab is hidden or closed.

### File version and migration

The project file is now **version 2**. `src/core/migrate.ts` holds one migration per version step, run in order on the raw file before it is checked like any file read from disk. The history and snapshots are migrated the same way, step by step.

- **1 to 2.** Phase 5 rebuilt the hook, and two of its parameters changed meaning: depth is now the size of the outer corner (x-height × 0.24, was × 0.5) and reach runs from the stem's far side (counter width × 0.5, was × 0.6). A stored hook value is an addition to the default, so the migration scales it by the same factor (0.48 and 0.83), on the part and in letter offsets. This should have shipped with phase 5. Font names are new and optional, so nothing else changes. Your project has no hook values, so it opens unchanged apart from the version number.
- **The first save after a migration** keeps the old file beside the new one as `project.v1.json`.
- **A file from a newer version** opens as far as this version can read it, read-only: nothing is saved over it, and the status line says so.
- **A file that is not JSON** opens as a blank project with a message, and is not saved over until you change something.

### Font naming

The project stores names that differ from the defaults in `font`: family, style, version, designer, copyright. Defaults: Untitled, Regular, 1.000, no designer, no copyright. They are edited in a new **Name and brief** group at the top of the panel, together with the brief (what the font is for, and the size it is read at), which the plan's working session starts with and which had no place in the interface until now. Version, designer and copyright show with Show: all. A name is one step of undo, committed with Enter or on leaving the field; Escape puts the old one back. Reset all and New from… keep the names and the brief.

Every export reads the names from one place (`src/core/naming.ts`):

- **PostScript name and file names**: plain ASCII letters and digits, accents dropped, one hyphen, at most 63 characters. "Café Sans" "Semi Bold" exports as `CafeSans-SemiBold`.
- **The four-style menu model.** Windows and older apps group a family into Regular, Bold, Italic and Bold Italic. Regular and Bold join the family; any other style becomes its own family there ("Book Sans Light", Regular) and the real family and style go in the typographic names (IDs 16 and 17). The weight class follows the style name (Light 300, Bold 700, and so on; anything else 400).
- **Problems are shown, not blocked**: a menu family name over 31 characters (some Windows apps cut it), a version not written like 1.000, characters dropped from the PostScript name. They show under the Name and brief group, in orange, and after Export OTF.
- The exported font's family was "Sans Builder Test" until now. It is now the project's family name, "Untitled" until you name it.

### Release build and checks

The release route (UFO, then fontmake with overlaps removed by Skia PathOps) is as before. Changed:

- The UFO's fontinfo now carries everything an installer reads: style map names, version, designer, copyright, typographic names when needed, hhea and typo metrics, installable embedding, and Windows clipping metrics that cover every glyph (the curls of j and g overshoot the descender).
- The live OTF from opentype.js uses the same names and metrics, so Export OTF and Build release install the same way.
- `scripts/check_font.py` has install checks: Windows English names; a PostScript name an installer accepts; name ID 2 one of the four styles; bold bits in OS/2 and head agreeing with it; fsType 0; weight class 100 to 900; usWinAscent and usWinDescent covering every point; a Windows Unicode cmap; units per em in range. A family name over 31 characters is a warning.
- **Build release** runs those checks on the fonts it just made and says in the status line whether they passed, and what failed.
- In the comparison of fontmake's fonts with the live font, the filled area of a letter may differ by up to 0.5% in the OTF (1% in the TTF, which is quadratic). The live font merges overlapping parts before rounding to whole units and fontmake merges after, so where two strokes cross at a shallow angle (v, x) the corners land a fraction of a unit apart. The bounds still agree within a unit.

### Proofs

- **Waterfall and paragraph**: as in phase 2.
- **Print**, in the Proof bar: one page set in the live font, with the names, version, date and brief at the top, a to z at 40 pt, test words at 28 pt, two columns of text at the brief's size, three more sizes between 8 and 12 pt, and a short waterfall from 14 to 36 pt. Only the page prints; the app is hidden. A PDF of it is in `build/review/phase6-print.pdf`.

### Parameter filter and All toggle

The All toggle (Show: default / all) is from phase 1. New: a **Filter** field on its own line under the panel head. I first put it in the head itself; the phase 1 browser tests caught that it pushed the panel wider than its column, under the editor, so the field moved. Typing shows only the parameters whose name or id contains the text, from every group and every part, whether or not the selected letter reads them and whatever Show says. Escape clears it. The Letter group and the sides are hidden while filtering.

### Smaller changes

- The history file writes each step in the project file's own key order, so it reads back byte for byte whatever order the edits were made in.
- `toFontSource` takes the project's names. The phase 1 to 5 call with `{ familyName, styleName }` still works, so those tests are unchanged.

### Phase 1 to 5 tests that changed, and why

None was deleted and none was loosened.

- `tests/app.test.ts` (phase 1): the exported OTF is now named after the font, so the test reads `Untitled-Regular.otf` instead of `SansBuilderTest-Regular.otf`. It still checks the same thing: an OTF of the current letters lands in the project folder.
- `tests/helpers.ts` gained the type of the new `install` section of the font checker's report.
- New: `tests/files.test.ts`, `tests/projects-server.test.ts`, `tests/release.test.ts`, `tests/app-files.test.ts`.

### For review by eye

- **Install a font on your Mac.** Name it in Name and brief, press Build release, and install `exports/release/<name>.otf` (double-click, Install). Check that it shows under its family name in Font Book, and in a layout app's font menu.
- **On Windows**, if you can: install the TTF from your gaming PC (right-click, Install) and look for it in a font menu. Try a style other than Regular, such as Light, to see the four-style menu model.
- **Set one page of real text in a layout app** (InDesign, Affinity, Figma): this is the phase's last Done-when.
- **Open the UFO** (`exports/<name>.ufo`) in Glyphs if you have it, or in Fontra. The parts stay as separate overlapping contours in the UFO, as before; that is expected.
- **Print the proof** (Print in the Proof bar) and read it on paper at the brief's size. `build/review/phase6-print.pdf` shows the layout.
- **Save as and the project menu**: whether a reload on opening a folder feels too abrupt.

## Phase 7: capitals and figures (6 Dec 2026)

### Review notes from phases 5 and 6

None came back before this phase started. The phase 5 and phase 6 lists under "For review by eye" are still open: the preset review, installing a font, setting a page in a layout app.

### Done-when results

| Check | Result |
| --- | --- |
| A to Z and 0 to 9 exist in both presets | Yes, in all three presets and the blank font, with no hold and every part sound (`tests/caps.test.ts`). They also stay sound with every parameter run across its soft range and 50% past each end, and in 400 random projects |
| ...and proof evenly beside the lowercase | Every pair of capitals (676) and every pair of figures (100) is within the 1.5-unit gap tolerance of its ideal, in the blank font and each preset, measured the independent way from phase 3 on the compiled font. H next to n sits halfway between HH and nn, within the tolerance (`tests/spacing-even.test.ts`). Whether they look even is yours to judge: see the review list |

### What the capitals and figures are made of

They use the lowercase parts: stem, crossbar, round, bowl, hook, diagonal and spine. So traits, part values and hand edits on a part reach the capitals too, as the plan's "shared parts" asks. What differs is size, from seven new parameters, all in a new **Caps** group in the panel:

| Parameter | Default | Does |
| --- | --- | --- |
| Cap height | x-height × 1.4 (700) | Height of the capitals |
| Figure height | the cap height | Height of the figures. Following the cap height makes them lining figures. Set it on its own and it stays put |
| Cap weight | 1.08 | Stem of capitals and figures against the lowercase stem. Capitals look lighter than lowercase at the same weight, so they are a little heavier |
| Cap counter width | counter width × 1.4 (392) | The white inside the H. Every capital's width follows it |
| Figure counter width | counter width × 1.05 (294) | The white inside the 0. Every figure's width follows it |
| Cap bar height | 0.5 | The middle bars of E, F, H and the joins of B, P, R, as a share of the cap height |
| Cap spacing | 1.15 | White beside capitals and figures against the lowercase, per unit of height |

The cap-to-lowercase weight relation is the cap weight: cap stem = (stem weight + stem offset) × cap weight. Contrast, the diagonal weight and the curve weight apply as they do for the lowercase.

The Caps group shows when a capital or a figure is selected, or with Show: all. Its values are not in Font or Spacing as well. The filter finds them as usual.

### Departure: capital recipes are code, not data

The lowercase recipes are data (`recipes.ts`). The capital and figure recipes (`src/core/caps.ts`) are short functions over a small kit of placing calls: stem, bar, diagonal, round, bowl, cup, hook, spine. They are code because the parts of a capital are placed from each other: where an N's diagonal meets its stems, where an R's leg leaves its bowl, where the 3's two bowls end on the same line. As data, each of those would need its own rule. The numbers in the recipes are proportions against the H or the 0, and are starting points: a letter offset changes any of them for one letter. Capitals have no alternates yet.

### Constructions worth knowing

- **Bowls of D, P, B and R leave the stem square.** The bowl part is an arch on each side, and its outer edge leaves the stem below the stem's corner, as the n's shoulder does. On a capital that left a notch at the top and bottom of the stem. The kit adds a bar of the bowl's own thickness from inside the stem to the bowl's top and bottom, so the top runs straight off the stem as on a grotesque D. The D has no overshoot for the same reason.
- **The U's bottom is half an O,** turned a quarter and cut square through its middle, so its ends stand upright under the stems, as thick as the stems. A first version used the bowl part turned a quarter: the joins it hides inside a stem showed outside the U's stems. A cut cannot reach exactly 90 degrees (it keeps 2 degrees inside its quarter), so the ends are a fraction of a unit off level, inside the stems. The cup cannot be dragged in the editor: a turned part has no edit frame the editor can follow yet.
- **Diagonals are placed by their corners.** A diagonal's level ends are wider than its weight, and how much wider depends on its slant, which depends on where its ends are. The kit now solves that exactly, so a Z's diagonal ends flush with its bars, a 2's runs into its stem the stem's width, and the feet of A, V, W, X, Y sit where the recipe puts them. Before, they could be a few units off and left small steps.
- **K:** where the slanted arm is wider across than the stem, it narrows to the stem's width at its foot, so it does not show outside the stem. The leg leaves the middle of the arm.
- **3:** both bowls are cut square as near their middle as the stroke allows, and placed so their ends meet on one line.
- **Cuts "as near the end as the stroke allows".** A round cut asked at 85 degrees or more steps back 2 degrees at a time until it fits, instead of reporting a hold. With a tilted stress (humanist) the extreme of the round moves off 90 degrees.
- **Squat rounds (3, 5):** when a level cut cannot be made, the cut goes square across the stroke, as on the s. That is the shape, not a hold, so it is not reported.

### Spacing

- Each group has its own zone: capitals from the baseline to the cap height, figures to the figure height, each with the same zone overshoot as the lowercase. The target keeps the lowercase's white per unit of height, times Cap spacing.
- **Side classes:** cap stem left (H B D E F I K L M N P R), cap stem right (H I M N), cap round left (O Q). C and G are narrower rounds than the O and the Q's tail takes white from its right side, so those sides are measured on the letter itself. With them in the class, every pair before a C was 1.3 to 1.8 units tight in the grotesque preset.
- **Engine precision.** The first full run had a handful of capital pairs 1.5 to 1.6 units off, just past the tolerance. Two causes, both fixed for every glyph, lowercase included:
  - The advance was rounded once, from the exact right edge. The font then rounds every point, which moves the right edge by up to half a unit, so the right side could end up to a whole unit off. The advance is now set from the right edge as the font will have it. The plan's tolerance assumes this: half a unit per side.
  - Rows: the engine reads each side on rows across the zone. Where a bar's edge falls between two rows, the white beside it is counted a row too long or too short. Rows went from 160 to 320 per zone, and the capital and figure zones get as many rows per unit of height as the lowercase.
  - To pay for the extra rows, the row scanner and the side measure were rewritten without an object per crossing. The results are the same, and a full rebuild of all 62 glyphs takes 9.6 ms (median, nothing cached) against the 16 ms budget. It took 13.6 ms before.
  - **Effect on the lowercase.** Shapes are unchanged. Some advances moved by one unit (five letters in the blank font, 8 to 11 in each preset), and the z by two in the humanist and geometric presets. The phase 5 golden files were rewritten for that, after checking that only advances and left sidebearings changed. In the phase 2 check, nnoonoon from stem 40 to 200, the worst gap is now 1.18 units (stem 180) and the largest spread 1.44 (stem 170), against 0.92 and 1.23 before: still inside the 1.5 tolerance, but a little worse at the heaviest weights. Every pair of the 26 letters is still within it in the blank font and every preset.
- **The advance is never narrower than the letter's own ink in the zone**, whatever the rounding did (the parameter sweeps caught a V and a W one unit short at a large x-height).

### Glyph names and export

Capitals are named A to Z, figures zero to nine (production names), in the OTF, the UFO and the fontmake release. The UFO file names follow the UFO rule for capitals (`A_.glif`). The cap height goes into OS/2 and the UFO.

### Interface

- The letter grid shows the lowercase, then the capitals in build order (H O first, then by part family), then the figures. It keeps one scale for every cell, from the ascender and descender, so a change to the capitals does not redraw the lowercase cells. A capital taller than the ascender runs into the cell's margin; the editor shows it whole.
- **Control** fills the strip with `HHxHH OOxOO` for a capital and `00x00 11x11` for a figure.
- **Overlay (O)** stacks related capitals and figures: H I L E F, O C G Q, D O, P B R, N M H, V A W Y, X K Z, U H, S O, J U, T I, 0 O, 6 9, 3 8, 2 7, 1 4, 5 6.
- **The proof** starts a word with a capital every ninth word and puts a number (a year, a count) every thirteenth, once the capitals and figures exist. There is no punctuation yet, so there are no full stops.
- **The print proof** adds A to Z and 0 to 9 at 32 pt and a line of capitals at 24 pt.
- The header says Phase 7.

### Phase 1 to 6 tests that changed, and why

None was deleted and none was loosened.

- `tests/letters.test.ts` (phase 1): the table of what each parameter redraws gains the seven new parameters (cap and figure height move the metrics; the rest touch neither n nor o). The export test expects the capitals and figures after a to z in the glyph list.
- `tests/app.test.ts` (phase 1): the grid has 62 cells, not 26. With Show: all, the panel lists the Caps group after Traits, so the expected order of rows moves the capital values there.
- `tests/app-letters.test.ts` (phase 3): the grid order includes the capitals and figures. The changed-letter marks are compared with every glyph the model says moved, not only the lowercase: their spacing follows the n too.
- `tests/app-presets.test.ts` (phase 5): the grid holds 0 to 9, A to Z and a to z.
- `tests/app-spacing.test.ts` (phase 2): the proof may use every glyph that exists, now including capitals and figures. The check is the same: no glyph that does not exist.
- `tests/golden/*.json` (phase 5): rewritten for the spacing changes above. Outlines unchanged.
- `tests/perf.test.ts`: the log line counts glyphs. The budget and the checks are unchanged, and now cover all 62 glyphs.
- In `tests/caps.test.ts`, written this phase, one check was wrong before it ever passed: it expected the figures to stay put when the cap height moves. They follow it by design (lining figures). The check now tests both: they follow by default, and stay put once the figure height is set on its own.
- New: `tests/caps.test.ts` (existence, soundness, heights, weight relation, widths, export names, sweeps, golden capitals and figures in `tests/golden/*-caps.json`), the capital and figure sections of `tests/spacing-even.test.ts`, `tests/app-caps.test.ts`.

### For review by eye

Renders are in `build/review/`: `phase7-caps-<preset>.png` (A to Z, 0 to 9 and words, every preset), `phase7-proof-12-72.png` (each preset at 72 and 12 pt, built as OTFs), and `phase7-app-*.png`.

- **Read the proof at your brief's size** with capitals and figures: do capitals sit evenly beside the lowercase (Hamburg, Oslo), and do figures sit evenly in a run (1904, 2026)?
- **Cap weight**: whether H looks as heavy as n beside it at 1.08.
- **The figures' shapes** are the least settled: the 1's flag, the 2 (a hook, a short upright stem, a diagonal), the 4, the 6 and 9 (a round with a hook), the 7. Say which ones you want changed.
- **G, J, K, Q, R, S**: G's bar, J's hook depth, the K's narrowed arm foot, Q's tail, R's leg, and S (the lowercase spine at cap size, which can look stiff in the grotesque preset).
- **Bowls of B, D, P, R** now leave the stem square. Whether you want that in the humanist preset too, or a curved join.
- **C and G width** against the O: their counters are 1.04 and 1.08 times the cap counter times the round ratio, the O's 1.1, so they are a little narrower.
- **Drag a node on a capital** in the editor: the parts are shared, so dragging an H stem node edits the stem part everywhere, as on the lowercase. The U's cup is the one part that cannot be dragged.
- **Spacing of the heaviest lowercase**: the nnoonoon gaps at stem 170 to 190 moved closer to the tolerance (see Spacing above).
- **Phase 5 and 6 lists** are still open.

## Review after phase 7: g s t z, B D P R S, c r k (6 Dec 2026)

Cameron called out these letters after phase 7: g, s, t, z and B, D, P, R, S as problems, and c, r, k as having odd bits. His notes while I worked: the s's top and bottom curves stop much too short; the g's tail does not come left enough and is too small; the t is the least bad but heavy on the right. This pass redraws them. `build/review/review-before-after.png` shows before and after in the blank font and each preset, and `build/review/review-set-<preset>.png` the full sets as they are now.

### What was wrong, and what changed

| Letter | What was wrong | What changed |
| --- | --- | --- |
| z | The diagonal ran from the middle of one bar to the middle of the other, so each bar stuck out past it in a step | The diagonal runs from the inside of one bar to the inside of the other, its corners on the bars' ends (as the capital Z already did) |
| k | The arm's level foot was centred on the stem's edge, so half of it showed as a shelf beside the stem | The foot sits inside the stem. Where the slanted arm is wider across than the stem, it narrows to the stem's width at the foot. The leg's top is never wider than the arm it leaves. Same on K |
| B D P R | The bowl was the lowercase bowl: two arches growing out of the stem, so each counter pinched to a wedge at the stem | A capital's bowl is now two level strokes off the stem and half a round between their ends. The counter is square where it meets the stem. How much of the counter's width the curve takes follows the tension: more for round curves (geometric), less for squarish ones (grotesque) |
| s S | The spine was two quarter curves meeting at a slanted node: a long straight diagonal between two tight turns. The arcs were cut at the c's aperture, which is too open for an s | Each edge of the spine is one curve from the side of the upper bowl to the side of the lower bowl, upright at both ends, so there is no straight run and no corner. The stroke through it is even: the bowl sides are 0.94 of the side weight and the spine's middle 1.04. The s is half as open as the c, so its arcs come most of the way round before they are cut |
| g | The tail was the j's hook: short, and curled into a blob | The tail runs under the bowl to within a twentieth of its far side, leaves the stem 1.4 times higher up so the turn is larger, and turns up further at its end. This is in the g's recipe now, so the blank font has it too, and the presets' starting offset for the g is gone |
| t | The bar ran 154 units right of the stem and 69 left, and the foot reached nearly as far right as the bar | The bar runs 126 right and 69 left (crossbar reach is counter width × 0.45, was 0.55, with 0.55 of it to the left, was 0.45). The foot is four fifths of the hook's reach, so it stops short of the bar's end. The f's bar changes with it |
| f t j g, J 2 6 9 | The hook curled back down to a level cut. At the reach of an f or a t that left a tiny inner curve and a heavy flat end | The hook is redrawn (below) |
| r | The arm was cut level while heading down the shoulder, leaving a flat underside and a point | The arm is cut before the shoulder turns down. At terminal angle 0 the cut is upright, turning square across the stroke by 45 degrees |
| c, and e s | In the blank and geometric fonts, a level cut on a stroke that is still running sideways left sharp beaks | The terminal angle's default is now aperture × 90: square across the stroke. See below |

### The hook, redrawn

`src/core/parts/hook.ts` keeps its inputs and its node names, so the panel, hand edits and the overlay are unchanged. The shape is new:

- The outer edge leaves the stem, rounds over the apex (about half way along the hook), and runs on, turning a little past level, to the terminal. The inner edge does the same inside it.
- The stroke is the stem's weight where it leaves the stem and the thin weight over the apex, and stays near the thin weight to the end.
- **Terminal reach** now means how far past level the stroke turns before it ends: 0.3 is 27 degrees. On the r it means how far along the arm runs.
- **Terminal angle**: 0 cuts the hook upright, as on a grotesque f or t; from 45 degrees the cut is square across the stroke. Once the stroke has turned more than 45 degrees (the g's tail) a 0 cut is level instead, and when the stroke has not come down far enough for a level cut, the cut is square. That last case is the shape, not a hold.
- The old limit, that hooks could not take a cut steeper than about 22 degrees, is gone. The humanist preset no longer holds its terminal angle at 20 to suit them.

### Terminal angle: the default is square across the stroke

The default was 0, a level cut. A level cut only looks right with a closed aperture, as on a grotesque, where the stroke is nearly upright when it is cut. At the blank font's aperture of 0.4 it left beaks on c, e and s. The default is now aperture × 90, which is square across the stroke on c and e. The grotesque preset still sets 0, with its closed aperture. The humanist and geometric presets no longer set an angle and take the default.

### Spacing: a fault from phase 7, found by the tests

Phase 7 set each advance from the right edge "as the font rounds it", read from the outline's rounded points. The r's new cut is slanted, so its right edge inside the spacing zone is the place a slanted line leaves the zone, not a point of the outline. The reading missed it and every gap after an r came out 8 to 14 units tight. The pair tests caught it. The rounded reading is now used only when the right edge is a point of the outline, and the measured edge otherwise.

### Tests

New: `tests/shapes.test.ts` holds each fix in place with what a machine can check, in the blank font and each preset: the z's and Z's diagonal ends on its bars' corners; the k's and K's arm foot is inside the stem and the leg's top inside the arm; every counter of B, D, P, R meets the stem square; the s's and S's stroke stays between 0.85 and 1.15 of the side weight through the spine and its arcs come round; the hooks of f, t, j, g are an even stroke; the g's tail reaches under the bowl and turns up; the t's bar is balanced and its foot stops short; and the terminal angle's default and its meaning at 0 and at 45. 42 of its 55 checks fail on the shapes as they were at the end of phase 7.

Changed, none loosened:

- `tests/golden/*.json` and `tests/golden/*-caps.json`: rewritten. Every letter in the lists above changed shape, and others moved by a unit or two as their neighbours' spacing classes moved.
- `tests/golden.test.ts`: the presets' starting offsets no longer include the g (its recipe draws the longer tail).
- `tests/release.test.ts`: a coordinate just under zero rounds to -0 in JavaScript, and the check compared it with the UFO's 0 as unequal. It now compares them as the same number.

The part property tests (every input swept far past its range, 6000 random combinations each) pass for the new hook and spine. Far outside any design, both check that their stroke is whole and ease the shape until it is.

A full rebuild of all 62 glyphs takes 9.9 ms. Every pair of lowercase letters, capitals and figures is within the 1.5-unit gap tolerance in the blank font and each preset.

### For review by eye

- **The sheet**: `build/review/review-before-after.png`, and the full sets in `review-set-<preset>.png`.
- **s and S**: whether the arcs now come round far enough, and whether the spine's slant (about 21 degrees) is right. Both are constants in `spine.ts` (`S_APERTURE`, `SLANT`) and could become parameters.
- **g**: the tail's size and how far it turns up. Hook reach, depth and terminal reach still move it, as letter offsets on the g.
- **t**: the bar's balance and the foot's length.
- **r**: the arm is cut earlier than before, so it is shorter. Terminal reach lengthens it.
- **B D P R**: how long the straight strokes are before the curve starts.
- **Still not settled**: the figures 1, 2, 4 and 7, and the double-storey a's top, which uses the new hook and is plainer than it should be.
- **Your two ideas** (drawing the defaults yourself, or starting from an existing open font) are both open: see the reply in the session.

### Fix: scrubbing a value with one letter selected (reported after the review)

With Edit set to one letter (Edit: m only), dragging a parameter's name moved it one step and stopped. The first step stored a new letter offset, which adds a row to the Letter group, so the panel rebuilt every row, and the row under the pointer was removed mid-drag. Typing in that scope lost the cursor after the first character for the same reason. Now the panel does not rebuild while a value is being scrubbed (it rebuilds when the drag ends), and when it rebuilds while a value is typed, the cursor goes back into the same field where it was. `tests/app-letters.test.ts` drags and types in letter scope; on the old panel the drag reached 85 instead of 104.

## Phase 8: punctuation, accents, kerning (7 Dec 2026)

### Done-when results

| Check | Result |
| --- | --- |
| Basic Latin and Western European accents are covered | Every character of Basic Latin (U+0020 to U+007E) and of the Windows Western code page (Latin-1 plus the 27 characters 1252 adds) has a glyph with ink (the spaces excepted), mapped to its code point, under Adobe Glyph List production names, in the live OTF, the UFO and the fontmake release. 233 glyphs. Sound and with nothing held in the blank font and every preset, across every parameter's soft range and 50% past each end, and in 120 random projects (`tests/charset.test.ts`) |
| Kerning works in the exported font | A kerned project gives a GPOS kern feature in the live OTF that opentype.js, fontTools and OTS read and HarfBuzz shapes with; the UFO's groups and kerning validate, and fontmake's OTF and TTF shape with the same values in HarfBuzz (`tests/kerning.test.ts`). In the app, Shift-drag on a join in the word strip kerns, and the proof font follows (`tests/app-kerning.test.ts`) |

### What the new glyphs are made of

- **Punctuation and symbols** (`src/core/symbols.ts`) are recipes over the capitals' kit, from the same parts as the letters: the period is the i's dot, the comma that dot with a tail, the exclamation mark a stem over it, the question mark a hook on a stem, the brackets stems and bars, the parentheses a tall round, the guillemets and < > a V turned on its side, the tilde two cups. Each recipe takes the lowercase's, the capitals' or the figures' sizes. So weight, contrast, the dot size and every trait reach them.
- **Maths signs** are sized on the x-height (a plus four fifths of it across) and centred on half the cap height, so they sit level with figures and capitals. The first version measured them on the counter width and they came out about half the size they should be.
- **Marks** are drawn twice, at the x-height and flatter for capitals (`acutecomb.case` and so on). The cedilla has one form: it hangs below the baseline, where capitals and lowercase share the room. The capital ring and tilde are as wide as the lowercase ones; a ring as small as the other capital marks would be all stroke.
- **Accented letters** are components on anchors: the base, and the mark moved so its `_top` (or `_bottom`) lands on the base's `top` (or `bottom`). The i takes its marks on the dotless i. They keep the base's spacing, sides and kerning groups. The UFO keeps them as components.
- **Extra letters**: æ œ Æ Œ are two letters joined, ø Ø an o with a stroke, ð þ Ð Þ built on o, p, D and P, µ a u with a descending stem, ß a tall stem whose top turns over in a hook into two bowls, like a B. The first ß (one big round on a hooked stem) read as a þ; this one reads as ß.
- **Fractions and superiors** are the figures redrawn smaller.

### Departures and choices

- **Holds avoided at the recipe, not in the parts.** Small parts drawn with the letters' weights break the part generators' rules (a round's thin strokes over 30% of its height, a hook reach shorter than its strokes, a round under 100 units). Rather than change phase 1 to 7 generators, the recipes keep within them: the tilde's and ring's strokes are capped by their size, every symbol hook's reach is at least the weight leaving the stem plus the weight over its apex, the section sign and the R in ® take a lighter thin stroke. So nothing is held at any preset.
- **Symbol spacing.** Each symbol is measured in its own height (bottom of its ink to its top, plus a unit so rounding never drops an extreme), with the lowercase's white per unit of height times **Punctuation spacing** (new parameter, default 1, Spacing group, shown with Show: all). Small marks get more (the period 1.9 times, the comma, colon, quotes and the like set in `SIDE_FACTOR`), the hyphen and guillemets less. Spiky symbols (dagger, braces) hold so much white inside their outline that the area rule pushed neighbours into them, so a symbol's side is never under half a stem. Dashes have fixed widths (the en dash half an em, the em dash an em), the underscore its own ink, so they join.
- **Symbols are measured on a quarter as many rows** as letters: punctuation is set to a few units by eye in any case.
- **Components sit at whole-unit offsets on the spaced glyph**, and the composite's outline is built from that, so the live font and the UFO agree to the unit. With fractional offsets, fontmake rounded twice and small glyphs differed from the live font.
- **The live font rounds points before merging overlaps**, as fontmake does. Where strokes cross at a shallow angle (a comma's tail on its dot) the two orders put a corner a unit apart, which in a glyph that small was more than the release test's half-percent area tolerance. All earlier glyphs still pass the same comparison.
- **Production names** from the Adobe Glyph List, `uniXXXX` otherwise. In the UFO, file names mark capitals with an underscore (`E_uro.glif` for Euro).

### Kerning

- **Groups are the side classes.** A pair is the right side of one glyph against the left side of the next; the n, m and h share a right side, so they kern alike. A side with no class is a group of its own letter and its accented forms (A with À Á Â Ã Ä Å). An accented letter is always in its base's groups.
- **Stored in the project** as `kerning: { "first|second": value }`, each half a group (`@id`) or a glyph. A glyph pair wins over a pair with a group, as in the UFO: glyph with glyph, glyph with group, group with glyph, group with group. 0 removes a pair.
- **Export.** The UFO gets `groups.plist` (`public.kern1.*`, `public.kern2.*`) and `kerning.plist`; fontmake writes the kern feature from them. opentype.js does not write GPOS, so the live font (proof, Export OTF) gets one from `src/core/gpos.ts`: one PairPos lookup with the pairs expanded, through an extension lookup only if it outgrows 16-bit offsets (opentype.js does not read extension lookups, which the first version used; fontTools did).
- **Editing**, in the word strip: Shift-drag on the join between two letters kerns their groups, Shift-Alt-drag these two glyphs only (an exception), Shift-double-click removes the pair (Alt: the exception). The line is set with its kerning, the join shows its value, and the status line says where the value comes from. A drag is one step of undo. Starting a kerning drag takes the keyboard from the text box, so the next undo undoes the kerning and not the typing.
- The project file is now **version 3** (it gained `kerning`). Version 2 files open unchanged.

### Departure: glyphs built when first asked for

A full rebuild of 233 glyphs took about 30 ms, against the 16 ms budget for a drag. The lowercase, capitals and figures are still built with the model on every change (10 ms, median, nothing cached). The other glyphs are built, measured and spaced when something first asks for them: a grid cell on screen, the strip, the proof, an export. The rules are the same, and a test checks that each glyph is the same built alone as built with all the others. Asking for the whole set, as an export or the proof does, takes 28 ms.

To make it fit:

- The letter grid draws the lowercase, capitals and figures on every change as before, and the other cells only when they are on screen or about to be; a cell scrolled out of sight is redrawn when it comes back. It has two headings, Marks, punctuation, symbols and Accented.
- The status line shows the holds of the glyphs built so far. `model.limits` still builds everything when read, so the tests see every hold.
- The changed-letter marks compare the letters and the cells on screen.
- Two speed-ups that change no result: the side measure reads only the first ink from each side on each row instead of every run, and a build without a cache uses one of its own, so a part drawn twice in one build (a probe, then the part) is drawn once. The cache now holds 8000 entries; at 2000 it could empty on every frame.

The perf test checks the same budget for the rebuild, and a new check keeps the whole set within four frames. In the app, a rebuild and redraw of every region is 12.3 ms (median), and the proof follows an edit in 100 to 145 ms.

### Interface

- The word strip and the proof take any character of the set. The proof text runs in sentences once the punctuation exists: capitals at the start, commas, a question now and then, a quoted word, a dash, and every eleventh word one with accents (café, Zürich, Øresund, Ærø and others), when its letters exist.
- The proof font has the project's kerning.
- The print proof adds the punctuation and symbols, the accented letters, and a line mixing them.
- The header says Phase 8.

### Phase 1 to 7 tests that changed, and why

None was deleted and none was loosened.

- `tests/caps.test.ts`, `tests/letters.test.ts`, `tests/app-letters.test.ts`, `tests/app-caps.test.ts`: the glyph lists and the grid order start with the lowercase, capitals and figures as before; phase 8's glyphs follow them.
- `tests/app-presets.test.ts`: the grid holds a to z, A to Z and 0 to 9 among the new glyphs.
- `tests/spacing.test.ts`, `tests/app-spacing.test.ts`: the dotless i joins the n's left and the i's right side classes (it is the i's stem).
- `tests/letters.test.ts`: the table of what each parameter redraws gains Punctuation spacing (neither n nor o).
- `tests/files.test.ts`, `tests/app-files.test.ts`: they expected version 2 by number. They now expect the current version, and one checks that it is 3.
- `tests/release.test.ts`: a glyph made of components is compared as components (base and whole-unit offsets) plus its own outline, since that is how the UFO stores it. Plain glyphs are compared point for point as before. The fontmake comparison is unchanged and passes.
- `tests/perf.test.ts`: the log line says what is built; a new check for the whole set.
- Tests written this phase and wrong before they ever passed: the kerning groups test listed d and q with the o (their left side is a bowl, a class of its own); the soundness check treated marks and the no-break space as letters (marks have no advance by design, and the no-break space has the word space, which is 0 when the word space is set to 0); the UFO file name of Euro is `E_uro.glif`; the strip kerning test counted the join of T and o one slot early.
- New: `tests/charset.test.ts` (coverage, soundness, names, punctuation from parts, spacing, accents, the proof text, glyphs built on first use, golden outlines in `tests/golden/*-phase8.json`), `tests/kerning.test.ts`, `tests/app-kerning.test.ts`.

### For review by eye

Renders are in `build/review/`: `phase8-glyphs-<preset>.png` (every new glyph, with its advance shaded) and `phase8-app.png`, `phase8-app-grid.png`.

- **The question mark** is the least settled shape: a hook, a short stem and a stroke leaning in to the dot. At text size it can read like a glottal stop. Say how you want it built.
- **ß** is built like a B on a hooked stem. Whether you want the other common form (a long s joined to a z-like lower half).
- **Mark sizes**, the capital marks most of all (the caron on Š is small), and how high marks sit above the x-height and the cap height.
- **Punctuation spacing**: the period, comma and quotes against the words beside them (the `SIDE_FACTOR` table is a starting point), and whether 1 is right for Punctuation spacing.
- **The maths signs** at their new size, and the guillemets.
- **Kern a few pairs** (AV, To, Te, LT, y.) in the strip and read them in the proof.
- **Phase 5, 6 and 7 lists** are still open.

## Phase 9: masters and the variable font (7 Dec 2026)

### Done-when results

| Check | Result |
| --- | --- |
| A Light to Bold variable font exports | The project exports a designspace with three UFOs (Light 300, Regular 400, Bold 700, the Regular the default) that fontTools reads, and fontmake compiles it to a variable TTF with a weight axis from 300 to 700 and named instances Light, Regular, Medium, SemiBold and Bold. OTS accepts it and it passes the install checks. At each master's place the font is that master (every advance exact, outlines within the unit the TTF's curves allow), and between masters every advance lies between theirs. Kerning shapes correctly in HarfBuzz at 300, 550 and 700 (`tests/variable.test.ts`). In the app, Variable builds it into `exports/release/` |
| ...and interpolates without kinks | Every glyph has the same contours and kinds of segments in all three masters, in the blank font, every preset and 30 random projects. fontTools' interpolation check (incompatible contours, starting points, contour order, kinks) finds nothing, also at its most sensitive kink setting. My own check: wherever a curve runs smoothly through a point in both masters, it stays smooth between them, within 2 degrees at six weights; the largest bend found is 1.2 degrees, on the grotesque r's arm (`tests/masters.test.ts`) |
| Each trait's weight rule can be switched and the difference is visible | Every one of the nine traits: switching it from consistent to exaggerated moves some point of some letter in the Bold by more than two units, and in the Light, and never changes the Regular (`tests/masters.test.ts`). In the app, the rule buttons switch it and the editor shows the Bold change (`tests/app-masters.test.ts`) |

### Departure: three masters, not two

The plan says "a second master". The Done-when asks for a Light to Bold font, and everything you have drawn is a Regular (stem 84 at a 500 x-height). With two masters, one of them would have to be the Light or the Bold, so your Regular would become an end of the axis, and a variable font cannot reach past its masters. So the project's own values stay the Regular, the default master, and a Light and a Bold sit either side of it. The code takes any number of masters on the axis; the interface offers these three.

### What a master is

- **The Regular** is the project as before. Nothing about it changed.
- **The Light and the Bold** are worked out from the Regular every time, then carry their own changes (`src/core/masters.ts`):
  1. **The weight macro.** Each master has a stem weight: by default the Regular's times 0.55 (Light) and 1.6 (Bold), 46 and 134 in the blank font. With r the ratio to the Regular's stem, the macro moves: contrast × r^-0.6 (thin strokes grow slower than stems, so a bold has more contrast and a light is close to monoline), counter widths less 0.6 × the change in stem (some of the extra weight goes into the counters, so a bold is wider but not by two stems; the capital and figure widths follow), space ratio × r^0.4 above the Regular only (a bold's narrower n counter would otherwise set v and y into each other), word space + 0.5 × the change in stem, dot gap × r^-0.6 (a heavier dot still fits under the ascender), hook reach + 0.5 × the change in stem (the hook of f, j, t clears a heavier stroke). 1.8 was the first Bold ratio; at 1.8 the blank font held dots, hooks and spacing in 14 places. 1.6, with the dot and hook rules, holds nothing in the blank font or the grotesque.
  2. **The trait rules.** Each trait is consistent (the same value at every weight, as Univers keeps its forms) or exaggerated (its distance from neutral times r^0.8: further in the Bold, less in the Light, the caricature Highsmith describes for Galliard and Prensa). Neutral is no character of its own: 0 for tension, inside/outside, stress, bias, join depth, join thinning, terminal angle and reach, and 0.5 for aperture. Join thinning starts exaggerated (a bold's joins fill in without deeper notches, a light needs almost none); the rest start consistent. The rules are the family's, stored as `traitRules` where they differ from that start.
  3. **Its own values and deltas.** Anything you change with the Light or Bold on screen (a value, a letter offset, a hand edit, a side offset, a kerning pair) is stored as that master's difference from what steps 1 and 2 give. A change to the Regular reaches the master wherever the master has not changed it. A stem typed in a master goes to the weight macro, so the values it moves follow. A letter's construction (single- or double-storey a) is the family's: changed in a master, it changes in all of them, because masters must have the same parts to interpolate.
- Stored as `masters.light` and `masters.bold`: the stem when set, the place on the axis, and `own`, a project-shaped difference. A master that stores nothing is not written. The file is version 4; version 3 files open unchanged.

### The optical-size macro

**Drawn for** (in Name and brief) is the size the values are drawn for, 12 pt unless set. Setting it moves the Regular's values (and so the masters') from that size to the new one: for each halving of the size, x-height × 1.05, counter width × 1.07, space ratio × 1.1, aperture + 0.05, and contrast 4% closer to monoline, following the Allium Text changes Highsmith describes. Display sizes go the other way. Every move is by powers of the size ratio, so setting it back undoes it, to the precision values are stored with. It is a family setting, one step of undo, and the moved values show in the panel like any other.

I made it a setting that moves values, rather than a modifier applied on top of them, so the panel always shows the numbers the font is built from, and they can be adjusted after.

### Interpolation and compatibility

- The variable font interpolates outlines, so every glyph needs the same contours and segment kinds in every master. The generators have kept fixed node lists since phase 1, and it holds everywhere but one place:
- **The e.** Its bowl is cut at the bottom of the bar. In the Regular that is just below the round's widest point on the right; a Light's thinner bar puts it just above, which cut that point away in the Light only. The nodes still counted the same, but they were different points, and the Light-to-Regular e bent by 29 degrees halfway. A Light or Bold master now keeps the cut on the Regular's side of that point (`structureOf` in assemble.ts reads the Regular's side; `cutE` holds the master's cut there). The Regular is unchanged. In the Light, where it is held, the bar sits a hair above the cut and the engine reports "crossbar held above the terminal" on the e.
- **Instances in the app** (the proof's weight) are interpolated the same way, between the two masters either side: outlines, advances, component offsets and kerning pairs (`src/core/variable.ts`).

### Holds left in the masters

None in the blank font and the grotesque Bold. Left, and reported in the status line as usual:

- Light, blank, grotesque and geometric: the e (above).
- Humanist Bold: the joins of b d p q a g (its join depth is deep already), the hooks of t and J, the apertures of G and &.
- Geometric Bold: the s's thin strokes, and small rounds in % & ³ ¾ ‰.

A hold changes a value, not the outline's structure, so the masters stay compatible.

### Interface

- **Light | Regular | Bold** in the header switches the master on screen. The panel, editor, strip and grid show that master and edit it. In the Light or Bold, a value's grey number is what the weight macro and rules give it, a row is marked when the master has its own value, and reset goes back to the rules. The stem row shows the default stem in grey.
- **Weight rules** (a group in the panel, with a Light or Bold on screen, or with Show: all): one button per trait, consistent or exaggerated.
- **Drawn for** in Name and brief: the optical size.
- **The proof's Weight slider** sets the proof at any weight from 300 to 700, interpolated. It follows the master on screen until moved; a double-click puts it back.
- **Variable** builds the variable font: the designspace and three UFOs to `exports/`, `<Family>-VF.ttf` to `exports/release/`, with the install checks. **Release** (renamed from Build release, to fit the header) and **Export OTF** build the master on screen; the Light and Bold are named as styles of the family.
- The header wraps on a narrow window instead of widening the page, and its two lists have fixed widths, so it does not change width when the project list loads (it did, by about 100 pixels, which resized the editor during the first second and made a browser test fail once).
- An edit with the Bold on screen takes 10 ms (median) to store and rebuild, against 8 ms in the Regular; the ruled master is cached between calls.
- The header says Phase 9.

### Phase 1 to 8 tests that changed, and why

None was deleted and none was loosened.

- `tests/files.test.ts`: the version check expects 4.
- `tests/golden/*-phase8.json`: the braces' ends take a lighter curve (a cap on the hook's thin stroke so the humanist and geometric Bolds hold nothing there), which moves a few points of { and } in every preset. Nothing else in the phase 8 glyphs changed.
- In `tests/masters.test.ts`, written this phase, the trait test first asked for a move of more than two units in the Light as well as the Bold. The Light is near neutral and close to monoline, where the stress angle has little to turn (it moved one unit), so the Light asks for a move of half a unit and the Bold for two.
- New: `tests/masters.test.ts`, `tests/variable.test.ts`, `tests/app-masters.test.ts`.
- `requirements.txt` gains `munkres` (fontTools' interpolation check needs it) and `uharfbuzz`, which the phase 8 kerning tests already used and I had installed by hand. Run `npm run setup:fontmake` once on the Mac for both.

### For review by eye

Renders are in `build/review/`: `phase9-weights-grotesque.png` and `phase9-weights-humanist.png` (one line at 300, 400, 500, 600 and 700), `phase9-weights-humanist-exaggerated.png` (the same with aperture, tension, join depth and stress exaggerated), and `phase9-app-bold.png`.

- **The Bold and the Light as the macro makes them.** The ratios (0.55 and 1.6), and the macro's rules: contrast, counter width, spacing. Say if the Bold should be wider or tighter, or the Light lighter.
- **The trait rules.** Whether join thinning should start exaggerated, and whether any other trait should.
- **Build the variable font** and set a page with it in a layout app, moving the weight.
- **The Light e**, where its cut is held below the bar.
- **Drawn for**: try 8 and 24 and read the proof.
- **The header** at the width you work at: Release and Variable are short names now.
- **Phase 5 to 8 lists** are still open.

## Phase 10: the letter editor (7 Dec 2026)

Not a phase of the plan. Cameron asked for a more robust letter editor: each shape of a letter as a layer that can be selected and locked, edges and whole shapes that can be grabbed, Shift-click for several at once, better editing, a sketch layer that does not affect the letter, snapping like Figma's, and letters that can be edited without changing other letters. Before building he chose, from a short list: a drag edits **this letter only** by default; zoom and pan, multi-select and nudge, typed x and y, smooth and corner handles; a sketch layer with a pencil and an eraser; a reference font.

### Done-when results

| Check | Result |
| --- | --- |
| A drag changes this letter only; a switch spreads it to the shared part | Yes. A plain drag on the n's arch is stored on the n and leaves h, m, r and u as they were. With the switch on Shared the same drag is stored on the arch and all five follow (`tests/app-editor.test.ts`) |
| Each part is a layer that can be selected, locked and hidden | Yes. The list shows the parts, top one first. A locked part cannot be selected or changed. A hidden part leaves the editor and stays in the letter: the outline and `project.json` are byte for byte the same |
| A whole shape, an edge, and several things at once | Yes. A click on a shape's black selects the part, on its outline the two nodes of that edge, on a node the node. Shift-click adds and removes, a drag on empty ground is a marquee, Cmd+A takes every point. One drag moves all of it and is one step of undo |
| A whole shape moves in this letter only, and nothing follows it | Yes. Stored as `letters.n.moves.stem`. The arch stays, no other letter's stem moves, the move survives stem 40 to 200, the Light and Bold inherit it and the three masters stay compatible (`tests/editing.test.ts`) |
| Arrow keys nudge by 1 and 10; typed x and y place the selection | Yes, to a hundredth of a unit |
| Zoom at the pointer, pan, fit | Yes. The point under the pointer stays under it. A tap of Space is still the filled view; held with a drag it pans |
| Smooth handles stay in line; Alt frees one; Shift holds to 45 degrees | Yes. Both handles are one step of undo |
| Snapping to metric lines and to other points, with guides; Ctrl leaves it off | Yes. A point dragged to within 3 px of the x-height lands on 500 exactly, and a point dragged near another's x lands on that x. With Ctrl, or with Snap off, it lands where the pointer is |
| A sketch layer that is no part of the font | Yes. Strokes are saved in `editor.json`. With a sketch on the n, `project.json`, every outline and the advance are unchanged, and the exported OTF is the same bytes. Undo takes strokes and font edits back in the order they were made |
| A reference font behind the letter | Yes. Read from an OTF, TTF or WOFF, copied into the project folder, shown behind the same letter, and back after a reload |
| Rebuild and redraw inside a frame | A letter-only drag rebuilds faster than the shared drag of phase 9 did (about 12 ms against 17 ms in the cloud workspace, cold). See "Performance" for the one timing test that is at its limit there |

### This letter only is the default (departs from the plan)

The plan, and the editor from phase 4, had a plain drag edit the shared part and Alt-drag edit one letter. Cameron chose the other way round, so:

- The editor bar has a switch, **n only | Shared** (S flips it). It starts on the letter every time the app opens.
- Alt no longer chooses the scope. It is needed for handles (below), and a hidden modifier was the reason letter-only editing was easy to miss.
- A double-click still removes a node's edit, now in the scope the switch is set to.
- The panel's own switch (Edit: all letters / n only) is separate and unchanged: it decides what a typed value changes.

One thing to know: a letter with a shape of its own is spaced on itself (phase 5), and the next letter of its side class is measured for the others. So an edit to the n alone can move the sidebearings of letters that share its sides by a few units, and it changes the n counter the whole font's spacing is tied to. That is the engine doing what it was built to do, and it is on the review list.

### A whole part moved: stored on the letter, in font units

- New in the project file: `letters.<letter>.moves.<part instance>`, `{ dx, dy }` in font units, rounded to a hundredth.
- It is applied after the letter is put together, so nothing built from the part follows it. Dragging the n's stem leaves the arch where it is. (A node edit is different and unchanged: an arch leaves its stem where the stem's foot is, so it follows that node.)
- Where a part sits belongs to the letter, as its recipe does, so a whole part moves in this letter only whatever the switch says. The status line and the button's tooltip say so.
- In font units and not as a share of the part: a move of 20 stays 20 when the x-height or the weight changes. A hand edit to a node still scales with its part, as in phase 4.
- The Light and Bold inherit a move and can carry their own. Compatibility holds, since a move changes no node list.
- Accented letters take the move through their base. Their own parts are not selectable: the status line says to edit the base and the mark.
- Reset letter removes moves with everything else. A double-click on a moved shape puts it back, and so does Backspace with it selected.
- The file version stays 4. The key is optional, as `nodes` was in phase 4, so older files open unchanged.

### Every dragged point lands where the drag puts it

Parts depend on one another: the arch is placed at its stem's foot and takes the stem's width. When nodes of both are moved together, the arch's nodes are carried by the stem as well as by their own edit. After each move the editor measures, on the rebuilt letter, how far each dragged point is from where it should be and corrects the edit, up to four times. Most drags need no correction and cost nothing extra. On a cut part (c, e, r) the cut decides where an end lands; when a correction does not help, the editor stops asking for the rest of that drag.

### Selection

- Nodes, one handle on its own, and whole parts. An edge is its two nodes.
- A click on something already selected keeps the selection, so a drag moves all of it; a click without a drag then narrows the selection to what was clicked.
- A drag on a node of a part that is selected whole moves the part.
- Nodes that cannot be dragged (hidden nodes, nodes a cut made) are not selectable.
- Changing letter clears the selection. Escape clears it. Backspace removes the edits of what is selected.

### Handles

- A node whose two handles lie on one line (within 2 degrees) is smooth. Dragging one handle turns the other to stay opposite, at the length it had. Alt lets go of the other for that drag.
- Shift holds a handle to the nearest 45 degrees from its node, which is how a node is kept an extreme. On a node or a shape, Shift holds the movement to one axis.
- On a cut part (c, e, r) handles are still not editable, as in phase 4.

### Snapping

- Targets: the metric lines (baseline, x-height, cap height, ascender, descender, the overshoot lines, the figure height where it differs), the x and the y of every node that stays where it is, and the middle of every part that stays. A handle also lines up with its own node, level or upright.
- Each axis is settled on its own. The nearest target within 6 px wins; a metric line wins a tie.
- Sidebearing lines are not targets. They follow the ink, so snapping the ink to them would chase itself.
- The guide is drawn through the points that met, in one colour used for nothing else. This adds a fifth colour (`--guide`) to the four the plan's visual rules allow, because a guide in the selection colour could not be told from an outline.
- Ctrl or Cmd held during a drag leaves snapping off. Ctrl-click is the context menu on a Mac, so the editor canvas no longer opens one.
- A point that starts on a line stays on it until it is dragged more than 6 px away, as in Figma. The n's outer and inner apex share an x, so each holds the other at first.

### The view

- Ctrl-scroll or a pinch zooms at the pointer; a plain scroll pans; Space with a drag, or the middle button, pans; + and - zoom about the middle; Fit and Shift+1 fit the letter. The bar shows the zoom, where 100% fits the letter.
- **Space.** It was the filled view on key down. It is now decided on key up: held with a drag it pans, tapped it is the filled view as before.
- **The letter's own frame.** Spacing places a letter again after every edit, so in glyph coordinates the whole letter slid under the pointer when a drag changed its left edge. The model now gives each letter its `shift` (how far spacing moved it from where it was drawn), and the editor holds its view, its snapping and the sketch in that frame.
- The fitted view is worked out when the letter, the window or anything outside the editor changes (a typed value, undo), and kept while the editor's own edits are made, so nothing jumps at the end of a drag.
- The typed X and Y are in that frame: X from the letter's own origin (the left of its first stem or round), Y from the baseline. For several things they are the lower left of the box around them; W and H are shown and not typed, because size comes from parameters.

### Layers, the sketch and the reference font: `editor.json`

Everything here is a drawing aid and is kept out of the project: `editor.json` beside `project.json` holds each letter's sketch, its locked and hidden parts, the pencil's size and the reference font's settings. Nothing that builds, spaces or exports the font reads it. Save as copies it with the folder.

- **Lock** and **hide** are settings, not steps of undo. A hidden part is hidden in the editor only.
- **Sketch.** Strokes are in font units in the letter's own frame, so they stay on the letter when the spacing changes. A stroke is simplified as it is stored (a straight drag is two points). The eraser cuts a stroke where it passes, so the two ends stay. The sketch is drawn in the text colour at about half strength, over the letter's grey and under its outline and nodes. One sketch per letter, shared by the three masters. It is not shown in the white, filled or mirrored views.
- **Undo** covers strokes, rubbing out and Clear. Sketch steps and font steps are taken back in the order they were made in the session. Sketch steps are not saved with the history: after a reload the sketch is there and undo starts from the font's saved history.
- **Reference font.** Any OTF, TTF or WOFF (not WOFF2, which opentype.js cannot open). A copy goes to `reference/` in the project folder. It is fitted so its x-height matches this font's (or its cap height, or unit for unit: the button cycles), and placed with the left edge of its black on the left edge of the letter's black, so shapes are compared whatever the sidebearings. Drawn as a light fill with a grey outline over the letter's grey. This answers the plan's open question about a reference font.

### A fault from phase 4, found by snapping

A drag's first change makes the undo step and the rest replace it. The first change was counted even when it changed nothing. With snapping, the first move of a drag is often held where it was, so the next move replaced the state before the drag and undo skipped a step. `update` in `main.ts` now counts the first change that changed something. `tests/app-editor.test.ts` covers it (the sideways drag of the apex, which the inner apex holds at first).

### Interface

- **Editor bar** above the editor: Select, Pencil, Eraser (V, P, E); the pencil's Size while a sketch tool is on; n only | Shared (S); Snap (N); X and Y of the selection with its W and H; zoom out, zoom in, the zoom, Fit. It wraps on a narrow window.
- **Layers** beside the editor: Sketch (hide, clear), Reference (load, hide, the fit, remove, change), then the parts with lock and hide. A row lights its part in the editor.
- **Keys:** arrows nudge (Shift: 10), Escape lets go, Backspace removes edits, Cmd or Ctrl+A selects every point, V P E, S, N, + and -, Shift+1.
- Text only, 1 px lines, no icons, as before. A pressed button takes the selection colour.
- The header says Phase 10.

### Performance

- Rebuild, in the cloud workspace, cold: a letter-only drag 12 ms, a moved part 15 ms, against 17 ms for the shared drag phase 9 already had. The first two change one letter's shape; the third changes five.
- The editor bar and the layer list touch the page only when what they show changed. A write there on every redraw made the next canvas measure the page again and cost about a millisecond.
- `tests/app.test.ts`, "redraws everything inside one frame" (budget 16 ms), is at its limit in the cloud workspace and passes or fails from run to run there. Run three times on the phase 9 code and three times on this, on the same machine in the same hour: 19.4, 19.6 and 18.7 ms before, 19.4, 16.2 and 18.2 ms after. The first run of the session, on a quieter machine, passed with the phase 9 code. So the editor is no slower, and the test should be read on the Mac, where phase 9 measured 12.5 ms.

### Phase 1 to 9 tests that changed, and why

None was deleted and none was loosened.

- `tests/app-refine.test.ts` (phase 4): two tests gained one line each, a click on the scope switch before the drag, because the default scope changed at the owner's request. "Drags a node of the n arch, and h, m, r and u follow" clicks Shared first; "changes only the m with Alt-drag" clicks n only first (Alt is still held and no longer matters). Every expectation is as it was. The file's header says so.
- New: `tests/editing.test.ts` (46 tests, the core), `tests/app-editor.test.ts` (10 tests, on screen).

### For review by eye

Renders are in `build/review/phase10-*.png`.

- **How it feels.** Grabbing a point, an edge and a shape; the reach of each (6, 5 and the black); the marquee; whether Shift-click and the layer list do what your hands expect from Figma.
- **This letter only on the n.** It is the letter the spacing is tied to. Edit it alone and watch the word strip: other letters' sides can move a few units. Say if the n should be an exception.
- **A moved shape.** Nothing follows it. Say if an arch should follow its stem when the stem is moved whole.
- **Snapping.** The reach (6 px), what it snaps to, the guide colour, and the stickiness of a point that starts on a line.
- **The reference font.** Left edges of the black together, fitted by x-height: try it with a font you know. Say if it should be an outline only, or movable.
- **The sketch.** Grey, half strength, over the letter. The pencil's size is in font units (6 by default): a size near the stem weight sketches a stroke at weight.
- **The editor's height.** The word strip and the proof leave it about a third of the window. Hiding the proof helps. A key that gives the editor the whole work area would be a small addition.
- **Phase 5 to 9 lists** are still open.

## After phase 10: SVG export, a launcher, GitHub (7 Dec 2026)

Three small things Cameron asked for once the editor was in.

### SVG export

**Export SVG**, a menu with three choices, beside Control above the word strip. (The header has no room left at a 1280 window: one more control there wraps it onto a second line, which pushed the bottom of the parameter panel out of sight and failed a phase 2 browser test. So the menu sits between the editor and the strip, next to the letter and the text it exports.) Files go to `exports/svg/<font name>/` in the project folder, where the font name is the PostScript name of the master on screen (`Untitled-Regular`, `Untitled-Bold`).

| Choice | Writes |
| --- | --- |
| This letter | The glyph in the editor, as `a.svg` |
| Word strip text | The strip's text as outlines, one path per letter, set with its spacing and kerning, as `text-<the text>.svg` |
| Every glyph | One file per glyph, 233 of them |

- **The outline is the font's own:** every point at a whole unit and overlapping parts merged into one shape, the same numbers the exported OTF holds (`tests/svg.test.ts` compares them). It is not the editor's view of separate parts.
- **One font unit is one SVG unit.** The baseline is y = 0. A glyph's box is as wide as its advance and runs from the ascender to the descender, grown to hold any ink outside that, so files placed side by side space as the font does.
- **File names** are production glyph names (`eacute.svg`, `period.svg`), with an underscore after each capital as a UFO does (`A_.svg`), because a Mac's file system would put `A.svg` on top of `a.svg`.
- A character the font does not have draws nothing in a line of text and keeps a word space, as in the strip.
- With no file server, one file is handed over as a download; every glyph needs the project folder.
- Sketches, hidden layers and the reference font are not in an SVG, as they are in no export.
- No test from phases 1 to 10 changed. New: `tests/svg.test.ts` (8 tests), `tests/app-svg.test.ts` (3 tests).

### A launcher

`Launch CHart.command` in the project folder: double-clicked in Finder it runs `npm run dev` there and opens the app in the browser. It could not be tried from the cloud workspace, so the first double-click on the Mac is its test.

### GitHub

The repository is at https://github.com/cameronnayeri/CHart, on `main`. It is public. `projects/` is not tracked, so no font is in it. The Mac folder has the same commits and no remote yet.

## The web version (7 Dec 2026)

Cameron asked whether the app could launch through GitHub Pages, then asked for it: "I want to use this on web". Pages serves files and runs nothing, and the app had three parts: the interface, which runs in the browser; the file server, which reads and writes the project folder; and fontmake, which is Python. So the web version is the interface with the file server's work done in the browser.

**Address:** https://cameronnayeri.github.io/CHart/ once Pages is on (Settings, Pages, Source: GitHub Actions). `.github/workflows/pages.yml` builds and publishes on every push to `main`.

### Done-when results

| Check | Result |
| --- | --- |
| Work is saved in the browser and is there after a reload | Yes: the project, its undo history, snapshots, the sketch, locked layers and the reference font (`tests/app-web.test.ts`) |
| Projects can be copied and switched | Yes. Save as and the project menu work as on a computer |
| Every export arrives | Yes, as downloads: the OTF, one SVG, every glyph as one zip, the UFO as a zip, the designspace with its three UFOs as a zip |
| A project moves between browsers and the computer | Yes. Download this project gives one zip of the project folder; Open a project file takes that zip, a project folder zipped in Finder (compressed, inside any folder, with `.DS_Store` and `__MACOSX`), or a bare `project.json` |
| The built site works from a sub-path | Yes. The test builds it, serves it at `/CHart/` and nowhere else, loads it, saves, reloads and exports a font, with no failed request |
| Nothing asks a server | Yes. The test counts requests to `/api/`: none |
| The app on a computer is unchanged | Yes. No test from phases 1 to 10 changed |

### One switch, one seam

- **The switch** is the build: `npm run build:web` sets `VITE_STORE=browser`. `npm run dev` and `npm run build` are the app on a computer, exactly as before. The app does not guess: a local app whose file server is down still says so and saves nothing, as it always has.
- **The seam** is one function. Every call the app made to the file server now goes through `api(path, init)`. On a computer it is `fetch`. On the web it is `createLocalApi` in `src/ui/store.ts`, which answers the same routes with the same replies and status codes from the browser's IndexedDB. The rest of the app does not know which it has, so there is one app and not two.
- The store is written against a small key and value interface, so `tests/web-store.test.ts` runs every route in Node on a store in memory.

### What is different on the web

- **Exports are downloads.** A browser has no folder to write to. The store hands over anything written to `exports/` and keeps none of it.
- **Every glyph as SVG** is one zip, not 233 downloads.
- **Release and Variable** cannot run fontmake. They download what fontmake would build from: the UFO, or the designspace and the three masters' UFOs, as a zip. The buttons' tooltips and the status line say that building OTF and TTF from them needs the app on a computer. Export OTF works as before: it never used fontmake.
- **The project menu** gains two entries under a line: Open a project file and Download this project. The header has no room for buttons (see SVG export above).
- **A project that comes in never replaces one that is there.** It takes the file's name, with a number added if the name is taken.
- **Storage keys carry the app's name** (`chart.`), and the database is called `chart`: every site at `cameronnayeri.github.io` shares one browser storage.
- On opening, the status line says the work is saved in this browser and where to download a copy. The app asks the browser to keep its storage (`navigator.storage.persist`).

### Zip, without a library

`src/core/zip.ts` writes zips stored (no compression: the files are small, and a stored zip needs only a checksum) and reads them stored or compressed, with the browser's own `DecompressionStream`. No dependency was added. A test opens its zips with Python's `zipfile`, and opens a compressed zip Python made.

### What the web version does not do

- Build OTF, TTF and variable fonts with fontmake, or run the install checks on them.
- Share work between browsers or machines by itself. What is saved on the web is in that browser on that machine. Clearing the site's data removes it. The project zip is the way across, and the backup.
- Open the project folders on the Mac. The two are separate until a project is moved with its zip.

### Tests

New: `tests/web-store.test.ts` (15 tests: zips, a project as one file, every route of the store) and `tests/app-web.test.ts` (8 tests: the web version on screen, and the built site from a sub-path). None changed.
