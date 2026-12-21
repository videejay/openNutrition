// Training days and rest days: more food (mostly carbs) when you train, a little less when you
// rest, and the weekly total stays exactly what your targets say. Protein and fat do not move.
import type { MacroTargets } from '@/db/schema'

export interface DayTargetsConf {
  enabled: boolean
  /** which days count as training: fixed weekdays, or what openGym says (done or planned) */
  source: 'weekdays' | 'opengym' | 'custom'
  /** 0 = Sunday .. 6 = Saturday */
  weekdays: number[]
  /** kcal more on a training day */
  extraKcal: number
  /** source 'custom': kcal more or less than the base target per weekday, index 0 = Sunday */
  perDay?: number[]
}

/** What a custom week adds up to against seven base days (0 = the week total is kept). */
export const weekBalance = (perDay: number[] | undefined) => (perDay ?? []).reduce((a, v) => a + (v || 0), 0)

/**
 * Bring a custom week back to its total: the difference is taken from (or given to) the days that
 * are not above the base, in steps of 10 kcal; the high days stay as the person set them.
 */
export function balanceWeek(perDay: number[]): number[] {
  const out = Array.from({ length: 7 }, (_, i) => Math.round(perDay[i] || 0))
  const off = weekBalance(out)
  if (off === 0) return out
  let idx = out.map((v, i) => (off > 0 ? v <= 0 : v >= 0) ? i : -1).filter((i) => i >= 0)
  if (!idx.length) idx = [0, 1, 2, 3, 4, 5, 6]
  const each = Math.trunc(off / idx.length / 10) * 10
  for (const i of idx) out[i] -= each
  out[idx[idx.length - 1]] -= off - each * idx.length
  return out
}

export const DEFAULT_DAY_TARGETS: DayTargetsConf = { enabled: false, source: 'weekdays', weekdays: [1, 3, 5], extraKcal: 200 }

/**
 * The day's targets: + extra on training days, and on rest days the same amount spread back out so
 * the week adds up (extra x training days / rest days). Carbs carry the difference (4 kcal per g).
 */
export function adjustForDay(t: MacroTargets | null, conf: DayTargetsConf | undefined, training: boolean | null, perWeek: number, date?: string): { targets: MacroTargets | null; delta: number } {
  if (t && conf?.enabled && conf.source === 'custom' && t.energy !== undefined) {
    // a day never drops below 60 % of the base target, whatever was typed
    const delta = date ? Math.max(Math.round(conf.perDay?.[weekday(date)] || 0), -Math.round(t.energy * 0.4)) : 0
    if (!delta) return { targets: t, delta: 0 }
    const out: MacroTargets = { ...t, energy: t.energy + delta }
    if (t.carbohydrate !== undefined) out.carbohydrate = Math.max(0, Math.round(t.carbohydrate + delta / 4))
    return { targets: out, delta }
  }
  if (!t || !conf?.enabled || training === null || t.energy === undefined || perWeek <= 0 || perWeek >= 7) return { targets: t, delta: 0 }
  // rest days never drop below three quarters of the base target, however many training days there are
  const delta = Math.round(training ? conf.extraKcal : -Math.min((conf.extraKcal * perWeek) / (7 - perWeek), t.energy * 0.25))
  const out: MacroTargets = { ...t, energy: t.energy + delta }
  if (t.carbohydrate !== undefined) out.carbohydrate = Math.max(0, Math.round(t.carbohydrate + delta / 4))
  return { targets: out, delta }
}

const weekday = (iso: string) => new Date(iso + 'T12:00:00Z').getUTCDay()

/**
 * Whether a date is a training day. Weekdays: fixed. openGym: a workout done that day, else the plan
 * for that day (routine = training, 'rest' = rest); unknown days count as rest.
 */
export function isTrainingDay(conf: DayTargetsConf, date: string, og?: { done: Set<string>; plan: Record<string, string> } | null): boolean | null {
  if (!conf.enabled || conf.source === 'custom') return null
  if (conf.source === 'weekdays' || !og) return conf.weekdays.includes(weekday(date))
  if (og.done.has(date)) return true
  const p = og.plan[date]
  return p !== undefined ? p !== 'rest' : false
}

/**
 * Single days changed by hand (#91): an ISO date and what that day really was, whatever the
 * schedule (fixed days or openGym) says. Only days that differ from the schedule are kept.
 */
export type DaySwaps = Record<string, 'train' | 'rest'>

/** At most this many swapped days are kept (about a year); the oldest go first. */
export const MAX_DAY_SWAPS = 366

/**
 * The day after a swap: a swapped day wins over the schedule, even over a workout openGym saw
 * that day (a ten minute stretch you would rather not eat for). Without a schedule that knows
 * training from rest (off, or "My own week") there is nothing to swap and the swap is ignored.
 *
 * The weekly balance does not move: the rest-day minus is still worked out from the schedule's
 * training days per week, and no other day is changed. A day moved to another weekday keeps the
 * week's total; an extra session adds its training bonus to the week, a skipped one takes it
 * away. That is on purpose: you burned more (or less), and days already eaten never change
 * their target after the fact.
 */
export function swappedDay(scheduled: boolean | null, swap: 'train' | 'rest' | undefined): boolean | null {
  if (scheduled === null || swap === undefined) return scheduled
  return swap === 'train'
}

/**
 * Swap a day to training or rest, or put it back on the schedule (null). Asking for what the
 * schedule already says clears the swap instead of storing a no-op.
 */
export function setDaySwap(swaps: DaySwaps | undefined, date: string, kind: 'train' | 'rest' | null, scheduled: boolean): DaySwaps {
  const next: DaySwaps = {}
  for (const [d, k] of Object.entries(swaps ?? {})) if (d !== date) next[d] = k
  if (kind !== null && (kind === 'train') !== scheduled) next[date] = kind
  const dates = Object.keys(next).sort()
  for (const d of dates.slice(0, Math.max(0, dates.length - MAX_DAY_SWAPS))) delete next[d]
  return next
}

/** The days remotePlan (modules/integration/opengym.ts) looks ahead. */
export const PLAN_DAYS = 14

/** How many training days a week the balancing assumes. */
export function trainingPerWeek(conf: DayTargetsConf, og?: { plan: Record<string, string> } | null, fallback = 3): number {
  if (conf.source === 'weekdays' || !og) return new Set(conf.weekdays).size
  // the plan covers PLAN_DAYS days (remotePlan), but openGym leaves a free day out instead of marking
  // it "rest": 10 workouts listed in 14 days are 5 a week, not 7 (#90, which switched the adjustment off)
  const planned = Object.values(og.plan)
  if (planned.length === 0) return fallback
  const training = planned.filter((p) => p !== 'rest').length
  return Math.min(7, Math.round((training / Math.max(planned.length, PLAN_DAYS)) * 7))
}
