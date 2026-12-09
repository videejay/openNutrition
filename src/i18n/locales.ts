// The languages openNutrition speaks, and how each one formats numbers and dates. No React or
// dictionaries in here, so server code and zod schemas can import it cheaply.
export const LOCALE_IDS = ['en', 'de', 'fr', 'it', 'es', 'pt', 'vi', 'zh-Hans', 'zh-Hant'] as const
export type Locale = (typeof LOCALE_IDS)[number]

export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', de: 'Deutsch', fr: 'Français', it: 'Italiano', es: 'Español', pt: 'Português', vi: 'Tiếng Việt', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文' }

// Swiss formats for the Swiss languages (1'234.5, 17.10.2026), the usual ones elsewhere
const INTL: Record<Locale, string> = { en: 'en-GB', de: 'de-CH', fr: 'fr-CH', it: 'it-CH', es: 'es-ES', pt: 'pt-PT', vi: 'vi-VN', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' }
const SPEECH: Record<Locale, string> = { en: 'en-US', de: 'de-CH', fr: 'fr-CH', it: 'it-CH', es: 'es-ES', pt: 'pt-PT', vi: 'vi-VN', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' }

const existing = (id: string): Locale | null => ((LOCALE_IDS as readonly string[]).includes(id) ? (id as Locale) : null)

export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALE_IDS as readonly string[]).includes(v)
export const intlLocale = (l: string) => INTL[isLocale(l) ? l : 'en']
export const speechLocale = (l: string) => SPEECH[isLocale(l) ? l : 'en']

/**
 * The app language for one BCP 47 tag, or null. Chinese is told by script: Hans is Simplified and
 * Hant is Traditional; the region tags tw, hk and mo are Traditional too. Without a zh-Hant pack, a
 * Traditional tag would fall back to zh-Hans rather than to an unrelated language.
 */
export function localeFor(tag: string): Locale | null {
  const t = tag.trim().toLowerCase()
  if (t === 'zh' || t.startsWith('zh-')) {
    const traditional = /^zh-(hant|tw|hk|mo)(-|$)/.test(t)
    return existing(traditional ? 'zh-Hant' : 'zh-Hans') ?? (traditional ? existing('zh-Hans') : null)
  }
  return existing(t.slice(0, 2))
}

/**
 * A record's name in the app language, if its source has one. Traditional Chinese also reads a name
 * stored under the region tag zh-TW (the Taiwan Food Nutrient Database writes its names that way).
 */
export function localName(names: Partial<Record<string, string>> | null | undefined, locale: string): string | undefined {
  return names?.[locale] ?? (locale === 'zh-Hant' ? names?.['zh-TW'] : undefined)
}

/** The first of the browser's (or Accept-Language's) languages we speak, else English. */
export function pickLocale(langs: readonly string[] | string | null | undefined): Locale {
  const list = typeof langs === 'string' ? langs.split(',').map((x) => x.split(';')[0]) : (langs ?? [])
  for (const l of list) {
    const hit = localeFor(l)
    if (hit) return hit
  }
  return 'en'
}

export const browserLocale = (): Locale => (typeof navigator === 'undefined' ? 'en' : pickLocale(navigator.languages?.length ? navigator.languages : [navigator.language]))
