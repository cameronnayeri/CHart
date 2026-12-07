# Sans Typeface Builder: Build Plan

Dec 6, 2026 · Cameron Nayeri

## Summary

This is a local web app for drawing sans serif typefaces from shared parts. A shoulder, bowl, stem or terminal is defined once, and every letter that uses it updates when it changes. The target is a real text typeface tool: Glyphs-level results, with less manual repetition. In 3D terms it sits between Tinkercad and Blender, closer to Blender.

The plan is written to be handed to Claude Code phase by phase. Each phase ends in something usable and has checks that say when it is done.

### Decisions from the questionnaire

| Question | Decision |
| --- | --- |
| How letters are shaped | Hybrid. Parameters set up the system, then bezier points on shared parts refine it |
| How letters differ from the shared part | Linked, with per-letter offsets (m takes the n shoulder, narrower) |
| Export | Installable OTF and TTF first. Variable font once the system works |
| First character set | Lowercase a to z |
| Range of sans | Grotesque and humanist as proven targets, with controls open enough to push anywhere |
| Spacing | Automatic from the letter shapes, then adjusted by hand |
| Platform | Local web app in the browser, built with Claude Code as a proper project |
| Interface | Bare utility. No decoration. Light and dark mode |

### Out of scope for the first version

- Uppercase, figures, punctuation and accents (phases 7 and 8)
- Kerning pairs (phase 8)
- Variable font export and multiple masters (phase 9)
- Hinting, OpenType features beyond the basics, and non-Latin scripts

## Research: Cyrus Highsmith

Highsmith's central idea changes the architecture: a contour is the edge where a black shape and a white shape meet, and the white shapes deserve equal or greater attention. Most parametric font tools model a pen stroke with a thickness. This app treats that stroke only as scaffolding. The thing you edit is a part with an outer edge and an inner edge, and the counters and sidebearings are visible, measurable shapes.

I read his two Eye pieces, his Occupant Fonts design essays, and four interviews. Each row below is one idea and the feature it becomes.

