// Translations. English is always in the bundle (it is also the fallback for a missing key); every
// other language is its own chunk, fetched when someone uses it, so a phone does not download and
// parse nine languages to show one (about 250 KB gzipped less on every start).
// Server code that translates (push texts, the manifest, AI prompts) imports './all', which
// registers every language up front. Client screens wait for theirs with useLocale (./client).
import en, { type MessageKey } from './en'
import { LOCALE_IDS, LOCALE_NAMES, type Locale } from './locales'

export type { Locale }
export const LOCALES: { id: Locale; name: string }[] = LOCALE_IDS.map((id) => ({ id, name: LOCALE_NAMES[id] }))
type Dict = Record<MessageKey, string>

const dicts: Partial<Record<Locale, Dict>> = { en }
const loaders: Record<Locale, () => Promise<{ default: Dict }>> = {
  en: async () => ({ default: en }),
  de: () => import('./de'),
  fr: () => import('./fr'),
  it: () => import('./it'),
  es: () => import('./es'),
  pt: () => import('./pt'),
  vi: () => import('./vi'),
  'zh-Hans': () => import('./zh'),
  'zh-Hant': () => import('./zh-Hant'),
}
const pending = new Map<Locale, Promise<void>>()
const listeners = new Set<() => void>()

const known = (l: string): l is Locale => Object.hasOwn(loaders, l)

/** Adds a language that was imported some other way (./all on the server). */
export function registerLocale(id: Locale, d: Dict) {
  dicts[id] = d
  listeners.forEach((f) => f())
}

/** Whether `locale` can be shown as it is: loaded, or unknown (then English is right). */
export function hasLocale(locale: string): boolean {
  return !known(locale) || !!dicts[locale]
}

/** Fetches a language once; resolves at once when it is there (or unknown). Never rejects: on a failure English stands in. */
export function loadLocale(locale: string): Promise<void> {
  if (hasLocale(locale) || !known(locale)) return Promise.resolve()
  let p = pending.get(locale)
  if (!p) {
    p = loaders[locale]().then(
      (m) => registerLocale(locale, m.default),
      () => {
        pending.delete(locale)
      },
    )
    pending.set(locale, p)
  }
  return p
}

export function onLocaleLoaded(f: () => void) {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string

export function translator(locale: string): T {
  const d = (known(locale) && dicts[locale]) || en
  return (key, vars) => {
    let s = d[key] ?? en[key] ?? key
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
    return s
  }
}

export type { MessageKey }
