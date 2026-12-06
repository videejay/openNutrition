// FatSecret's "Detailed" food diary report (Reports → Export, CSV), in any app language.
//
// The file is read by structure, not by words, because the words change with the app language
// (headers "Cals/Fat/Carbs" or "Cal/Gras/Carb", dates "Sunday, November 1, 2026" or "lunedì, novembre 30, 2026",
// decimal commas) while the shape does not:
//   - the "# Food Diary Report", "# Period Summary" and "# Report Details" lines stay in English;
//   - the columns come in a fixed order and each carries its unit: kcal, g, g, g, g, g, g, mg, mg, mg;
//   - day, meal, food and amount are told apart by how far the first cell is indented (0, 1, 2, 3 spaces);
//   - the four meals are listed in the same order in the Period Summary (breakfast, lunch, dinner, snacks).
import type { NutrientCode, NutrientMap } from '@/lib/nutrients/registry'
import type { FoodRow, Parsed } from './parse'
import { parseCsv, parseDate, parseNumber } from './parse'

/** The columns after the date, in the order FatSecret writes them, with the unit each one has. */
const COLUMNS: { code: NutrientCode; unit: string }[] = [
  { code: 'energy', unit: 'kcal' },
  { code: 'fat', unit: 'g' },
  { code: 'saturated_fat', unit: 'g' },
  { code: 'carbohydrate', unit: 'g' },
  { code: 'fibre', unit: 'g' },
  { code: 'sugars', unit: 'g' },
  { code: 'protein', unit: 'g' },
  { code: 'sodium', unit: 'mg' },
  { code: 'cholesterol', unit: 'mg' },
  { code: 'potassium', unit: 'mg' },
]

/** FatSecret's four fixed meals, as the names mapMeal already understands. */
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks']

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const unitOf = (header: string) => /\(\s*([^)\s]+)\s*\)\s*$/.exec(header)?.[1]?.toLowerCase() ?? null

/** True for a file that has FatSecret's report heading. Cheap, for deciding before parsing. */
export function isFatSecretReport(text: string): boolean {
  const head = text.slice(0, 4000)
  return /^\s*#\s*Food Diary Report\b/m.test(head) && /^\s*#\s*Report Details\b/m.test(text)
}

// Month names in many languages, from the runtime's own locale data (nothing to keep up to date by hand).
const LOCALES = ['en', 'it', 'de', 'fr', 'es', 'pt', 'nl', 'sv', 'da', 'nb', 'fi', 'pl', 'cs', 'sk', 'hu', 'ro', 'ru', 'uk', 'tr', 'el', 'id', 'ms', 'vi', 'hr', 'sl', 'bg', 'ca']
const monthTables = new Map<string, Map<string, number>>()
function monthTable(locale: string): Map<string, number> {
  let t = monthTables.get(locale)
  if (t) return t
  t = new Map()
  for (let m = 0; m < 12; m++) {
    const d = new Date(Date.UTC(2026, m, 15))
    // alone ("novembre") and next to a day ("ноября"), long and short: languages inflect the month
    for (const o of [{ month: 'long' }, { day: 'numeric', month: 'long' }, { month: 'short' }, { day: 'numeric', month: 'short' }] as const) {
      try {
        const part = new Intl.DateTimeFormat(locale, { ...o, timeZone: 'UTC' }).formatToParts(d).find((p) => p.type === 'month')
        if (part) t.set(fold(part.value.replace(/\.$/, '')), m + 1)
      } catch {
        /* a runtime without this locale: the others still work */
      }
    }
  }
  monthTables.set(locale, t)
  return t
}

/** "Sunday, November 1, 2026": weekday, month, day, year (the words change with the language, the order does not). */
const DAY_ROW = /^\s*([^,]+),\s*([^\d,]+?)\s+(\d{1,2})\s*,\s*(\d{4})\s*$/

const word = (w: string) => fold(w).replace(/\.$/, '')

function weekdayMatches(locale: string, date: Date, written: string): boolean {
  return (['long', 'short'] as const).some((weekday) => {
    try {
      return word(new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(date)) === word(written)
    } catch {
      return false
    }
  })
}

/**
 * The month names that read every day in the file. Some words are a month in one language and another in the next
 * (Croatian "listopad" is October, Polish "listopad" is November), so when more than one language fits and they
 * would give different dates, the weekday decides: it has to be the weekday of the date. If that does not settle
 * it either, the file is not read at all rather than put on the wrong day.
 */
