import { localName } from '@/i18n/locales'

// USDA names are written for a database, not a phone screen: "Chicken, broilers or fryers, breast,
// skinless, boneless, meat only, raw". Lists show a tidier version; the food sheet keeps the full,
// official name so nothing is hidden.
const NOISE: RegExp[] = [
  /\bbroilers? or fryers?\b/gi,
  /\bmeat only\b/gi,
  /\bNFS\b/g,
  /\bNS as to [^,]*/gi,
  /\(Alaska Native\)/gi,
  /\bprepared from recipe\b/gi,
  /\bready-to-eat\b/gi,
  /\bcommercially prepared\b/gi,
  /\bwithout salt\b/gi,
]

/** The name to show: the person's language when the source has it, else a tidied USDA name or the name. */
export function foodName(f: { name: string; source: string; names?: Partial<Record<string, string>> }, locale: string): string {
  return localName(f.names, locale) ?? (f.source === 'usda' ? tidyName(f.name) : f.name)
}

export function tidyName(name: string): string {
  let s = name
  for (const re of NOISE) s = s.replace(re, '')
  s = s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return s || name
}
