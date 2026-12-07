// Drawing aids (phase 10): what the editor keeps beside a letter that is not the letter.
// A sketch drawn over it with a pencil, which of its parts are locked or hidden while
// working, and the reference font shown behind it.
//
// None of this is part of the font. It is saved in its own file, `editor.json`, beside
// project.json, and nothing that builds, spaces or exports the font reads it: a project
// with a sketch on every letter exports the same bytes as one without.
//
// A sketch is in the letter's own frame (assemble.ts, Letter.shift), so it stays on the
// letter when the spacing changes.

/** One pencil stroke: its thickness and its points, x0, y0, x1, y1, ..., in font units. */
export interface Stroke {
  size: number;
  pts: number[];
}

export interface LetterAids {
  sketch?: Stroke[];
  /** Part instances that cannot be selected or changed in the editor. */
  locked?: string[];
  /** Part instances not drawn in the editor. They stay in the font. */
  hidden?: string[];
}

/** How the reference font is fitted to this one: by x-height, by cap height, or unit for unit. */
export type ReferenceFit = 'x' | 'cap' | 'em';

export interface Aids {
  version: 1;
  letters: Record<string, LetterAids>;
  /** Whether sketches are drawn, and the pencil's thickness. */
  sketch: { show: boolean; size: number };
  /** The font shown behind the letter: its file in the project folder. */
  reference?: { file: string; name: string; show: boolean; fit: ReferenceFit };
}

export const SKETCH_SIZE_DEFAULT = 6;
export const SKETCH_SIZE_RANGE = { min: 1, max: 200 };

