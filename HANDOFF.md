# Handoff

The state of the project at the end of phase 9 (7 December 2026), for whoever picks it up next. Read this first, then `PLAN.md` for the design and `DECISIONS.md` for why things are the way they are.

## What this is

CHart is a browser app for designing a sans serif typeface from shared parts. A part (stem, arch, round, bowl, hook, diagonal, spine, dot, crossbar) is generated from parameters. A letter is a recipe of parts, so changing the n's arch changes h, m, r and u too. Spacing is computed from the white beside each letter, tied to the n counter. The ideas come from Cyrus Highsmith (counter-first design, the white shapes, consistency versus caricature across weights).

It runs locally: Vite and TypeScript in the browser, a small Node file server for the project folder, and fontmake in a Python virtual environment for release builds.

## Where it stands

Every phase in `PLAN.md` (0 to 9) is built, and its Done-when checks pass. The last full run: 38 test files, 908 tests, all passing.

| Phase | Commit | In one line |
| --- | --- | --- |
| 0 to 6 | up to `6895886` | Foundations, the n and o, spacing and the live proof, propagation and offsets, hand refinement, the full lowercase and presets, files and release export |
| 7 | `3fcda62` | A to Z and 0 to 9 |
| Review after 7 | `5c8a17b` | Redrew g s t z, B D P R S, c r k from the owner's notes |
| Fix | `423b062` | Scrubbing and typing in letter scope |
| 8 | `d4fbb7d` | Basic Latin and Windows Western (233 glyphs), accents as components, kerning by side-class groups |
| 9 | `9cc2437` | Light and Bold masters, weight and optical-size macros, trait weight rules, a Light to Bold variable font |

## The owner and how to work with them

- The owner is Cameron Nayeri, a graphic designer who studied type with Highsmith at RISD. Judge shapes by eye with him, not by tests: tests check soundness, never how letters look.
- **Workflow, every phase:** write the tests for the Done-when column first, then build until they pass. Run the whole suite and look at the app in a browser before calling it done. Record every choice and every departure from the plan in `DECISIONS.md`, update `README.md`, end with a list of what to review by eye, and commit when the phase passes.
- **Never loosen or delete an existing test to make it pass.** If a generator from an earlier phase or a test has to change, say why in `DECISIONS.md`. Each phase section in `DECISIONS.md` has a "tests that changed, and why" list: keep that up.
- **No em dashes** in anything written, code comments included.
- He reads results, not process. Keep the final report short: what was built, departures, what to review.

## Running it

```sh
npm install
npm run setup:fontmake   # .venv with fontmake, skia-pathops, OTS, uharfbuzz, munkres
npm run dev              # http://127.0.0.1:5173
npm test                 # about ten minutes with fontmake and Playwright
npm run typecheck
```

- Playwright is installed globally in the cloud workspace (`$(npm root -g)/playwright`), not as a project dependency. The browser tests (`tests/app*.test.ts`) skip where it is missing.
- Tests that need Python skip without `.venv`. `requirements.txt` gained `uharfbuzz` and `munkres` in phases 8 and 9: **the Mac needs `npm run setup:fontmake` run again** before its tests pass.
- Golden outlines live in `tests/golden/`. After an intended shape change: `UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts tests/caps.test.ts tests/charset.test.ts`, and say in `DECISIONS.md` what moved.
- Scratch scripts and review renders go in `build/` (not tracked). `build/review/` holds the renders named in each phase's review list.

## The Mac copy

The working copy is built in a cloud workspace and copied to the owner's Mac at `/Users/cameronnayeri/Documents/sans-typeface-builder`.

- `git pull` and `git checkout` do not work in that folder from the bridge: the connected folder does not allow deleting files, so git cannot replace files or clear its lock. Transfers have been done by packing the changed files plus the new loose objects, `refs/heads/main`, the logs and the index into a tar, copying it over, and extracting with `tar --overwrite -xf`. Then `git log` and `git status` on the Mac confirm it (clean after phases 8 and 9).
- A stale lock from an earlier attempt sits at `.git/stale-index-lock-panelfix`. It is harmless and can be deleted by hand.
- `build/review/` on the Mac has the phase 8 and 9 renders.

## Map of the code