function resolveMonths(days: { weekday: string; month: string; day: number; year: number }[]): Map<string, number> | null {
  const words = [...new Set(days.map((d) => word(d.month)))]
  if (!words.length) return null
  const fits = LOCALES.map((locale) => ({ locale, table: monthTable(locale) })).filter(({ table }) => words.every((w) => table.has(w)))
  const dates = (table: Map<string, number>) => days.map((d) => new Date(Date.UTC(d.year, table.get(word(d.month))! - 1, d.day)))
  const distinct = (list: typeof fits) => new Set(list.map(({ table }) => dates(table).map((d) => d.getTime()).join(',')))
  if (distinct(fits).size === 1) return fits[0].table
  const agreeing = fits.filter(({ locale, table }) => dates(table).every((date, i) => weekdayMatches(locale, date, days[i].weekday)))
  return agreeing.length && distinct(agreeing).size === 1 ? agreeing[0].table : null
}

export function readFatSecret(text: string): Parsed | null {
  if (!isFatSecretReport(text)) return null
  const rows = parseCsv(text)
  const at = (re: RegExp, from = 0) => rows.findIndex((r, i) => i >= from && re.test(r[0]?.trim() ?? ''))
  const details = at(/^#\s*Report Details\b/)
  if (details < 0) return null

  // the meals, in the order the Period Summary lists them: the first line after the headings is the daily
  // average, then one line per meal
  const summary = at(/^#\s*Period Summary\b/)
  const meals: string[] = []
  if (summary >= 0 && summary < details) {
    const lines = rows.slice(summary + 1, details).filter((r) => !/^#/.test(r[0]?.trim() ?? ''))
    for (const r of lines.slice(2)) meals.push(r[0].trim())
  }
  const mealName = (localized: string): string => {
    const i = meals.indexOf(localized)
    // four meals: the order tells which is which; with extra headings (Premium) fall back to the words
    return meals.length === MEALS.length && i >= 0 ? MEALS[i] : localized
  }

  // the columns: the header row, then one row per day, meal, food and amount
  const headIdx = rows.findIndex((r, i) => i > details && !/^#/.test(r[0]?.trim() ?? '') && r.length > 2)
  if (headIdx < 0) return null
  const header = rows[headIdx].map((h) => h.trim())
  const units = header.slice(1).map(unitOf)
  const known = COLUMNS.slice(0, units.length)
  if (!units.length || units.length > COLUMNS.length || !units.every((u, i) => u === known[i].unit)) return null
  const columns = known.map((c) => c.code)

  const body = rows.slice(headIdx + 1)
  // only the day lines (not indented): a food called "Formula 1, 2026" is not a day
  const dayLines = body.filter((r) => r.length > 2 && r[0] === r[0].trimStart() && DAY_ROW.test(r[0])).map((r) => DAY_ROW.exec(r[0])!)
  const months = resolveMonths(dayLines.map((m) => ({ weekday: m[1], month: m[2], day: +m[3], year: +m[4] })))
  if (!months) return null

  // a decimal comma sits inside quotes (the comma is also the column separator) and is never a thousands
  // separator here: the export writes 6612, not 6,612
  const decimalComma = body.some((r) => r.length > 2 && r.slice(1).some((c) => /^\d+,\d+$/.test(c.trim())))
  const num = (v: string | undefined): number | null => {
    const s = (v ?? '').trim()
    if (!s) return null
    if (!decimalComma) return parseNumber(s)
    const n = Number(s.replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }

  const foods: FoodRow[] = []
  let skipped = 0
  let date: string | null = null
  let meal: string | null = null
  let last: FoodRow | null = null
  for (const r of body) {
    const first = r[0] ?? ''
    const indent = first.length - first.trimStart().length
    if (r.length > 2 && indent === 0) {
      const m = DAY_ROW.exec(first)
      const month = m ? months.get(word(m[2])) : undefined
      // parseDate refuses a day that does not exist ("November 31"), which the database would refuse too
      date = m && month ? parseDate(`${m[4]}-${month}-${m[3]}`, false) : null
      meal = null
      last = null
      // the closing "Total" line of the period matches nothing here and is not a row to count; a day whose
      // month we cannot read is
      if (m && !date) skipped++
    } else if (r.length > 2 && indent === 1) {
      meal = mealName(first.trim())
      last = null
    } else if (r.length > 2 && indent >= 2) {
      const nutrients: NutrientMap = {}
      known.forEach((c, i) => {
        const n = num(r[i + 1])
        if (n !== null && Number.isFinite(n) && n >= 0) nutrients[c.code] = Math.round(n * 1000) / 1000
      })
      if (!date || nutrients.energy === undefined) {
        skipped++
        last = null
        continue
      }
      last = { date, meal, name: first.trim().slice(0, 200), amount: null, nutrients }
      foods.push(last)
    } else if (r.length === 1 && indent >= 3 && last) {
      // the amount is on the line under the food ("200 g", "1 misurino (30 g)")
      last.amount = first.trim() || null
    }
  }
  if (!foods.length) return null
  return { app: 'fatsecret', kind: 'food', foods, weights: [], ownFoods: [], goalKg: null, skipped, columns }
}