export const defaultAids = (): Aids => ({ version: 1, letters: {}, sketch: { show: true, size: SKETCH_SIZE_DEFAULT } });

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const clampSize = (n: number) => Math.min(SKETCH_SIZE_RANGE.max, Math.max(SKETCH_SIZE_RANGE.min, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

function readStroke(raw: unknown): Stroke | null {
  if (!isObj(raw) || !Array.isArray(raw.pts) || raw.pts.length < 2 || raw.pts.length % 2 !== 0 || !raw.pts.every(isNum)) return null;
  return { size: clampSize(isNum(raw.size) ? raw.size : SKETCH_SIZE_DEFAULT), pts: (raw.pts as number[]).map(r1) };
}

const readKeys = (raw: unknown): string[] => (Array.isArray(raw) ? [...new Set(raw.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 64))].sort() : []);

/** A path inside the project folder's reference folder, and nothing else. */
const safeReferenceFile = (f: unknown): f is string => typeof f === 'string' && /^reference\/[\w .()-]{1,96}$/.test(f) && !f.includes('..');

/** Turn anything read from disk into valid aids. What is not understood is dropped. */
export function sanitizeAids(raw: unknown): Aids {
  const a = defaultAids();
  if (!isObj(raw)) return a;
  if (isObj(raw.letters)) {
    for (const [name, src] of Object.entries(raw.letters)) {
      if (!isObj(src)) continue;
      const l: LetterAids = {};
      const sketch = Array.isArray(src.sketch) ? src.sketch.map(readStroke).filter((s): s is Stroke => !!s) : [];
      if (sketch.length) l.sketch = sketch;
      const locked = readKeys(src.locked), hidden = readKeys(src.hidden);
      if (locked.length) l.locked = locked;
      if (hidden.length) l.hidden = hidden;
      if (Object.keys(l).length) a.letters[name] = l;
    }
  }
  if (isObj(raw.sketch)) {
    if (typeof raw.sketch.show === 'boolean') a.sketch.show = raw.sketch.show;
    if (isNum(raw.sketch.size)) a.sketch.size = clampSize(raw.sketch.size);
  }
  if (isObj(raw.reference) && safeReferenceFile(raw.reference.file)) {
    const fit = raw.reference.fit;
    a.reference = {
      file: raw.reference.file,
      name: typeof raw.reference.name === 'string' ? raw.reference.name.slice(0, 96) : raw.reference.file.slice('reference/'.length),
      show: raw.reference.show !== false,
      fit: fit === 'cap' || fit === 'em' ? fit : 'x',
    };
  }
  return a;
}

const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical);
  if (isObj(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v;
};

/** Stable text form, like the project's: the same aids write the same bytes. */
export function serializeAids(a: Aids): string {
  return JSON.stringify(canonical(a)) + '\n';
}

export function readAids(text: string): Aids {
  try {
    return sanitizeAids(JSON.parse(text));
  } catch {
    return defaultAids();
  }
}

/** A file name the reference font can be kept under in the project folder. */
export function referenceFileName(name: string): string {
  const clean = name.replace(/[^\w .()-]/g, '_').replace(/^\.+/, '').slice(-96);
  return `reference/${clean || 'reference.otf'}`;
}

function withLetter(a: Aids, letter: string, change: (l: LetterAids) => void): Aids {
  const l: LetterAids = { ...(a.letters[letter] ?? {}) };
  change(l);
  const letters = { ...a.letters };
  for (const k of ['sketch', 'locked', 'hidden'] as const) if (!l[k]?.length) delete l[k];
  if (Object.keys(l).length) letters[letter] = l;
  else delete letters[letter];
  return { ...a, letters };
}

// ---------- sketch ----------

/**
 * Fewer points for the same line (Ramer, Douglas and Peucker): a point is dropped when
 * it lies within `tolerance` of the line between its neighbours that are kept.
 */
export function simplify(pts: number[], tolerance = 0.75): number[] {
  const n = pts.length / 2;
  if (n <= 2) return pts.map(r1);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = pts[2 * a], ay = pts[2 * a + 1], bx = pts[2 * b], by = pts[2 * b + 1];
    const vx = bx - ax, vy = by - ay, len = Math.hypot(vx, vy);
    let far = -1, farD = tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = pts[2 * i] - ax, py = pts[2 * i + 1] - ay;
      const d = len < 1e-9 ? Math.hypot(px, py) : Math.abs(px * vy - py * vx) / len;
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(r1(pts[2 * i]), r1(pts[2 * i + 1]));
  return out;
}

export const sketchOf = (a: Aids, letter: string): Stroke[] => a.letters[letter]?.sketch ?? [];

/** Add a stroke to a letter's sketch, simplified. A stroke with no length is a dot: two points on one spot. */
export function addStroke(a: Aids, letter: string, stroke: Stroke): Aids {
  if (stroke.pts.length < 2) return a;
  let pts = simplify(stroke.pts);
  if (pts.length === 2) pts = [pts[0], pts[1], pts[0], pts[1]];
  return withLetter(a, letter, (l) => (l.sketch = [...(l.sketch ?? []), { size: clampSize(stroke.size), pts }]));
}

export function clearSketch(a: Aids, letter: string): Aids {
  if (!a.letters[letter]?.sketch) return a;
  return withLetter(a, letter, (l) => delete l.sketch);
}

/**
 * Rub out everything within `radius` of a point. A stroke that passes through the
 * circle is cut where it enters and leaves, so its two ends stay as strokes of their own.
 * Returns the same array when nothing was touched.
 */
export function eraseStrokes(strokes: Stroke[], x: number, y: number, radius: number): Stroke[] {
  let changed = false;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const reach = radius + s.size / 2;
    const inside = (px: number, py: number) => Math.hypot(px - x, py - y) <= reach;
    // Where the segment a to b crosses the circle, as shares of the way along, in order.
    const crossings = (ax: number, ay: number, bx: number, by: number): number[] => {
      const vx = bx - ax, vy = by - ay, fx = ax - x, fy = ay - y;
      const A = vx * vx + vy * vy;
      if (A < 1e-12) return [];
      const B = 2 * (fx * vx + fy * vy), C = fx * fx + fy * fy - reach * reach;
      const disc = B * B - 4 * A * C;
      if (disc <= 0) return [];
      const q = Math.sqrt(disc);
      return [(-B - q) / (2 * A), (-B + q) / (2 * A)].filter((t) => t > 1e-9 && t < 1 - 1e-9);
    };
    const runs: number[][] = [];
    let run: number[] = [];
    const end = () => {
      if (run.length >= 4) runs.push(run);
      run = [];
    };
    let touched = false;
    const n = s.pts.length / 2;
    for (let i = 0; i < n; i++) {
      const px = s.pts[2 * i], py = s.pts[2 * i + 1];
      const pin = inside(px, py);
      if (pin) touched = true;
      if (i > 0) {
        const ax = s.pts[2 * i - 2], ay = s.pts[2 * i - 1];
        const ain = inside(ax, ay);
        const ts = crossings(ax, ay, px, py);
        if (ts.length === 2 && !ain && !pin) {
          // The stroke passes right through the circle between two points.
          touched = true;
          run.push(r1(ax + (px - ax) * ts[0]), r1(ay + (py - ay) * ts[0]));
          end();
          run.push(r1(ax + (px - ax) * ts[1]), r1(ay + (py - ay) * ts[1]));
        } else if (ain !== pin && ts.length) {
          const t = ain ? ts[ts.length - 1] : ts[0];
          const cx = r1(ax + (px - ax) * t), cy = r1(ay + (py - ay) * t);
          if (pin) {
            run.push(cx, cy);
            end();
          } else run.push(cx, cy);
        }
      }
      if (!pin) run.push(px, py);
    }
    end();
    if (!touched) {
      out.push(s);
      continue;
    }
    changed = true;
    for (const pts of runs) out.push({ size: s.size, pts });
  }
  return changed ? out : strokes;
}

