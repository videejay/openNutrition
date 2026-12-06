// Display formatting. Values are stored in canonical units (kcal, g, mg, µg, kg); this file
// converts for display only, following the user's locale, unit system and energy unit.
import { NUTRIENT_BY_CODE, type NutrientCode } from '@/lib/nutrients/registry'
import { kcalToKj, kgToLb } from '@/lib/nutrients/units'
import { canGoBack, historyTracker } from './pageStack'
import { intlLocale } from '@/i18n/locales'

export interface Prefs {
  locale: string
  energyUnit: 'kcal' | 'kj'
  unitSystem: 'metric' | 'imperial'
}

const nf = new Map<string, Intl.NumberFormat>()
function numberFormat(locale: string, max: number, min = 0) {
  const key = `${locale}:${max}:${min}`
  let f = nf.get(key)
  if (!f) {
    f = new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: max, minimumFractionDigits: min })
    nf.set(key, f)
  }
  return f
}

/** Sensible precision by magnitude: 1234, 56, 7.8, 0.45, 0.012 */
export function smartDigits(v: number): number {
  const a = Math.abs(v)
  if (a >= 100 || a === 0) return 0
  if (a >= 10) return 0
  if (a >= 1) return 1
  if (a >= 0.1) return 2
  return 3
}

/** US fluid ounce in ml */
export const FL_OZ_ML = 29.5735295625

export function makeFormat(p: Prefs) {
  const num = (v: number, digits?: number) => numberFormat(p.locale, digits ?? smartDigits(v)).format(v)
  const energyValue = (kcal: number) => (p.energyUnit === 'kj' ? kcalToKj(kcal) : kcal)
  const energyUnit = p.energyUnit === 'kj' ? 'kJ' : 'kcal'
  return {
    num,
    energyUnit,
    energyValue,
    energy: (kcal: number) => `${num(Math.round(energyValue(kcal)), 0)} ${energyUnit}`,
    energyNum: (kcal: number) => num(Math.round(energyValue(kcal)), 0),
    nutrient(code: NutrientCode, v: number) {
      if (code === 'energy') return this.energy(v)
      const unit = NUTRIENT_BY_CODE[code]?.unit ?? 'g'
      return `${num(v)} ${unit}`
    },
    grams(g: number, unit: 'g' | 'ml' = 'g') {
      if (p.unitSystem === 'imperial') return unit === 'g' ? `${num(g / 28.349523125, 1)} oz` : `${num(g / FL_OZ_ML, 1)} fl oz`
      return `${num(g, g < 10 ? 1 : 0)} ${unit}`
    },
    /** A drink amount: ml or litres, fl oz with Imperial (stored in ml either way). */
    volume(ml: number) {
      if (p.unitSystem === 'imperial') {
        const oz = ml / FL_OZ_ML
        return `${num(oz, oz < 10 ? 1 : 0)} fl oz`
      }
      return ml >= 1000 ? `${num(ml / 1000, ml % 1000 === 0 ? 0 : ml % 100 === 0 ? 1 : 2)} l` : `${num(Math.round(ml), 0)} ml`
    },
    /** A day's drinks or the water goal: litres, or whole fl oz with Imperial. */
    litres(ml: number, digits = 1) {
      return p.unitSystem === 'imperial' ? `${num(Math.round(ml / FL_OZ_ML), 0)} fl oz` : `${num(ml / 1000, digits)} l`
    },
    /** the unit drinks are typed in, and the step between the two quick glasses */
    volumeUnit: p.unitSystem === 'imperial' ? 'fl oz' : 'ml',
    toMl: (v: number) => (p.unitSystem === 'imperial' ? v * FL_OZ_ML : v),
    fromMl: (ml: number) => (p.unitSystem === 'imperial' ? Math.round(ml / FL_OZ_ML) : ml),
    /** the two one-tap glasses: 250 and 500 ml, or 8 and 16 fl oz */
    glasses: (p.unitSystem === 'imperial' ? [Math.round(8 * FL_OZ_ML), Math.round(16 * FL_OZ_ML)] : [250, 500]) as [number, number],
    // always one decimal, so 80.0 and 79.4 line up in a list
    weight: (kg: number) => (p.unitSystem === 'imperial' ? `${numberFormat(p.locale, 1, 1).format(kgToLb(kg))} lb` : `${numberFormat(p.locale, 1, 1).format(kg)} kg`),
    weightValue: (kg: number) => (p.unitSystem === 'imperial' ? kgToLb(kg) : kg),
    weightUnit: p.unitSystem === 'imperial' ? 'lb' : 'kg',
    date: (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
      new Intl.DateTimeFormat(intlLocale(p.locale), { ...opts, timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z')),
    time: (d: Date | string) => new Intl.DateTimeFormat(intlLocale(p.locale), { hour: '2-digit', minute: '2-digit' }).format(new Date(d)),
  }
}
export type Fmt = ReturnType<typeof makeFormat>

// The hour a new day starts for this person (settings.dayStartHour). With 4, a snack at 01:30
// still belongs to the evening before: night shifts and late dinners land on the day they feel like.
let dayStartHour = 0
export function setDayStart(hour: number | undefined) {
  dayStartHour = hour && hour > 0 && hour <= 6 ? Math.floor(hour) : 0
}

/**
 * The date of `d` as written on the wall. Without `d` it is the person's "today", which respects their
 * day start: before that hour on the clock it is the day before. Worked out from the wall clock, not by
 * taking hours off the instant, so a clock change in the night does not shift the day.
 */
export function localISO(d?: Date): string {
  const now = d ?? new Date()
  const wall = d === undefined && now.getHours() < dayStartHour ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1) : now
  const y = wall.getFullYear()
  const m = String(wall.getMonth() + 1).padStart(2, '0')
  const day = String(wall.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Back to where the user came from, or up to `fallback` when this page was opened directly. Only
 * entries of this app count (lib/client/pageStack.ts): a page opened from a link elsewhere goes up
 * to its parent instead of leaving the app, and replaces itself so Back does not return to it.
 */
export function goBack(router: { back: () => void; push: (href: string) => void; replace?: (href: string) => void }, fallback = '/') {
  if (canGoBack()) return router.back()
  historyTracker()?.expectBack()
  if (router.replace) router.replace(fallback)
  else router.push(fallback)
}

/** "Today" / "Yesterday" / "Tomorrow" or a short date, for date pills. */
/** How far ahead meals can be planned. */
export const PLAN_DAYS = 7

export function relDay(iso: string, t: (k: 'common.today' | 'common.yesterday' | 'common.tomorrow') => string, fmtDate: (iso: string, o?: Intl.DateTimeFormatOptions) => string): string {
  const today = localISO()
  if (iso === today) return t('common.today')
  if (iso === addDays(today, -1)) return t('common.yesterday')
  if (iso === addDays(today, 1)) return t('common.tomorrow')
  return fmtDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })
}
