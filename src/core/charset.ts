// The character set (phase 8) and production glyph names.
//
// Basic Latin is U+0020 to U+007E. Western European is the Windows Western code page,
// 1252: ISO Latin-1 (U+00A0 to U+00FF) and the 27 characters 1252 adds in the range
// 0x80 to 0x9F. Together they cover English, French, German, Spanish, Portuguese,
// Italian, Dutch, the Scandinavian languages, Icelandic and Finnish, with the
// typographic quotes and dashes of real text.
//
// A glyph's name in the model is its character (`é`), or, for a glyph with no code
// point of its own, a descriptive name (`acutecomb.case`). Fonts get production names,
// from the Adobe Glyph List where it has one (`eacute`), `uniXXXX` otherwise.

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));

export const BASIC_LATIN: readonly string[] = range(0x20, 0x7e);

/** What 1252 adds to Latin-1, in code page order. */
const CP1252_EXTRA = [
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
].map((c) => String.fromCodePoint(c));

export const WESTERN: readonly string[] = [...range(0xa0, 0xff), ...CP1252_EXTRA];

/** Every character the font has to cover. */
export const REQUIRED_CHARS: readonly string[] = [...BASIC_LATIN, ...WESTERN];

/** Production names, Adobe Glyph List where it names the character. */
const AGL: Record<string, string> = {
  ' ': 'space', '!': 'exclam', '"': 'quotedbl', '#': 'numbersign', $: 'dollar', '%': 'percent', '&': 'ampersand', "'": 'quotesingle',
  '(': 'parenleft', ')': 'parenright', '*': 'asterisk', '+': 'plus', ',': 'comma', '-': 'hyphen', '.': 'period', '/': 'slash',
  0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine',
  ':': 'colon', ';': 'semicolon', '<': 'less', '=': 'equal', '>': 'greater', '?': 'question', '@': 'at',
  '[': 'bracketleft', '\\': 'backslash', ']': 'bracketright', '^': 'asciicircum', _: 'underscore', '`': 'grave',
  '{': 'braceleft', '|': 'bar', '}': 'braceright', '~': 'asciitilde',
  ' ': 'uni00A0', '¡': 'exclamdown', '¢': 'cent', '£': 'sterling', '¤': 'currency', '¥': 'yen', '¦': 'brokenbar', '§': 'section',
  '¨': 'dieresis', '©': 'copyright', ª: 'ordfeminine', '«': 'guillemotleft', '¬': 'logicalnot', '­': 'uni00AD', '®': 'registered',
  '¯': 'macron', '°': 'degree', '±': 'plusminus', '²': 'twosuperior', '³': 'threesuperior', '´': 'acute', µ: 'mu', '¶': 'paragraph',
  '·': 'periodcentered', '¸': 'cedilla', '¹': 'onesuperior', º: 'ordmasculine', '»': 'guillemotright', '¼': 'onequarter',
  '½': 'onehalf', '¾': 'threequarters', '¿': 'questiondown',
  À: 'Agrave', Á: 'Aacute', Â: 'Acircumflex', Ã: 'Atilde', Ä: 'Adieresis', Å: 'Aring', Æ: 'AE', Ç: 'Ccedilla',
  È: 'Egrave', É: 'Eacute', Ê: 'Ecircumflex', Ë: 'Edieresis', Ì: 'Igrave', Í: 'Iacute', Î: 'Icircumflex', Ï: 'Idieresis',
  Ð: 'Eth', Ñ: 'Ntilde', Ò: 'Ograve', Ó: 'Oacute', Ô: 'Ocircumflex', Õ: 'Otilde', Ö: 'Odieresis', '×': 'multiply',
  Ø: 'Oslash', Ù: 'Ugrave', Ú: 'Uacute', Û: 'Ucircumflex', Ü: 'Udieresis', Ý: 'Yacute', Þ: 'Thorn', ß: 'germandbls',
  à: 'agrave', á: 'aacute', â: 'acircumflex', ã: 'atilde', ä: 'adieresis', å: 'aring', æ: 'ae', ç: 'ccedilla',
  è: 'egrave', é: 'eacute', ê: 'ecircumflex', ë: 'edieresis', ì: 'igrave', í: 'iacute', î: 'icircumflex', ï: 'idieresis',
  ð: 'eth', ñ: 'ntilde', ò: 'ograve', ó: 'oacute', ô: 'ocircumflex', õ: 'otilde', ö: 'odieresis', '÷': 'divide',
  ø: 'oslash', ù: 'ugrave', ú: 'uacute', û: 'ucircumflex', ü: 'udieresis', ý: 'yacute', þ: 'thorn', ÿ: 'ydieresis',
  Œ: 'OE', œ: 'oe', Š: 'Scaron', š: 'scaron', Ž: 'Zcaron', ž: 'zcaron', Ÿ: 'Ydieresis', ƒ: 'florin',
  'ˆ': 'circumflex', '˜': 'tilde', '–': 'endash', '—': 'emdash', '‘': 'quoteleft', '’': 'quoteright', '‚': 'quotesinglbase',
  '“': 'quotedblleft', '”': 'quotedblright', '„': 'quotedblbase', '†': 'dagger', '‡': 'daggerdbl', '•': 'bullet',
  '…': 'ellipsis', '‰': 'perthousand', '‹': 'guilsinglleft', '›': 'guilsinglright', '€': 'Euro', '™': 'trademark',
  ı: 'dotlessi',
  // Combining marks: the components of the accented letters.
  '\u0300': 'gravecomb', '\u0301': 'acutecomb', '\u0302': 'uni0302', '\u0303': 'tildecomb', '\u0308': 'uni0308',
  '\u030a': 'uni030A', '\u030c': 'uni030C', '\u0327': 'uni0327',
};

/** The production name of a glyph in the model. */
export function glyphNameOf(name: string): string {
  if (AGL[name]) return AGL[name];
  if ([...name].length === 1) {
    if (/^[A-Za-z]$/.test(name)) return name;
    return `uni${name.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return name;
}

/** The code point a glyph is mapped to, or undefined for a glyph reached only as a component. */
export function unicodeOf(name: string): number | undefined {
  return [...name].length === 1 ? name.codePointAt(0) : undefined;
}
