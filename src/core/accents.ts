// Accented letters as components on anchors (phase 8, PLAN.md: "Accents as components
// on anchors").
//
// An accented letter is its base letter plus one mark, placed so that the mark's anchor
// lands on the base's: `_top` on `top` for marks above, `_bottom` on `bottom` for the
// cedilla. It keeps the base's spacing and kerning groups. The UFO keeps it as
// components, so a change to the e or to the acute reaches é without a rebuild.
//
// Marks are drawn twice: for the lowercase, at the x-height, and for the capitals
// (`.case`), flatter, at the cap height, where there is less room above. The i takes its
// marks on the dotless i, so the dot does not clash with them.

/** Combining marks: the character, and the name of its flatter capital form. */
export const MARKS = {
  grave: { char: '\u0300', caseName: 'gravecomb.case' },
  acute: { char: '\u0301', caseName: 'acutecomb.case' },
  circumflex: { char: '\u0302', caseName: 'uni0302.case' },
  tilde: { char: '\u0303', caseName: 'tildecomb.case' },
  dieresis: { char: '\u0308', caseName: 'uni0308.case' },
  ring: { char: '\u030a', caseName: 'uni030A.case' },
  caron: { char: '\u030c', caseName: 'uni030C.case' },
  cedilla: { char: '\u0327', caseName: 'uni0327.case' }, // no capital form is drawn: see MARK_GLYPHS
} as const;

export type MarkKind = keyof typeof MARKS;

/** Every mark glyph, lowercase forms then capital forms. The cedilla hangs below, where capitals need no other form. */
export const MARK_GLYPHS: readonly string[] = [
  ...Object.values(MARKS).map((m) => m.char),
  ...Object.values(MARKS).filter((m) => m.char !== '\u0327').map((m) => m.caseName),
];

/** The kind of mark a mark glyph is, and whether it is the capital form. */
export function markOf(name: string): { kind: MarkKind; cap: boolean } | undefined {
  for (const [kind, m] of Object.entries(MARKS) as [MarkKind, (typeof MARKS)[MarkKind]][]) {
    if (m.char === name) return { kind, cap: false };
    if (m.caseName === name) return { kind, cap: true };
  }
  return undefined;
}

const COMBINING: Record<string, MarkKind> = {
  '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'circumflex', '\u0303': 'tilde', '\u0308': 'dieresis',
  '\u030a': 'ring', '\u030c': 'caron', '\u0327': 'cedilla',
};

/** The accented letters of the Western set: base letter and marks, from Unicode's own decomposition. */
const LETTERS = 'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿŠšŽžŸ';

export const ACCENTED: Record<string, { base: string; marks: string[] }> = Object.fromEntries(
  [...LETTERS].map((c) => {
    const [base, ...rest] = [...c.normalize('NFD')];
    const cap = base !== base.toLowerCase();
    const marks = rest.map((m) => {
      const kind = COMBINING[m];
      // The cedilla hangs below the baseline, where capitals and lowercase share the room.
      return cap && kind !== 'cedilla' ? MARKS[kind].caseName : MARKS[kind].char;
    });
    return [c, { base: base === 'i' ? 'ı' : base, marks }];
  }),
);

/** Glyphs that are accented letters, in a stable order. */
export const ACCENTED_GLYPHS: readonly string[] = [...LETTERS];
