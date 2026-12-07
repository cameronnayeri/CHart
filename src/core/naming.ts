// Font naming (PLAN.md, phase 6): the names a font carries into an export, and the
// rules installers and font menus hold them to.
//
// The project stores only what differs from the defaults, in `project.font`. Every
// export (the live OTF, the UFO, the release fonts from fontmake) reads the names from
// `fontInfoOf`, so they always agree.

import type { Project } from './project.ts';

export interface FontInfo {
  /** Family name, as it appears in font menus. */
  family: string;
  /** Style name: Regular, Bold, Light, Text and so on. */
  style: string;
  /** Version, written as major.minor with three digits after the point: 1.000. */
  version: string;
  designer: string;
  copyright: string;
}

export type FontInfoKey = keyof FontInfo;

export const FONT_INFO_DEFAULTS: FontInfo = Object.freeze({
  family: 'Untitled',
  style: 'Regular',
  version: '1.000',
  designer: '',
  copyright: '',
});

export const FONT_INFO_KEYS = Object.keys(FONT_INFO_DEFAULTS) as FontInfoKey[];

/** Longest text a name field keeps. */
export const MAX_NAME = 200;

export function fontInfoOf(p: Pick<Project, 'font'>): FontInfo {
  return { ...FONT_INFO_DEFAULTS, ...(p.font ?? {}) };
}

/** Plain ASCII letters and digits: accents dropped, everything else removed. */
const ascii = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '');

/**
 * PostScript name, e.g. BookSans-Bold: ASCII letters and digits, one hyphen, at most 63
 * characters (the limit in the OpenType name table). Also the base of exported file names.
 */
export function postScriptNameOf(info: FontInfo): string {
  const style = ascii(info.style) || 'Regular';
  const family = (ascii(info.family) || 'Untitled').slice(0, 62 - style.length);
  return `${family}-${style}`;
}

const WEIGHTS: Record<string, number> = {
  thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400,
  medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900,
};

/**
 * The four-style menu model that Windows and older apps use: a family holds at most
 * Regular, Bold, Italic and Bold Italic. Any other style becomes its own family
 * ("Book Sans Light", regular), and the full family name goes in the typographic names.
 */
export function styleMapOf(info: FontInfo): { family: string; style: 'regular' | 'bold'; weightClass: number } {
  const key = info.style.toLowerCase().replace(/[\s-]/g, '');
  const weightClass = WEIGHTS[key] ?? 400;
  if (key === 'regular' || key === '') return { family: info.family, style: 'regular', weightClass };
  if (key === 'bold') return { family: info.family, style: 'bold', weightClass };
  return { family: `${info.family} ${info.style}`, style: 'regular', weightClass };
}

/** Version as the head table's fontRevision and the UFO's major and minor numbers. */
export function versionParts(info: FontInfo): { major: number; minor: number } {
  const m = /^(\d+)\.(\d{1,3})$/.exec(info.version.trim());
  if (!m) return { major: 1, minor: 0 };
  return { major: Number(m[1]), minor: Number(m[2].padEnd(3, '0')) };
}

/** Problems an installer or a font menu would have with these names. Empty when there are none. */
export function namingProblems(info: FontInfo): string[] {
  const out: string[] = [];
  if (!info.family.trim()) out.push('The family name is empty.');
  const menu = styleMapOf(info).family;
  if (menu.length > 31) out.push(`"${menu}" is ${menu.length} characters. Some Windows apps cut family names after 31.`);
  if (!/^\d+\.\d{3}$/.test(info.version.trim())) out.push('Write the version as a number with three digits after the point, like 1.000.');
  if (ascii(info.family) !== info.family.replace(/\s/g, '')) out.push(`The PostScript name drops characters outside plain ASCII: ${postScriptNameOf(info)}.`);
  return out;
}
