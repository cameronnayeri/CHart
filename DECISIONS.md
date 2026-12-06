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
