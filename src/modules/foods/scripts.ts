// The scripts a search key keeps. Han is active today; Kana and Hangul are declared here so the
// Japanese and Korean translations can turn them on with one line plus a migration, instead of
// rediscovering the ranges in every file. SQL cannot import this module, so a migration that enables
// another script must copy `scriptSqlClass([...])` into its character class and the tests below
// compare the two.
export type ScriptRange = readonly [start: number, end: number]
export interface SearchScript {
  label: string
  ranges: readonly ScriptRange[]
}

export const SEARCH_SCRIPTS = {
  han: {
    label: 'Han',
    ranges: [
      [0x3005, 0x3005], // 々 ideographic iteration mark
      [0x3400, 0x4dbf], // CJK Unified Ideographs Extension A
      [0x4e00, 0x9fff], // CJK Unified Ideographs
      [0xf900, 0xfaff], // CJK Compatibility Ideographs
      [0x20000, 0x323af], // Extensions B-H, I and the compatibility supplement
    ],
  },
  kana: {
    label: 'Kana',
    ranges: [
      [0x3040, 0x309f], // Hiragana
      [0x30a0, 0x30ff], // Katakana
      [0x31f0, 0x31ff], // Katakana Phonetic Extensions
      [0xff66, 0xff9d], // Halfwidth Katakana
      [0x1b000, 0x1b16f], // Kana Supplement and Extended-A
    ],
  },
  hangul: {
    label: 'Hangul',
    ranges: [
      [0x1100, 0x11ff], // Hangul Jamo
      [0x3130, 0x318f], // Hangul Compatibility Jamo
      [0xa960, 0xa97f], // Hangul Jamo Extended-A
      [0xac00, 0xd7af], // Hangul Syllables
      [0xd7b0, 0xd7ff], // Hangul Jamo Extended-B
      [0xffa0, 0xffdc], // Halfwidth Hangul
    ],
  },
} as const satisfies Record<string, SearchScript>

export type SearchScriptName = keyof typeof SEARCH_SCRIPTS

const escapeClass = (n: number) => `\\u{${n.toString(16)}}`

/**
 * The only flag combinations that make sense here: `u` is required for the astral ranges, and
 * `g` is opt-in for `String.replace`. Rejecting 'g' alone keeps a caller from silently dropping `u`.
 */
export type ScriptRegExpFlags = 'u' | 'gu'

/**
 * A JavaScript character class for the selected scripts, for use with the `u` flag.
 * The default is not global so callers can reuse it with `.test`; pass `'gu'` to replace all.
 */
export function scriptRegExp(names: readonly SearchScriptName[], flags: ScriptRegExpFlags = 'u'): RegExp {
  const chars = names
    .flatMap((name) => SEARCH_SCRIPTS[name].ranges.map(([a, b]) => (a === b ? escapeClass(a) : `${escapeClass(a)}-${escapeClass(b)}`)))
    .join('')
  return new RegExp(`[^${chars}a-z0-9%.,+ ]+`, flags)
}

/**
 * The same class as literal characters, for a SQL migration (SQL cannot use `\u{...}`).
 * Copy its output into the migration's `[^...]` class and add it to the parity test.
 */
export function scriptSqlClass(names: readonly SearchScriptName[]): string {
  return names
    .flatMap((name) => SEARCH_SCRIPTS[name].ranges.map(([a, b]) => (a === b ? String.fromCodePoint(a) : `${String.fromCodePoint(a)}-${String.fromCodePoint(b)}`)))
    .join('')
}
