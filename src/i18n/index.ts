import en, { type MessageKey } from './en'
import de from './de'

import fr from './fr'
import it from './it'
import es from './es'
import pt from './pt'
import vi from './vi'
import { LOCALE_IDS, LOCALE_NAMES, type Locale } from './locales'

export type { Locale }
export const LOCALES: { id: Locale; name: string }[] = LOCALE_IDS.map((id) => ({ id, name: LOCALE_NAMES[id] }))
const dicts: Record<Locale, Record<MessageKey, string>> = { en, de, fr, it, es, pt, vi }

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string

export function translator(locale: string): T {
  const d = dicts[(locale as Locale) in dicts ? (locale as Locale) : 'en']
  return (key, vars) => {
    let s = d[key] ?? en[key] ?? key
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
    return s
  }
}

export type { MessageKey }