| Idea in his writing | Source | What the app does with it |
| --- | --- | --- |
| A vector contour is an edge between black and white. You draw two shapes at once | [Counter intuition, Eye 90](https://www.eyemagazine.com/feature/article/counter-intuition), [Upstatement interview](https://medium.com/stories-from-upstatement/upstatement-talks-with-typographer-cyrus-highsmith-2be687e378c4) | A white-shape view (key W) fills counters and side spaces as solid shapes. Every part exposes its inner edge and outer edge separately |
| Giving the white shapes equal or greater focus tends to resolve balance and proportion | [Counter intuition](https://www.eyemagazine.com/feature/article/counter-intuition) | Counter-first controls. You can set counter width and stem weight and let letter width follow. A readout compares counter areas across n, o, e, a |
| The white in and around a letter forms its built-in spacing (glyph space), which is the structure of a paragraph | [Counter intuition](https://www.eyemagazine.com/feature/article/counter-intuition), [Print interview](https://www.printmag.com/featured/inside-cyrus-highsmith-s-new-book-a-typographic-classic-in-the-making/) | Spacing is computed from the counters from the first letter on. It is never a later cleanup stage |
| A type designer designs words, not letters: patterns of form and counterform, space and rhythm | [Space and rhythm, Eye 59](https://eyemagazine.com/feature/article/space-and-rhythm) | The word strip is always on screen. No view shows a letter alone unless you ask for it |
| When he sits down to draw a typeface he starts with lowercase n, o and e, because spacing can be worked out with them | [Upstatement interview](https://medium.com/stories-from-upstatement/upstatement-talks-with-typographer-cyrus-highsmith-2be687e378c4) | n, o and e are the control letters. They own most shared parts, and a new project opens on them |
| Letters can be built in a modular, non-calligraphic way. He cites Dwiggins's stencils, and his own Tick and Tock are kits of parts | [Space and rhythm](https://eyemagazine.com/feature/article/space-and-rhythm), [Occupant Fonts catalog](https://occupantfonts.com/articles/) | Parts are shapes, not pen strokes with a stroke order. This supports the whole premise of the app |
| Inside and outside curves can agree (Allium) or pull against each other (Prensa, after Dwiggins's Electra) | [Onions, Leeks, and Garlic](https://occupantfonts.com/articles/onions-leeks-and-garlic/), [Space and rhythm](https://eyemagazine.com/feature/article/space-and-rhythm) | An inside/outside agreement control on every round part. At zero the inner edge follows the outer. Away from zero the inner edge gets squarer or rounder than the outer |
| A perfectly symmetrical o looks stiff. Small asymmetries give letters direction and forward movement | [Onions, Leeks, and Garlic](https://occupantfonts.com/articles/onions-leeks-and-garlic/) | Round parts have stress offset and top/bottom weight bias, with a mirror check that flips a letter to expose the asymmetry |
| Letters have to agree enough to be a family and differ enough to be read | [Upstatement interview](https://medium.com/stories-from-upstatement/upstatement-talks-with-typographer-cyrus-highsmith-2be687e378c4) | Per-letter offsets on every shared part, plus an overlay that stacks related letters (n h u, o c e, i l) to check difference |
| Stroke angles and staggered endings on the n give Gasket a gentle horizontal momentum | [Every Typeface Needs a Story to Tell](https://occupantfonts.com/articles/every-typeface-needs-a-story-to-tell/) | Terminal angle and terminal length are per-part values with per-letter offsets |
| Weight, width and size changes need a strategy for how shapes change: caricature (Galliard, Prensa) or consistency (Univers, Scout) | [Transformations](https://occupantfonts.com/articles/transformations/) | Masters are a later phase, but parts store their values per master from day one so a strategy can be added without a rewrite |
| A text-size version gets a larger x-height, wider letters, looser spacing and larger interior whites | [Transformations](https://occupantfonts.com/articles/transformations/) | An optical-size macro moves those parameters together |
| Function drives the drawing. Imagine the real use, then judge the font by using it | [Counter intuition](https://www.eyemagazine.com/feature/article/counter-intuition), [Every Typeface Needs a Story to Tell](https://occupantfonts.com/articles/every-typeface-needs-a-story-to-tell/) | Each project stores a brief (use, target size). Proofs render at that size, and one key exports an installable font for testing in a real layout |
| Deriving a new design from an old one (cutting the serifs off Dispatch or Prensa) is a cheap trick that opens ideas | [Don't Forget To Floss](https://occupantfonts.com/articles/don-t-forget-to-floss/), [Space and rhythm](https://eyemagazine.com/feature/article/space-and-rhythm) | Duplicate project and snapshot branches are first-class, so experiments cost nothing |
| The kinds of space in a paragraph relate to each other, and seeing that relation comes before rules | [TypeThursday interview](https://medium.com/type-thursday/inside-paragraphs-6c7629d6d2b7) | The proof view shows counter, letter space, word space and line space as one linked set of numbers |

### Still to mine

These could not be read online. They are worth an hour before phase 3, because they may change the part list.

- [ ] Rewatch [Black Strokes and White Shapes](https://atypi.org/presentation/black-strokes-and-white-shapes/), his ATypI Paris 2023 talk on the typographic letter versus the handwritten one
- [ ] Reread the glyph space and letter space spreads in Inside Paragraphs and note the exact relations he draws between the spaces
- [ ] Pull your own notes and handouts from his RISD class, especially the order in which he had you draw letters
- [ ] Check whether his type design book, mentioned as in progress in [2016](https://occupantfonts.com/articles/reflections-on-inside-paragraphs/), has been published

## Research: existing tools

No current tool combines parameter setup, hand refinement of shared shapes, and automatic spacing. Each existing tool does one of the three well, and each failed or stalled on a specific point this plan avoids.

| Tool | How it works | Borrow | Avoid |
| --- | --- | --- | --- |
| [FontArk](https://typedrawers.com/discussion/comment/9030) (browser, beta from 2014) | You draw a centre-line skeleton and attach its nodes to a matrix that synchronises glyphs. A slider sets weight. Later versions let outline nodes move relative to skeleton nodes | Real-time editing across many glyphs. Outline nodes generated in pairs and tied to structure | The user wires the synchronisation by hand, which its own developer called hard to explain. Output had no optical corrections or kerning |
| [Prototypo](https://github.com/byte-foundry/prototypo) (2013 to 2020, open source) | Type designers built parametric templates. Users moved 30 or more sliders such as thickness, aperture and roundness | Parameters named after anatomy. Whole alphabet updates live | Sliders only. You could adjust a template but never touch a curve. The company [closed in 2020](https://mathey.notion.site/Prototypo-22a55139f0324a7eb82a67bbceaa3a58) |
| [Fontra](https://github.com/googlefonts/fontra) (active, open source) | Browser client with a local Python server. Variable components, UFO read and write, export through fontmake | The architecture: browser interface, local server, fontmake for compiling. UFO as the hand-off format | It is a general editor. Component links are set up manually per glyph |
| [HT Letterspacer](https://letterspacer.htfonts.com/) (open source) | Sets sidebearings from the amount of white area beside a glyph, using three parameters per master. The authors state the method can be ported to any language | The spacing algorithm, ported to TypeScript | Treating the result as final. Its own tutorial says it does not replace the designer |
| Glyphs smart components and metrics keys | Components carry their own sliders. A sidebearing can be keyed to another glyph, such as the left side of h to the left side of n | Keyed sidebearings, generated automatically from the part recipes | Manual setup for every glyph, which is the repetition this app removes |
| [Metafont](https://eyeondesign.aiga.org/a-shapeshifting-typeface-for-an-era-of-responsive-design/) (Knuth, 1977) | Letters are equations around a pen. Parameters regenerate the whole font | Proof that one parameter set can drive a full typeface | Code as the interface, and a pen as the model of a letter |
| [opentype.js](https://github.com/opentypejs/opentype.js) | JavaScript library that writes an OTF in the browser | Instant font builds for the live proof | Using it for release files. It does not remove overlaps, and its variable font support needs checking in phase 0 |

The position this app takes: links between letters are built into the part recipes, so nothing is wired by hand. Parameters get you to a coherent alphabet fast. Bezier refinement on the shared part gets you to a good one.

## Core model

A letter is a recipe of parts, a part is a shape with an outer edge and an inner edge, and every value resolves through four levels. Change a value at any level and everything below it follows.

### The four levels

1. **Metrics and weight.** x-height, ascender, descender, overshoot, stem weight, contrast, nominal width. One set per font.
2. **Traits.** The shared character of the curves: tension, how deep a curve joins a stem, how much it thins at the join, stress, inside/outside agreement, terminal style. The arch and the bowl both read these, which is how the shoulder of the n shapes the bowl of the b.
3. **Parts.** Stem, arch, bowl, round, hook, crossbar, diagonal, spine, dot. Each part has its own parameters, and each parameter defaults to a formula of levels 1 and 2.
4. **Letters.** A recipe (which parts, where, mirrored or rotated) plus offsets.

```
1. Metrics and weight    x-height, stem weight, contrast, counter width
          |
2. Traits                tension, join depth, join thinning, aperture, terminals
          |
     +----+---------------+----------------+
     |                    |                |
3. Part: arch         Part: round      Part: bowl
   designed on n      designed on o    designed on b
     |                    |                |
4. n h m r u          o c e            b d p q
     |
   m adds an offset: width -70
```

Editing a trait changes every part that reads it. Editing a part changes every letter that uses it. An offset stays with its letter. The diagram shows 3 of the 9 parts.

### How a value resolves

Each level stores only its difference from the level above.

```
value = part default (formula of metrics and traits)
      + part adjustment   (applies to every letter using the part)
      + letter offset     (applies to one letter)
```

Example: the arch width resolves to 520 on the n. The m carries a letter offset of -70, so its arches are 450. Widen the n arch to 540 and the m becomes 470 without being touched. Delete the offset and the m returns to 540.

### What a part is

- A generator: a pure function from resolved parameters to two edges, outer and inner, as cubic beziers.
- The edges are built directly. They are not a centre line with a thickness, so the inner edge can be squarer, rounder or more tilted than the outer edge.
- Every part type has a fixed list of named nodes, for example `arch.outer.apex`, `arch.inner.apex`, `arch.inner.join`. Every instance of the part has the same nodes.
- Nodes sit at curve extremes with horizontal or vertical handles, which is what font formats and other editors expect.

### How a letter uses a part

An instance can be placed, mirrored, rotated 180 degrees, or clipped. The u is the n arch rotated. The d, p and q are the b bowl mirrored and rotated. The r is the arch clipped with a terminal. The c is the round clipped at the aperture. Resizing goes through parameters and never through geometric scaling, so stems keep their weight.

### Hand refinement

- Dragging a node or handle stores a delta from the generated position. It never stores an absolute position.
- Deltas live in the part's own frame, normalised to its width and height, so they scale when the part changes size.
- When a parameter changes, the generator runs again and the deltas are reapplied. Hand edits survive parameter changes.
- Every edit has a scope. A plain drag edits the part, so every letter using it follows. Alt-drag edits this letter only and is stored as a letter-level delta.
- Any node, part or letter can be reset to its inherited state.
- The first version does not add or remove nodes by hand. A fixed node list keeps instances compatible and makes interpolation between masters possible later. A shape that needs another node gets it in the generator.

### Propagation

The recipes tell the app which letters use which part. A change rebuilds only those letters, and the word strip and letter grid redraw in the same frame. The target is a full lowercase rebuild in under 16 ms.

## Part library and lowercase recipes

Nine parts and two treatments cover the lowercase. Each part belongs to one control letter, which is where you design it, and the other letters inherit it.

### Parts

| Part | What it is | Designed on | Inherited by |
| --- | --- | --- | --- |
| Stem | Vertical stroke between two metric lines | n | Every letter with a straight |
| Arch | Curve that leaves a stem and lands on a second stem (the shoulder) | n | h, m, r, u |
| Round | Closed oval with an outer and an inner edge | o | c, e |
| Bowl | Half round joined to a stem at top and bottom | b | d, p, q, a, g |
| Hook | Tight arch that ends in a terminal | j | f, t, a, g, optional tails on l and y |
| Crossbar | Horizontal bar | e | f, t |
| Diagonal | Straight stroke at an angle, with optional thinning at the vertex | v | w, x, y, k, z |
| Spine | The s curve. Reads traits only | s | none |
| Dot | Tittle | i | j, later punctuation |

### Treatments

A treatment is not a shape. It is a rule applied wherever its condition occurs.

- **Terminal.** How an open stroke ends: cut angle (horizontal, vertical, or perpendicular to the stroke), and how far the stroke runs before the cut. Horizontal cuts with a closed aperture read as grotesque. Perpendicular cuts with an open aperture read as humanist. Applies to c, e, s, a, r, f, j, t, y.
- **Join.** How a curve meets a stem: how deep it branches and how much it thins. Applies to every arch, bowl and hook.

### Recipes, in build order

| Group | Letters | Recipe |
| --- | --- | --- |
| 1. Control letters | n, o, e | n is stem + arch. o is round. e is round clipped at the aperture + crossbar + terminal |
| 2. Arch family | h, m, r, u | h is ascender stem + arch. m is stem + two arches. r is stem + clipped arch + terminal. u is the n rotated 180 degrees |
| 3. Round family | c | Round clipped at the aperture + two terminals |
| 4. Bowl family | b, d, p, q | Stem + bowl, mirrored and rotated |
| 5. Stems and hooks | i, l, j, f, t | i is stem + dot. l is ascender stem. j is descender stem + hook + dot. f is ascender stem + hook + crossbar. t is stem + crossbar + hook |
| 6. Complex | a, g, s | a is stem + small bowl + a hook that forms the top. g is bowl + stem + hook. s is spine + two terminals |
| 7. Diagonals | v, w, x, y, z, k | Diagonals joined at vertices. z adds two horizontals. k adds an ascender stem |

### Alternates

A letter can hold more than one recipe and you pick one per font: double-storey or single-storey a, l plain or tailed, t with or without the bottom hook, y with a straight or hooked tail, u with or without a spur. Double-storey g is left for later because it shares almost nothing.

### Default offsets shipped with every new font

These conventions are built in as starting offsets so the first render already looks plausible. All of them are editable.

- m arches narrower than the n arch
- r arch narrower than the n arch
- u slightly narrower than n
- Bowls of b, d, p, q slightly narrower than o
- c narrower than o
- Rounds overshoot the baseline and x-height
- Horizontal strokes thinner than vertical strokes
- e crossbar above the middle of the x-height
- t stem shorter than the ascender
- Dot wider than the stem

## Parameter set

The first version has about 40 parameters across the four levels, with 13 shown by default and the rest behind an All toggle. Every parameter is named after anatomy, takes a typed number, and has a soft range with no hard cap.

| Level | Parameter | Unit | What it controls | Default view |
| --- | --- | --- | --- | --- |
| Metrics | x-height, ascender, descender | font units | Vertical proportions | Yes |
| Metrics | Overshoot | font units | How far rounds pass the baseline and x-height | No |
| Weight | Stem weight | font units | Thickness of vertical strokes | Yes |
| Weight | Contrast | ratio | Horizontal stroke thickness relative to the stem. 1.0 is monoline | Yes |
| Proportion | Counter width | font units | The white between the two stems of the n. Letter width follows from it | Yes |
| Proportion | Round ratio | ratio | Width of the o counter relative to the n counter | No |
| Trait | Tension | 0 to 1 | How square the curves are, from circular to superelliptical | Yes |
| Trait | Inside/outside agreement | -1 to 1 | Inner edge squarer or rounder than the outer edge. 0 means they match | Yes |
| Trait | Stress angle | degrees | Rotation of the thin points on rounds | No |
| Trait | Top/bottom bias | ratio | Shifts weight and width toward the top or bottom of rounds | No |
| Trait | Join depth | ratio of x-height | How far down the stem an arch or bowl branches | Yes |
| Trait | Join thinning | ratio | How much a curve thins where it meets a stem | Yes |
| Trait | Aperture | ratio | How open c, e, a and s are | Yes |
| Trait | Terminal angle | degrees, or perpendicular | Cut angle of open stroke ends | Yes |
| Trait | Terminal reach | ratio | How far a stroke runs before it is cut | No |
| Part: arch | Width, apex shift, landing weight | units, ratio | Counter width of this arch, where the top sits, weight of the stem it lands on | No |
| Part: round | Width, tension offset | units, ratio | Local changes to the o | No |
| Part: bowl | Width, top join, bottom join | units, ratio | Bowl width and separate join depth at top and bottom | No |
| Part: hook | Reach, depth | font units | How far the hook travels sideways and vertically | No |
| Part: crossbar | Height, weight, overhang | units | Bar position and size on e, f, t | No |
| Part: diagonal | Vertex thinning, vertex overshoot | ratio, units | Weight loss and overshoot where diagonals meet | No |
| Part: spine | Slope, top/bottom balance | degrees, ratio | Shape of the s | No |
| Part: dot | Size, gap, shape | units | Tittle size, distance above the stem, round or square | No |
| Part: stem | Weight offset, top cut | units, degrees | Ascender stems heavier or lighter, flat or angled tops | No |
| Letter | Offset on any inherited value | same as source | One letter differs from the part | Per letter |
| Letter | Recipe alternate | choice | Which construction this letter uses | Per letter |
| Spacing | Area, depth, zone overshoot | units | The three inputs of the spacing engine | Yes (area) |
| Spacing | Word space | font units | Width of the space character | No |

### Presets and macros

- A preset is a saved set of metrics and trait values. The app ships two: a grotesque start (closed aperture, horizontal terminals, low contrast) and a humanist start (open aperture, perpendicular terminals, more contrast, shallower joins).
- A macro is one control that moves several parameters by a rule. Planned macros: weight (stem weight, contrast, counter width and spacing together) and optical size (x-height, width, spacing and interior whites together, following the Allium Text changes Highsmith describes).
- New parameters are cheap to add. Each is one entry in a schema file with name, unit, level, default formula and soft range, and the interface is generated from that file.

## Spacing

Sidebearings are computed from the white area beside each letter, tied to the size of the n counter, and recomputed on every change. Spacing exists from the first n and o and is adjusted alongside the shapes.

### The engine

The method is a TypeScript port of [HT Letterspacer](https://letterspacer.htfonts.com/tutorial/en.html).

1. Take a horizontal zone. For lowercase it runs from the baseline to the x-height, plus a small overshoot.
2. On each side of the letter, measure the white area between the letter's edge and a vertical line, inside the zone.
3. Ignore white that sits deeper than a set depth from the letter's outermost edge. This stops open letters like c and r from absorbing too much space.
4. Move the vertical line until the measured area equals the target area. That line is the sidebearing.

### Tied to the counters

The target area is stored as a ratio of the n counter area, called the space ratio. Open the counters and the spacing opens with them. Tighten the space ratio and the whole font tightens evenly. This follows Highsmith's point that the white in and around a letter forms its built-in spacing: the white inside the letters and the white between them are set in relation to each other.

### Linked sides

Sides built from the same part share one value, with no setup.

| Side class | Members |
| --- | --- |
| x-height stem, left | n, m, r, i, j, p, u |
| Ascender stem, left | b, h, k, l |
| Stem, right | i, l, d, q, u. The right of n, m, h is its own class, because an arch lands there |
| Round, left | o, c, e, d, q |
| Round, right | o, b, p |
| Unique | a, s, f, t, g, both sides of the diagonals, right of c, e, r, k |

The engine runs once per class on its control letter and once per unique side. Each letter side can then carry its own offset, using the same inherit-plus-offset rule as the shapes.

### Working with it

- Sidebearings show as filled shapes in the white-shape view, next to the counters, so the two can be compared by eye.
- Each sidebearing can be dragged directly in the word strip. The drag is stored as an offset on that letter or, with a modifier key, on the whole class.
- Control strings are generated for the selected letter: `nnxnn ooxoo` with x replaced.
- The word strip also draws real words from a built-in list, filtered to the letters that exist so far. With only n, o and e you already get none, neon, noon, one.
- A rhythm strip under the words shows stem and gap widths as alternating bars, which makes uneven spacing visible without reading.
- Word space starts as a ratio of the n counter width and is editable. Line spacing is a proof setting only.

### Limits

The engine gives a consistent starting point, not a finished fit. Expect to adjust unique sides by eye. Kerning pairs come in phase 8 and reuse the side classes as kerning groups.

## Workflow and interface

The app is one screen with five regions, text labels only, and a light and a dark theme. Nothing on screen is decorative.

### Layout

```
+------------+------------------------------+-----------+
| Parameters | Editor: selected letter      | Letters   |
|            |                              | a to z    |
| Font       |                              |           |
| Traits     +------------------------------+           |
| Part       | Word strip and rhythm strip  |           |
| Letter     |                              |           |
+------------+------------------------------+-----------+
| Proof: real text at real sizes (collapsible)          |
+-------------------------------------------------------+
```

| Region | Shows | You do |
| --- | --- | --- |
| Parameters | Four groups in level order: Font, Traits, Part, Letter. Each row has a name, a number, the inherited value in grey, and a mark when it differs | Type, scrub or arrow-key a value. Click the mark to reset. Filter rows by typing. Switch between the default set and All |
| Editor | The selected letter, large, with metric lines, nodes and handles. The part under the cursor is outlined and named, with the letters that share it | Drag nodes and handles. Click a part to load it in the Part group |
| Word strip | Editable text in the current font, with sidebearings and the rhythm strip | Type test words. Drag sidebearings. Click a letter to select it |
| Letters | Every letter, live. Letters affected by the current edit are marked, and letters carrying offsets are marked differently | Click to select. See at a glance what an edit touched |
| Proof | A paragraph and a size waterfall set in the compiled font | Read it. Change size, line spacing and text |

### Interaction rules

- A drag edits this letter only. With the editor's switch on Shared it edits the part, so every letter using it follows. (Changed in phase 10: the plan first had a plain drag edit the part and Alt-drag edit one letter.)
- Number fields accept typing, arrow keys (1 unit, or 10 with Shift) and drag-to-scrub.
- Undo and redo cover every change, with no limit, and persist with the project.
- A snapshot names the current state. One key flips between the current state and a snapshot for A/B comparison.
- A status line at the bottom names what is under the cursor and its measurements: stem thickness, counter width, sidebearing.

### View keys

| Key | View |
| --- | --- |
| W | White shapes: counters and sidebearings filled, letters empty |
| O | Overlay: related letters stacked on the selected one (n h u, o c e, b d p q) |
| M | Mirror: flips the selected letter to expose asymmetry |
| R | Rhythm strip on or off |
| G | Metric lines and guides on or off |
| Space | Hide nodes and show filled letters only |

### Visual rules

- System interface font for labels, monospace for numbers. One size, one weight.
- Each theme has a background colour, a foreground colour, one colour for selection and one for values that differ from inherited.
- 1 px lines. No shadows, gradients, rounded corners, icons, animation or emoji.
- Dark mode follows the operating system and has a manual toggle. Both themes are CSS variables that the canvas also reads.
- No dialogs except file open and save. No tour, no tips, no empty-state illustrations.

### A working session

1. Start a font from the grotesque preset, the humanist preset or blank. Write the brief: what it is for and at what size.
2. Set x-height, stem weight and counter width while looking at `nnoonon` in the word strip.
3. Shape the arch on the n and the round on the o. Set tension, join depth and inside/outside agreement. Check the white-shape view.
4. Adjust the space ratio until `nnoonoon` reads evenly.
5. Add e. Open h, m, r, u, which already exist from the n. Adjust their offsets.
6. Continue group by group: c, then b d p q, then stems and hooks, then a g s, then diagonals.
7. Read the proof at the brief's size. Export, test in a real layout, take a snapshot, and go back to step 3.

## Technical architecture

Everything interactive runs as TypeScript in the browser, and a small local server handles files and release builds. The core is a pure function from a project file to outlines and metrics, with no interface code in it.

### Stack

| Layer | Choice | Reason |
| --- | --- | --- |
| Language and build | TypeScript, Vite | A typed parameter schema catches mistakes early. Reload is instant |
| Interface | Plain DOM and Canvas 2D. No framework, no CSS library | The interface is a few panels generated from the schema. Fewer dependencies, nothing to restyle |
| Core | Pure TypeScript modules with no DOM access | Testable in isolation. Can run in Node for batch builds |
| Live font | opentype.js builds an OTF in memory, loaded through the FontFace API | The proof is real browser text in the real font, rebuilt a moment after each edit |
| Geometry | Own bezier utilities, plus one boolean library for overlap removal and area measurement | The choice between paper.js and Skia PathOps (CanvasKit) is a phase 0 spike |
| Local server | Small Node process | Reads and writes the project folder. Runs release builds |
| Release build | Export UFO, compile with fontmake | The same route Fontra uses. fontmake removes overlaps, makes TTF outlines and later builds variable fonts |
| Tests | Vitest for the core. fontTools for checking compiled fonts | Geometry bugs are caught by tests, not by eye |
| Storage | A project folder: `project.json`, `snapshots/`, `exports/` | Plain files. Works with git. Nothing hidden in the browser |

### Pipeline

1. `project.json` holds metrics, traits, part adjustments, node deltas, recipes, letter offsets and spacing.
2. **Resolve** turns the four levels into final values for every part instance.
3. **Generate** runs each part's generator and applies node deltas.
4. **Assemble** places, mirrors, rotates and clips part instances into letters.
5. **Space** computes sidebearings and advance widths.
6. The result feeds three outputs: the canvas, the in-memory OTF for the proof, and the UFO for release builds.

Steps 2 to 5 are cached per part instance, keyed by resolved values, so an edit recomputes only what changed.

### Modules

| Module | Responsibility |
| --- | --- |
| `schema` | Parameter definitions: name, unit, level, default formula, soft range, default-view flag |
| `resolve` | Inherit-plus-offset resolution across the four levels |
| `parts` | One generator per part, each with its named node list |
| `assemble` | Recipes, transforms, clipping, alternates |
| `spacing` | Area engine, side classes, word space |
| `export` | opentype.js builder and UFO writer |
| `ui` | Parameter panel, editor canvas, word strip, letter grid, proof |
| `server` | File access and the fontmake runner |

### Project file

```json
{
  "version": 1,
  "brief": { "use": "book text", "size": 10 },
  "metrics": { "upm": 1000, "xHeight": 500, "ascender": 740, "descender": -220 },
  "weight": { "stem": 84, "contrast": 0.86 },
  "traits": { "tension": 0.58, "joinDepth": 0.3, "aperture": 0.4 },
  "parts": {
    "arch": { "adjust": { "apexShift": 0.04 }, "nodes": { "inner.apex": { "dx": 0.01, "dy": -0.02 } } }
  },
  "letters": {
    "m": { "recipe": "default", "offsets": { "arch.width": -70 }, "spacing": { "right": -4 } }
  },
  "spacing": { "spaceRatio": 0.42, "depth": 0.15, "zoneOvershoot": 0.1 }
}
```

### Engineering rules

- The core never imports interface code.
- Every generator returns closed contours with consistent direction and nodes at extremes.
- Property tests sweep every parameter across its soft range and well past it, asserting no invalid numbers, no inverted shapes and no stroke thinner than a set minimum.
- Golden tests store the full lowercase outlines of both presets and fail on any unintended change.
- A performance test fails if a full lowercase rebuild takes longer than 16 ms.
- The project file carries a version number, and every format change ships with a migration.

## Build phases

The first version is complete at the end of phase 6: a full lowercase, hand-refinable, spaced, and exported as installable OTF and TTF. Each phase ends in something you can use and has checks that decide when it is done.

| Phase | Build | Done when |
| --- | --- | --- |
| 0. Foundations and spikes | Vite and TypeScript project with tests. Canvas drawing one hardcoded n. opentype.js export of that n. Local server writing files. UFO export compiled by fontmake. Boolean library spike on union and area | An OTF with one n installs and types in a text editor. fontmake builds the same glyph from the UFO. The boolean library choice is written down with its test results |
| 1. n and o from parameters | Schema, resolver, generators for stem, arch and round. Parameter panel generated from the schema. Editor canvas, word strip, white-shape view, dark mode | Every default-view parameter redraws n and o live. Property tests pass on the three generators. Rebuild stays under 16 ms |
| 2. Spacing and live proof | Area engine, space ratio, sidebearing display and drag, rhythm strip, in-memory OTF through FontFace, proof region, filtered word list | `nnoonoon` stays even from stem weight 40 to 200 with no manual spacing, measured as gap areas within a tolerance set in this phase. The proof updates within 300 ms of an edit |
| 3. Propagation and offsets | Recipes, mirror, rotate and clip transforms. Letters e, c, h, m, r, u. Letter grid, letter offsets, inherited and changed marks, reset, affected-letter marks, overlay view | Widening the n arch updates h, m, r, u in the same frame. The m keeps its offset. Removing the offset restores inheritance. Tests cover the resolution order |
| 4. Hand refinement | Node and handle dragging, deltas stored in the part frame, part scope and letter scope, undo and redo, snapshots with A/B flip, mirror view, status-line measurements | A node dragged on the n arch moves h, m, r, u. Changing stem weight afterwards keeps the edit. Alt-drag on m changes only m. Undoing 200 steps returns a byte-identical project |
| 5. Full lowercase and presets | Generators for bowl, hook, crossbar, diagonal, spine and dot. Remaining recipes and alternates. Terminal and join treatments. Default offsets. Grotesque and humanist presets. Side classes for every letter | a to z exists in both presets. Golden tests are stored. Your review: each preset reads as its genre at 12 pt and at 72 pt |
| 6. Files, export and proofing | Project folder save and load, autosave, file version and migration. Release OTF and TTF through fontmake with overlaps removed. UFO export. Font naming. Waterfall, paragraph and print proofs. Parameter filter and All toggle | Exported fonts install on macOS and Windows and pass fontTools checks. The UFO opens in Glyphs or Fontra with matching outlines and spacing. A project reopens identically. One page of real text is set in a layout app |
| 7. Uppercase and figures | Cap metrics, cap parts and recipes for A to Z, figures 0 to 9, a cap-to-lowercase weight relation, spacing zones for caps | A to Z and 0 to 9 exist in both presets and proof evenly beside the lowercase |
| 8. Punctuation, accents, kerning | Punctuation from dot, stem and hook parts. Accents as components on anchors. Kerning with side classes as groups, edited in the word strip, exported as a kern feature | Basic Latin and Western European accents are covered. Kerning works in the exported font |
| 9. Masters and variable font | A second master storing its own values and deltas. Interpolation. A rule per trait for how it changes with weight (consistent or exaggerated). Weight and optical-size macros. Designspace export and a variable TTF through fontmake | A Light to Bold variable font exports and interpolates without kinks. Each trait's weight rule can be switched and the difference is visible |
| 10. The letter editor (added after phase 9, at the owner's request) | Parts as layers that can be selected, locked and hidden. Points, edges and whole shapes selected and moved, one or several. This letter only by default, with a switch for the shared part. Zoom and pan, nudging, typed x and y, smooth handles, snapping with guides. A sketch layer and a reference font, kept outside the project | A plain drag changes one letter and the switch spreads it. A locked layer cannot be changed and a hidden one stays in the font. A dragged point lands exactly on a line it snaps to. A sketch changes no outline, spacing or exported byte |

### Running this with Claude Code

- Keep this file in the repository root as `PLAN.md`.
- Give Claude Code one phase at a time. Have it write the tests for the Done-when column first, then build until they pass.
- At the end of each phase, review by eye in the app and list what looks wrong. Those notes become the first task of the next session.
- Keep a `DECISIONS.md` in the repository for choices made along the way, starting with the phase 0 spike results.
- Do not start a phase until the previous one passes its checks. Phases 3 and 4 depend on the phase 1 model being right, and changing it later is expensive.

## Risks and open questions

The largest risk is that generated letters look generic, which is what limited Prototypo. The hand refinement layer in phase 4 and the by-eye review at the end of every phase exist to prevent that.

| Risk | Why it matters | Response |
| --- | --- | --- |
| Letters look mechanical | Parameters alone produce average shapes | Refinement on shared parts from phase 4. Inside/outside control. Review gate each phase |
| Hand edits distort after large parameter changes | A delta made at stem weight 80 may look wrong at 160 | Deltas normalised to the part frame. A mark on edits made far from the current values. Reset per node. Tested in phase 4 |
| s, a, g and the diagonals do not break into shared parts cleanly | They are the letters with the least in common | They read the traits but have their own generators. Expect more hand work on them |
| A fixed node list blocks some shapes, such as ink traps | The first version cannot add nodes by hand | Options inside the generator add nodes. Anything further is finished in Glyphs or Fontra through the UFO |
| Boolean operations on curves are fragile | Overlap removal and area measurement depend on them | Phase 0 spike. The live preview does not need them. Release builds use fontmake |
| Automatic spacing is only a starting point | Unique sides and open letters need judgement | Per-side offsets and direct dragging in the word strip |
| fontmake needs a Python setup | Installation differs by operating system | Verified in phase 0. The in-browser OTF export always works without it |
| Scope grows toward a full font editor | The target is easier and faster than Glyphs, not equal to it | 13 parameters in the default view. Each phase has a gate. Finishing work goes through UFO |

### Open questions

- [ ] Which operating system is the main machine? It decides how fontmake is installed in phase 0.
- [x] Should the editor show a reference font behind the letter for comparison? Yes: built in phase 10, from any font file.
- [ ] Double-storey or single-storey a as the default in each preset?
- [ ] Do you have Glyphs available to test the UFO hand-off, or should Fontra be the test target?
- [ ] Geometric sans was not selected as a target. Should a geometric preset be added after phase 6?
- [ ] What is the app called? The repository and exported font metadata need a name.

## Sources

All pages were opened on 6 December 2026.

### Cyrus Highsmith

- [Counter intuition](https://www.eyemagazine.com/feature/article/counter-intuition), Cyrus Highsmith, Eye 90, 2015
- [Space and rhythm](https://eyemagazine.com/feature/article/space-and-rhythm), Jan Middendorp, Eye 59, 2006
- [Upstatement Talks with Typographer Cyrus Highsmith](https://medium.com/stories-from-upstatement/upstatement-talks-with-typographer-cyrus-highsmith-2be687e378c4), 2019
- [Inside Paragraphs: An Interview with Cyrus Highsmith](https://medium.com/type-thursday/inside-paragraphs-6c7629d6d2b7), TypeThursday, 2016
- [Inside Cyrus Highsmith's New Book](https://www.printmag.com/featured/inside-cyrus-highsmith-s-new-book-a-typographic-classic-in-the-making/), Print, 2012
- [Onions, Leeks, and Garlic](https://occupantfonts.com/articles/onions-leeks-and-garlic/), Occupant Fonts, 2017
- [Transformations](https://occupantfonts.com/articles/transformations/), Occupant Fonts, 2018
- [Every Typeface Needs a Story to Tell](https://occupantfonts.com/articles/every-typeface-needs-a-story-to-tell/), Occupant Fonts, 2016
- [Don't Forget To Floss](https://occupantfonts.com/articles/don-t-forget-to-floss/), Occupant Fonts, 2024
- [Reflections on Inside Paragraphs](https://occupantfonts.com/articles/reflections-on-inside-paragraphs/), Occupant Fonts, 2016
- [Occupant Fonts articles and catalog](https://occupantfonts.com/articles/)
- [Black Strokes and White Shapes](https://atypi.org/presentation/black-strokes-and-white-shapes/), ATypI Paris 2023 (abstract only, video not watched)

### Tools and methods

- [FontArk discussion](https://typedrawers.com/discussion/comment/9030), TypeDrawers, 2014
- [Prototypo source](https://github.com/byte-foundry/prototypo) and [project history](https://mathey.notion.site/Prototypo-22a55139f0324a7eb82a67bbceaa3a58)
- [Fontra](https://github.com/googlefonts/fontra)
- [HT Letterspacer](https://letterspacer.htfonts.com/) and its [tutorial](https://letterspacer.htfonts.com/tutorial/en.html)
- [opentype.js](https://github.com/opentypejs/opentype.js)
- [A Shapeshifting Typeface for an Era of Responsive Design](https://eyeondesign.aiga.org/a-shapeshifting-typeface-for-an-era-of-responsive-design/), AIGA Eye on Design

The notes on Glyphs smart components and metrics keys come from general knowledge of the app and were not checked against its documentation.