| Path | What |
| --- | --- |
| `src/core/schema.ts` | Every parameter: label, default or formula, soft range. The panel and many tests are generated from it |
| `src/core/resolve.ts` | Inherit-plus-offset resolution: default, stored value, letter offset |
| `src/core/project.ts`, `migrate.ts` | The project file (version 4), sanitizing, one migration per version |
| `src/core/parts/` | One generator per part, each with a fixed node list; `clip.ts` cuts rounds and arches |
| `src/core/recipes.ts` | Lowercase recipes as data, alternates |
| `src/core/caps.ts` | Capitals and figures as short functions over a kit of placing calls |
| `src/core/symbols.ts` | Punctuation, symbols, marks and extra letters over the same kit |
| `src/core/accents.ts`, `charset.ts` | Which base and marks make each accented letter; the character set and glyph names |
| `src/core/assemble.ts` | Builds the model: draws, measures, spaces. Letters, capitals and figures are built with the model; everything else on first use |
| `src/core/spacing.ts` | The area spacing engine and side classes |
| `src/core/kerning.ts`, `gpos.ts` | Kerning groups and lookup; a GPOS table for the live font |
| `src/core/masters.ts` | Light and Bold masters, the weight macro, trait rules, a master's own values, the optical-size macro |
| `src/core/variable.ts` | Masters as fonts, compatibility, interpolation, the designspace |
| `src/core/otf.ts`, `ufo.ts`, `font.ts`, `naming.ts` | The live OTF, the UFO, font names |
| `src/ui/` | Panel, editor, word strip, rhythm strip, word line, letter grid, proof |
| `server/` | File server and the fontmake runner (`/api/build`, `/api/build-variable`) |

Things that are easy to trip over:

- **The model builds lazily from phase 8.** `model.letters`, `caps` and `figures` are built at once; `model.byName[x]` builds glyph x on first access; `model.glyphs`, `symbols`, `accented` and `limits` build everything. Use `model.names` to list glyphs without building them, and `limitsSoFar` for holds without building. A test checks a glyph is the same built alone or with all the others.
- **Perf budget is 16 ms per rebuild** (`tests/perf.test.ts`): currently about 10 ms for the eager set, 28 ms for the whole set, 12.5 ms for rebuild plus redraw in the app.
- **Masters.** `state.project` in the UI is the whole project; `state.shown` is the master on screen as a plain project. Edits go through `storeMasterEdit`. A Light or Bold master project carries `structure` (choices copied from the Regular so outlines stay compatible); it is never saved.
- **Holds.** When a value asks for a shape that cannot be drawn, a generator clamps it and reports a hold in `limits`. Tests require no holds at the presets' Regular. Some remain in the humanist and geometric Bolds and the Light e, listed in `DECISIONS.md`, phase 9.

## What is left

Nothing in the phase table. Outside it:

1. **Two readouts from the plan's research section, not built:** a counter-area comparison across n, o, e and a, and the proof showing counter, letter space, word space and line space as one linked set of numbers. These are the most natural next build (a short phase 10).
2. **Alternates not built:** y with a hooked tail, u with a spur. Capitals have none.
3. **Snapshot branches** are only partly there: Save as duplicates a project, snapshots compare by A/B flip, but nothing branches from a snapshot.
4. **Open questions in `PLAN.md`** for the owner: a reference font behind the letter in the editor; Glyphs or Fontra for testing the UFO hand-off.
5. **Reviews by eye** from phases 5 to 9 are still waiting for the owner. The most likely changes: the question mark (can read like a glottal stop), ß, mark sizes on capitals, punctuation spacing, the Bold and Light the weight macro makes (1.6 and 0.55 times the Regular's stem), whether join thinning should start exaggerated.
6. **An unanswered question from the owner's review after phase 7:** he asked whether he could draw the defaults himself, or have them fitted to an existing open font. Three options were offered (more adjustment, save the current state as a preset, fit to an open font); no answer yet.
7. **Out of scope by design:** hinting, OpenType features beyond kerning, non-Latin scripts.

## Starting the next session

1. Read the owner's review notes, if any came back. They are the first task, as `PLAN.md` says.
2. `git log --oneline | head`, then `npm test` to confirm a clean start.
3. Work a phase with the workflow above, then copy the result to the Mac the way described.
