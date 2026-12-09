// "My average dinner": for the meal someone forgot to track. The numbers are the mean of what
// they logged for that meal on other days; with too little history, a usual share of their daily
// target (or of a reference day) stands in. It is logged as an estimate, and average entries
// themselves never count toward the next average.
import type { Db } from '@/db'
import { repos } from '@/db/store'
import type { User } from '@/server/session'
import { targetHistory, targetsOn } from '../account/service'
import { DRINKS_SLOT } from './service'

/** the snapshot source of an entry that was logged as an average */
export const AVERAGE_SOURCE = 'average'
export const AVERAGE_WINDOW_DAYS = 90
/** fewer days with that meal than this, and the person's own average says too little */
export const AVERAGE_MIN_DAYS = 3

/** Reference intakes for an average adult (EU food information regulation 1169/2011, annex XIII). */
const REFERENCE_DAY = { energy: 2000, protein: 50, carbohydrate: 260, fat: 70 }
const MACROS = ['energy', 'protein', 'carbohydrate', 'fat'] as const

export interface DayOfMeal {
  date: string
  nutrients: Record<string, number>
}

/** The mean of each nutrient over the days; a nutrient a day does not have counts as none of it. */
export function meanOfDays(days: DayOfMeal[]): Record<string, number> {
  const sum: Record<string, number> = {}
  for (const d of days) for (const [k, v] of Object.entries(d.nutrients)) if (Number.isFinite(v)) sum[k] = (sum[k] ?? 0) + v
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(sum)) {
    const m = v / days.length
    // whole kcal, one decimal for the rest: an average is not more exact than that
    out[k] = k === 'energy' ? Math.round(m) : Math.round(m * 10) / 10
  }
  return out
}

// Simplified and Traditional (Taiwan) names of the three main meals
const ZH_MEALS: Record<string, string> = {
  早餐: 'breakfast', 早饭: 'breakfast', 早飯: 'breakfast',
  午餐: 'lunch', 午饭: 'lunch', 午飯: 'lunch', 中餐: 'lunch',
  晚餐: 'dinner', 晚饭: 'dinner', 晚飯: 'dinner',
}

/**
 * How much of a day this meal usually is. The three main meals are told by their id or name in
 * the eight languages of the app; anything else (a snack, a meal of the person's own) gets what the
 * main meals leave, shared between the others.
 */
export function mealShare(slot: { id: string; name: string }, slots: { id: string; name: string }[]): number {
  const kind = (s: { id: string; name: string }) => {
    // a Chinese name counts only as a whole: 晚餐 is dinner, 晚餐後點心 (a snack after dinner) is not
    const zh = ZH_MEALS[s.name.trim()]
    if (zh) return zh
    const w = `${s.id} ${s.name}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    if (/breakfast|fruhstuck|zmorge|petit|dejeuner du matin|colazione|desayuno|pequeno|bua sang/.test(w)) return 'breakfast'
    if (/lunch|mittag|zmittag|dejeuner|pranzo|almuerzo|comida|almoco|bua trua/.test(w)) return 'lunch'
    if (/dinner|supper|abend|znacht|diner|cena|jantar|bua toi/.test(w)) return 'dinner'
    return 'other'
  }
  const MAIN: Record<string, number> = { breakfast: 0.25, lunch: 0.3, dinner: 0.3 }
  const k = kind(slot)
  if (k !== 'other') return MAIN[k]
  const mains = new Set(slots.map(kind).filter((x) => x !== 'other'))
  const left = 1 - [...mains].reduce((a, m) => a + MAIN[m], 0)
  const others = slots.filter((s) => kind(s) === 'other').length || 1
  return Math.max(0.05, left / others)
}

export interface AverageMeal {
  /** 'own': from the person's diary; 'typical': a usual share of their target or a reference day */
  basis: 'own' | 'typical'
  /** days of this meal the own average comes from (0 for a typical one) */
  days: number
  /** for a typical one: was it the person's own daily target or the reference day? */
  fromTargets: boolean
  share: number
  nutrients: Record<string, number>
}

export async function averageMeal(db: Db, user: User, slotId: string, today: string): Promise<AverageMeal | null> {
  const slot = user.settings.mealSlots.find((s) => s.id === slotId)
  if (!slot || slotId === DRINKS_SLOT) return null
  const from = new Date(Date.parse(today + 'T00:00:00Z') - AVERAGE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)
  const rows = await repos(db).diary.mealNutrients(user.id, slotId, from, today, AVERAGE_SOURCE)
  const byDate = new Map<string, Record<string, number>>()
  for (const r of rows) {
    const day = byDate.get(r.date) ?? {}
    for (const [k, v] of Object.entries(r.nutrients ?? {})) if (typeof v === 'number' && Number.isFinite(v)) day[k] = (day[k] ?? 0) + v
    byDate.set(r.date, day)
  }
  // a day whose meal has no energy at all (a glass of water, a supplement) is not a meal
  const days = [...byDate].map(([date, nutrients]) => ({ date, nutrients })).filter((d) => (d.nutrients.energy ?? 0) > 0)
  const share = mealShare(slot, user.settings.mealSlots)
  if (days.length >= AVERAGE_MIN_DAYS) return { basis: 'own', days: days.length, fromTargets: false, share, nutrients: meanOfDays(days) }

  const targets = targetsOn(await targetHistory(db, user.id), today) as Record<string, number | undefined> | null
  const fromTargets = !!targets?.energy
  const day: Record<string, number | undefined> = fromTargets ? targets! : REFERENCE_DAY
  const nutrients: Record<string, number> = {}
  for (const k of MACROS) if (day[k]) nutrients[k] = k === 'energy' ? Math.round(day[k]! * share) : Math.round(day[k]! * share * 10) / 10
  return { basis: 'typical', days: days.length, fromTargets, share, nutrients }
}