/** A letter's sketch with a spot rubbed out. */
export function eraseAt(a: Aids, letter: string, x: number, y: number, radius: number): Aids {
  const before = sketchOf(a, letter);
  const after = eraseStrokes(before, x, y, radius);
  if (after === before) return a;
  return withLetter(a, letter, (l) => (l.sketch = after));
}

// ---------- layers ----------

export const isLocked = (a: Aids, letter: string, key: string) => !!a.letters[letter]?.locked?.includes(key);
export const isHidden = (a: Aids, letter: string, key: string) => !!a.letters[letter]?.hidden?.includes(key);

/** Lock or unlock, hide or show, one part of a letter in the editor. */
export function setLayerFlag(a: Aids, letter: string, key: string, flag: 'locked' | 'hidden', on: boolean): Aids {
  const has = !!a.letters[letter]?.[flag]?.includes(key);
  if (has === on) return a;
  return withLetter(a, letter, (l) => {
    const set = new Set(l[flag] ?? []);
    if (on) set.add(key);
    else set.delete(key);
    l[flag] = [...set].sort();
  });
}

// ---------- undo ----------
// Only the drawing is undone: a locked layer or a hidden sketch is a setting, and stays
// as it is when a stroke is taken back.

/** Every letter's sketch: what one step of undo holds. */
export type Sketches = Record<string, Stroke[]>;

export function sketchesOf(a: Aids): Sketches {
  const out: Sketches = {};
  for (const [name, l] of Object.entries(a.letters)) if (l.sketch?.length) out[name] = l.sketch;
  return out;
}

/** The aids with every letter's sketch replaced, and nothing else touched. */
export function withSketches(a: Aids, sketches: Sketches): Aids {
  let next = a;
  for (const name of new Set([...Object.keys(a.letters), ...Object.keys(sketches)])) {
    const want = sketches[name];
    if ((a.letters[name]?.sketch ?? undefined) === want) continue;
    next = withLetter(next, name, (l) => {
      if (want?.length) l.sketch = want;
      else delete l.sketch;
    });
  }
  return next;
}
