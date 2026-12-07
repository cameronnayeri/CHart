// A GPOS table with one kern feature, and a way to add a table to a compiled font
// (phase 8). opentype.js reads GPOS but does not write it, so the in-browser font gets
// its kerning here. Release fonts get theirs from fontmake, which builds the kern
// feature from the UFO's groups and kerning.
//
// The table is one lookup of glyph pairs (PairPos format 1). When its subtables are too
// large for 16-bit offsets they are reached through an extension lookup instead, so no
// offset can overflow however many pairs there are (opentype.js, which the tests read
// the live font with, does not read extension lookups, so they are used only then).
// The feature is registered for the default script and for Latin.

class Writer {
  bytes: number[] = [];
  u16(v: number) {
    this.bytes.push((v >> 8) & 0xff, v & 0xff);
  }
  i16(v: number) {
    this.u16(v < 0 ? v + 0x10000 : v);
  }
  u32(v: number) {
    this.bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  tag(t: string) {
    for (const c of t) this.bytes.push(c.charCodeAt(0));
  }
  get length() {
    return this.bytes.length;
  }
  /** Overwrite a 16-bit value written earlier (an offset filled in later). */
  set16(at: number, v: number) {
    this.bytes[at] = (v >> 8) & 0xff;
    this.bytes[at + 1] = v & 0xff;
  }
  set32(at: number, v: number) {
    this.bytes[at] = (v >>> 24) & 0xff;
    this.bytes[at + 1] = (v >>> 16) & 0xff;
    this.bytes[at + 2] = (v >>> 8) & 0xff;
    this.bytes[at + 3] = v & 0xff;
  }
}

/** One PairPos format 1 subtable for these first glyphs (sorted), each with its pairs sorted by second glyph. */
function pairPos(firsts: number[], sets: Map<number, [number, number][]>): number[] {
  const w = new Writer();
  w.u16(1); // posFormat
  const coverageAt = w.length;
  w.u16(0); // coverage offset, filled in below
  w.u16(0x0004); // valueFormat1: XAdvance
  w.u16(0); // valueFormat2: none
  w.u16(firsts.length);
  const setOffsetsAt = w.length;
  for (let i = 0; i < firsts.length; i++) w.u16(0);
  firsts.forEach((g, i) => {
    w.set16(setOffsetsAt + i * 2, w.length);
    const pairs = sets.get(g)!;
    w.u16(pairs.length);
    for (const [second, value] of pairs) {
      w.u16(second);
      w.i16(value);
    }
  });
  w.set16(coverageAt, w.length);
  w.u16(1); // coverage format 1
  w.u16(firsts.length);
  for (const g of firsts) w.u16(g);
  return w.bytes;
}

/** The GPOS table for these pairs of glyph indices. */
export function kernGpos(pairs: [number, number, number][]): Uint8Array {
  const sets = new Map<number, [number, number][]>();
  for (const [a, b, v] of pairs) {
    const v16 = Math.max(-32768, Math.min(32767, Math.round(v)));
    if (v16 !== 0) (sets.get(a) ?? sets.set(a, []).get(a)!).push([b, v16]);
  }
  for (const list of sets.values()) list.sort((x, y) => x[0] - y[0]);
  const firsts = [...sets.keys()].sort((x, y) => x - y);
  // Subtables of at most about 60 KB each, so their own 16-bit offsets fit.
  const groups: number[][] = [];
  let current: number[] = [], size = 0;
  for (const g of firsts) {
    const s = 6 + sets.get(g)!.length * 4;
    if (current.length && size + s > 60_000) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(g);
    size += s;
  }
  if (current.length) groups.push(current);
  const subtables = groups.map((gs) => pairPos(gs, sets));

  const w = new Writer();
  // Header.
  w.u16(1);
  w.u16(0);
  const scriptListAt = w.length;
  w.u16(0);
  const featureListAt = w.length;
  w.u16(0);
  const lookupListAt = w.length;
  w.u16(0);

  // Scripts: DFLT and latn, each with a default language system using feature 0.
  const scriptList = w.length;
  w.set16(scriptListAt, scriptList);
  const tags = ['DFLT', 'latn'];
  w.u16(tags.length);
  const scriptOffsetsAt: number[] = [];
  for (const t of tags) {
    w.tag(t);
    scriptOffsetsAt.push(w.length);
    w.u16(0);
  }
  for (const at of scriptOffsetsAt) {
    const script = w.length;
    w.set16(at, script - scriptList);
    w.u16(4); // default LangSys follows this 4-byte Script table
    w.u16(0); // no other language systems
    w.u16(0); // lookupOrder
    w.u16(0xffff); // no required feature
    w.u16(1);
    w.u16(0); // feature 0
  }

  // Features: kern.
  const featureList = w.length;
  w.set16(featureListAt, featureList);
  w.u16(1);
  w.tag('kern');
  w.u16(8); // feature table follows the 8-byte list
  w.u16(0); // featureParams
  w.u16(groups.length ? 1 : 0);
  if (groups.length) w.u16(0); // lookup 0

  // Lookups: one pair lookup (type 2), or an extension lookup (type 9) whose subtables
  // point at the pair subtables when they would not fit behind 16-bit offsets.
  const lookupList = w.length;
  w.set16(lookupListAt, lookupList);
  w.u16(groups.length ? 1 : 0);
  const direct = subtables.reduce((a, b) => a + b.length + 2, 0) + 6 + subtables.length * 2 < 60_000;
  if (groups.length && direct) {
    w.u16(4);
    const lookup = w.length;
    w.u16(2);
    w.u16(0);
    w.u16(subtables.length);
    const subOffsetsAt = w.length;
    for (let i = 0; i < subtables.length; i++) w.u16(0);
    subtables.forEach((bytes, i) => {
      w.set16(subOffsetsAt + i * 2, w.length - lookup);
      w.bytes.push(...bytes);
      while (w.length % 2) w.bytes.push(0);
    });
  } else if (groups.length) {
    w.u16(4); // the lookup follows this 4-byte list
    const lookup = w.length;
    w.u16(9);
    w.u16(0);
    w.u16(subtables.length);
    const subOffsetsAt = w.length;
    for (let i = 0; i < subtables.length; i++) w.u16(0);
    const extAt: number[] = [];
    subtables.forEach((_, i) => {
      const ext = w.length;
      w.set16(subOffsetsAt + i * 2, ext - lookup);
      w.u16(1); // posFormat
      w.u16(2); // the lookup type it extends: pair adjustment
      extAt.push(w.length);
      w.u32(0);
    });
    subtables.forEach((bytes, i) => {
      const ext = extAt[i] - 4;
      w.set32(extAt[i], w.length - ext);
      w.bytes.push(...bytes);
      while (w.length % 2) w.bytes.push(0);
    });
  }
  return Uint8Array.from(w.bytes);
}

/** Checksum of a table, as the font directory records it. */
function checksum(data: Uint8Array): number {
  let sum = 0;
  const padded = data.length % 4 ? new Uint8Array(data.length + (4 - (data.length % 4))) : data;
  if (padded !== data) padded.set(data);
  const view = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  for (let i = 0; i < padded.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
  return sum;
}

/** A compiled font with one more table (or one replaced), its directory and checksums rebuilt. */
export function addTable(font: ArrayBuffer, tag: string, data: Uint8Array): ArrayBuffer {
  const view = new DataView(font);
  const sfntVersion = view.getUint32(0);
  const n = view.getUint16(4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    const t = String.fromCharCode(view.getUint8(rec), view.getUint8(rec + 1), view.getUint8(rec + 2), view.getUint8(rec + 3));
    const offset = view.getUint32(rec + 8), length = view.getUint32(rec + 12);
    tables.set(t, new Uint8Array(font.slice(offset, offset + length)));
  }
  tables.set(tag, data);
  const tags = [...tables.keys()].sort();
  const count = tags.length;
  let pow = 1, log = 0;
  while (pow * 2 <= count) {
    pow *= 2;
    log++;
  }
  const headerSize = 12 + count * 16;
  let total = headerSize;
  for (const t of tags) total += tables.get(t)!.length + ((4 - (tables.get(t)!.length % 4)) % 4);
  const out = new Uint8Array(total);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, sfntVersion);
  ov.setUint16(4, count);
  ov.setUint16(6, pow * 16);
  ov.setUint16(8, log);
  ov.setUint16(10, count * 16 - pow * 16);
  // head.checkSumAdjustment is zeroed before the checksums are taken.
  const head = tables.get('head');
  if (head) new DataView(head.buffer, head.byteOffset).setUint32(8, 0);
  let offset = headerSize;
  tags.forEach((t, i) => {
    const d = tables.get(t)!;
    const rec = 12 + i * 16;
    for (let j = 0; j < 4; j++) ov.setUint8(rec + j, t.charCodeAt(j));
    ov.setUint32(rec + 4, checksum(d));
    ov.setUint32(rec + 8, offset);
    ov.setUint32(rec + 12, d.length);
    out.set(d, offset);
    offset += d.length + ((4 - (d.length % 4)) % 4);
  });
  if (head) {
    const headOffset = ov.getUint32(12 + tags.indexOf('head') * 16 + 8);
    ov.setUint32(headOffset + 8, (0xb1b0afba - checksum(out)) >>> 0);
  }
  return out.buffer;
}
