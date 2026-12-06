// Historical insights from logged data only. Averages are taken over days that have at least
// one entry (and say so); a day whose energy total is a lower bound is marked incomplete.

import { MEASURE_KINDS } from '@/lib/measurements'
import { findPatterns } from '@/lib/patterns'
import { z } from 'zod'
import type { Db } from '@/db'
import { repos } from '@/db/store'
import { sumNutrients } from '@/lib/nutrients/calc'
import { NUTRIENT_BY_CODE, type NutrientCode, type NutrientMap } from '@/lib/nutrients/registry'
import { HttpError, notFound } from '@/server/http'
import type { User } from '@/server/session'
import { targetHistory, targetsOn } from '../account/service'
import { dayTargetsResolver } from '../account/dayTargets'
import { DRI_CODES, driStatus, referenceFor, referencePerson } from '@/lib/nutrients/dri'
import { DRINKS_SLOT, waterMl } from '../diary/service'

/** the portion labels of an entry's food in one string ("500 ml", "1 can"): tells a drink that is measured in grams */

export const rangeSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((r) => r.from <= r.to, 'from must be before to')
  .refine((r) => (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 <= 731, 'Range is limited to two years')

const TRACKED: NutrientCode[] = ['energy', 'protein', 'carbohydrate', 'fat', 'fibre', 'sugars', 'saturated_fat', 'sodium', 'potassium', 'calcium', 'magnesium', 'iron', 'zinc', 'vitamin_c', 'vitamin_d', 'vitamin_b12', 'caffeine', 'alcohol']

function eachDate(from: string, to: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

/** ISO week key, e.g. 2026-W41 (weeks start on Monday). */
export function isoWeek(date: string): string {
  const d = new Date(date + 'T00:00:00Z')
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

function pick(n: NutrientMap): NutrientMap {
  const out: NutrientMap = {}
  for (const c of TRACKED) if (n[c] !== undefined) out[c] = n[c]
  return out
}

export interface DayRow {
  date: string
  logged: boolean
  entries: number
  meals: number
  food: NutrientMap
  supplements: NutrientMap
  /** nutrients whose total is a lower bound because some entries lacked them */
  partial: NutrientCode[]
  incomplete: boolean
  estimatedShare: number
  targets: Record<string, number> | null
  /** ml drunk (entries in the drinks slot) */
  water: number
}

function averages(days: DayRow[], key: (d: DayRow) => string) {
  const groups = new Map<string, DayRow[]>()
  for (const d of days) {
    const k = key(d)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(d)
  }
  return [...groups.entries()].map(([period, list]) => {
    const logged = list.filter((d) => d.logged)
    const avg: NutrientMap = {}
    for (const c of TRACKED) {
      const vals = logged.map((d) => d.food[c]).filter((v): v is number => v !== undefined)
      if (vals.length) avg[c] = vals.reduce((a, b) => a + b, 0) / vals.length
    }
    return { period, days: list.length, loggedDays: logged.length, incompleteDays: logged.filter((d) => d.incomplete).length, average: avg }
  })
}

/** Rows by day, so a year of entries is walked once instead of once per day. */
function byDate<T extends { date: string }>(rows: T[]) {
  const m = new Map<string, T[]>()
  for (const r of rows) {
    const list = m.get(r.date)
    if (list) list.push(r)
    else m.set(r.date, [r])
  }
  return m
}

export async function history(db: Db, user: User, from: string, to: string) {
  const entries = await repos(db).analytics.dayEntries(user.id, from, to)
  const intakes = await repos(db).analytics.intakesBetween(user.id, from, to)
  const targets = await targetHistory(db, user.id)
  const forDay = await dayTargetsResolver(db, user)

  const entriesBy = byDate(entries)
  const intakesBy = byDate(intakes)
  const days: DayRow[] = eachDate(from, to).map((date) => {
    const list = entriesBy.get(date) ?? []
    const t = sumNutrients(list.map((e) => ({ nutrients: e.nutrients, flags: e.flags })))
    const supp = sumNutrients((intakesBy.get(date) ?? []).filter((i) => i.countsTowardTotals).map((i) => ({ nutrients: i.nutrients })))
    const partial = (Object.keys(t.flags) as NutrientCode[]).filter((c) => t.flags[c] === 'partial' && TRACKED.includes(c))
    return {
      date,
      logged: list.length > 0,
      entries: list.length,
      meals: new Set(list.filter((e) => e.mealSlot !== DRINKS_SLOT).map((e) => e.mealSlot)).size,
      water: Math.round(list.reduce((a, e) => a + waterMl(e), 0)),
      food: pick(t.totals),
      supplements: pick(supp.totals),
      partial,
      incomplete: list.length > 0 && (t.totals.energy === undefined || partial.includes('energy')),
      estimatedShare: list.length ? list.filter((e) => e.estimated).length / list.length : 0,
      targets: (forDay(targetsOn(targets, date), date).targets as Record<string, number> | null) ?? null,
    }
  })

  // supplement intake per ingredient per day (e.g. creatine 5 g), from the label snapshots
  const suppSeries = new Map<string, { unit: string; byDate: Record<string, number> }>()
  for (const i of intakes) {
    for (const ing of i.snapshot.ingredients) {
      if (ing.amount === null || !ing.unit || ing.amountBasis === 'nutrient' && ['energy', 'carbohydrate', 'fat', 'sugars', 'cholesterol'].includes(ing.nutrientCode ?? '')) continue
      const key = `${ing.name}|${ing.unit}`
      if (!suppSeries.has(key)) suppSeries.set(key, { unit: ing.unit, byDate: {} })
      const s = suppSeries.get(key)!
      s.byDate[i.date] = (s.byDate[i.date] ?? 0) + ing.amount * i.servings
    }
  }

  const logged = days.filter((d) => d.logged)
  const loggedDates = await repos(db).analytics.loggedDates(user.id, to)
  const { current: streak, longest: longestStreak } = streaks(loggedDates, to)
  // "logged x of y days" counts from the first diary day: a range that reaches back to an old
  // weigh-in ("all") would otherwise count years before the diary began as days missed
  const firstLogged = loggedDates.at(-1)
  const counted = firstLogged ? days.filter((d) => d.date >= firstLogged).length : days.length
  const weights = (await repos(db).analytics.weightsBetween(user.id, from, to)).map((w) => ({ date: w.date, weightKg: w.weightKg, source: w.source }))

  return {
    from,
    to,
    days,
    weeks: averages(days, (d) => isoWeek(d.date)),
    months: averages(days, (d) => d.date.slice(0, 7)),
    consistency: {
      days: counted,
      loggedDays: logged.length,
      share: counted ? logged.length / counted : 0,
      averageMealsPerLoggedDay: logged.length ? logged.reduce((a, d) => a + d.meals, 0) / logged.length : 0,
      currentStreak: streak,
      longestStreak,
      incompleteDays: logged.filter((d) => d.incomplete).length,
    },
    supplements: [...suppSeries.entries()].map(([key, v]) => ({ name: key.split('|')[0], unit: v.unit, byDate: v.byDate })),
    bodyWeights: weights,
  }
}

// ---------------------------------------------------------------------- rings --

export const RING_METRICS = ['energy', 'protein', 'carbohydrate', 'fat', 'fibre', 'water', 'supplements'] as const
export type RingMetric = (typeof RING_METRICS)[number]
const RING_NUTRIENTS = ['energy', 'protein', 'carbohydrate', 'fat', 'fibre'] as const

export interface RingDay {
  date: string
  logged: boolean
  /** food plus supplement intakes that count toward totals; absent = unknown. supplements = doses taken */
  values: Partial<Record<RingMetric, number>>
  /** the day's targets; supplements = doses scheduled for that day */
  targets: Partial<Record<RingMetric, number>>
  partial: RingMetric[]
}

/**
 * Per-day values for the rings: energy and macros against that day's targets, and scheduled
 * supplement doses taken against doses due. A dose counts as taken when the supplement was
 * logged that day (one intake per dose); doses are due from the day it joined the stack.
 */
export async function rings(db: Db, user: User, from: string, to: string): Promise<RingDay[]> {
  const entries = await repos(db).analytics.dayEntries(user.id, from, to)
  const intakes = (await repos(db).analytics.intakesBetween(user.id, from, to)).map((i) => ({ date: i.date, nutrients: i.nutrients, counts: i.countsTowardTotals, supplementId: i.supplementId }))
  const stack = await repos(db).analytics.stackSchedules(user.id)
  const targets = await targetHistory(db, user.id)
  const foodBy = byDate(entries)
  const suppBy = byDate(intakes)
  const forDay = await dayTargetsResolver(db, user)
  return eachDate(from, to).map((date) => {
    const food = foodBy.get(date) ?? []
    const supp = suppBy.get(date) ?? []
    const tg = forDay(targetsOn(targets, date), date).targets as Partial<Record<string, number>> | null
    const values: RingDay['values'] = {}
    const target: RingDay['targets'] = {}
    const partial: RingMetric[] = []
    // supplements add what their labels state; a label that does not mention a nutrient says
    // nothing about it, so it never turns a food total into a lower bound
    const sum = sumNutrients(food.map((e) => ({ nutrients: e.nutrients, flags: e.flags })))
    for (const c of RING_NUTRIENTS) {
      const extra = supp.filter((x) => x.counts).map((x) => x.nutrients[c]).filter((v): v is number => v !== undefined)
      const base = food.length ? sum.totals[c] : undefined
      if (base !== undefined || extra.length) values[c] = (base ?? 0) + extra.reduce((a, v) => a + v, 0)
      if (sum.flags[c] === 'partial') partial.push(c)
      if (tg?.[c] !== undefined) target[c] = tg[c]
    }
    const ml = food.reduce((a, e) => a + waterMl(e), 0)
    if (ml > 0) values.water = Math.round(ml)
    if (tg?.water !== undefined) target.water = tg.water
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
    let due = 0
    let taken = 0
    for (const s of stack) {
      const sch = s.schedule
      if (!s.active || !sch || !sch.times.length || s.createdAt.toISOString().slice(0, 10) > date) continue
      if (sch.days.length && !sch.days.includes(weekday)) continue
      due += sch.times.length
      taken += Math.min(sch.times.length, supp.filter((x) => x.supplementId === s.supplementId).length)
    }
    if (due) {
      target.supplements = due
      values.supplements = taken
    }
    return { date, logged: food.length > 0, values, targets: target, partial }
  })
}

// ---------------------------------------------------------------- body weight --

export const weightSchema = z.object({ date: z.iso.date(), weightKg: z.number().min(20).max(400), note: z.string().max(200).nullish() })

export async function upsertWeight(db: Db, userId: string, input: z.infer<typeof weightSchema>) {
  return repos(db).analytics.putWeight(userId, input.date, input.weightKg, input.note ?? null)
}

/** Weigh-ins read from Apple Health / Health Connect on the phone: one per day (the latest there). */
export const healthWeightsSchema = z.object({ items: z.array(z.object({ date: z.iso.date(), weightKg: z.number().min(20).max(400) })).max(2000) })

/**
 * The same rules as openGym's weights: a day without a weigh-in gets the one from Health, a day that
 * already came from Health follows it, a weight entered here (or from openGym) is never replaced.
 */
export async function addHealthWeights(db: Db, userId: string, input: z.infer<typeof healthWeightsSchema>): Promise<{ added: number; updated: number }> {
  const byDate = new Map(input.items.map((i) => [i.date, Math.round(i.weightKg * 100) / 100]))
  if (!byDate.size) return { added: 0, updated: 0 }
  const r = repos(db).analytics
  const cur = new Map((await r.weightsOn(userId, [...byDate.keys()])).map((w) => [w.date, w]))
  let added = 0
  let updated = 0
  for (const [date, kg] of byDate) {
    const w = cur.get(date)
    if (!w) {
      if (await r.addHealthWeight(userId, date, kg)) added++
    } else if (w.source === 'health' && Math.abs(w.weightKg - kg) > 0.001) {
      await r.setWeightKg(w.id, kg)
      updated++
    }
  }
  return { added, updated }
}

export async function listWeights(db: Db, userId: string, from: string, to: string) {
  return repos(db).analytics.weightsBetween(userId, from, to)
}

export async function deleteWeight(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound('weight')
  if (!(await repos(db).analytics.removeWeight(userId, id))) throw notFound('weight')
}

export const measurementSchema = z
  .object({ date: z.iso.date(), kind: z.enum(MEASURE_KINDS), value: z.number().positive().max(400) })
  .refine((m) => m.kind !== 'bodyFat' || m.value <= 75, { message: 'Body fat is a percentage', path: ['value'] })

export async function upsertMeasurement(db: Db, userId: string, input: z.infer<typeof measurementSchema>) {
  return repos(db).analytics.putMeasurement(userId, input.date, input.kind, input.value)
}

export async function listMeasurements(db: Db, userId: string, from: string, to: string) {
  return repos(db).analytics.measurementsBetween(userId, from, to)
}

export async function deleteMeasurement(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound('measurement')
  if (!(await repos(db).analytics.removeMeasurement(userId, id))) throw notFound('measurement')
}

const dayBefore = (date: string) => new Date(Date.parse(date + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10)

/**
 * Days logged in a row, over the whole history rather than the range on screen (a 400-day run
 * would otherwise stop at the chart's edge). `dates` are the logged days up to `to`, newest first.
 * The range usually ends today, and an empty today is still open, not a broken streak: then the
 * current one counts back from yesterday.
 */
export function streaks(dates: string[], to: string) {
  let current = 0
  let expect = dates[0] === to ? to : dayBefore(to)
  for (const d of dates) {
    if (d !== expect) break
    current++
    expect = dayBefore(d)
  }
  let longest = 0
  let run = 0
  for (let i = 0; i < dates.length; i++) {
    run = i > 0 && dates[i] === dayBefore(dates[i - 1]) ? run + 1 : 1
    if (run > longest) longest = run
  }
  return { current, longest }
}

/** "All" reaches back to the first entry or weigh-in, at most ten years, so one request stays bounded. */
export const ALL_YEARS = 10

export async function parseHistoryRange(db: Db, userId: string, params: URLSearchParams) {
  if (params.get('from') !== 'all') return parseRange(params)
  const to = z.iso.date().safeParse(params.get('to'))
  if (!to.success) throw new HttpError(400, 'invalid_range', 'to must be a date')
  const first = await repos(db).analytics.firstDate(userId)
  const floor = `${Number(to.data.slice(0, 4)) - ALL_YEARS}${to.data.slice(4)}`
  const from = !first || first > to.data ? to.data : first < floor ? floor : first
  return { from, to: to.data }
}

export function parseRange(params: URLSearchParams) {
  const r = rangeSchema.safeParse({ from: params.get('from'), to: params.get('to') })
  if (!r.success) throw new HttpError(400, 'invalid_range', r.error.issues[0]?.message ?? 'Invalid range')
  return r.data
}

/**
 * Vitamins and minerals over a range against the reference values for this person. Honest about
 * gaps: `coverage` is the share of eaten energy whose food states this nutrient, and below 60 % the
 * report says "not enough data" instead of "low". Supplements count, and are shown apart.
 */
export async function nutrientReport(db: Db, user: User, from: string, to: string) {
  const entries = await repos(db).analytics.entryNutrients(user.id, from, to)
  const intakes = (await repos(db).analytics.intakesBetween(user.id, from, to)).map((i) => ({ date: i.date, nutrients: i.nutrients, counts: i.countsTowardTotals, name: i.snapshot }))
  const days = new Set(entries.map((e) => e.date)).size
  const { sex, age } = referencePerson(user.settings.profile)
  const totalEnergy = entries.reduce((a, e) => a + (e.nutrients.energy ?? 0), 0)
  const items = DRI_CODES.map((code) => {
    const base = referenceFor(code, sex, age)!
    const own = user.settings.nutrientRefs?.[code]
    const ref = own ? { ...base, value: own } : base
    let food = 0
    let known = 0
    const bySource = new Map<string, number>()
    for (const e of entries) {
      const v = e.nutrients[code]
      if (v === undefined) continue
      food += v
      known += e.nutrients.energy ?? 0
      if (v > 0) bySource.set(e.name, (bySource.get(e.name) ?? 0) + v)
    }
    let supp = 0
    for (const i of intakes) {
      const v = i.counts ? i.nutrients[code] : undefined
      if (v === undefined) continue
      supp += v
      if (v > 0) bySource.set(i.name.name, (bySource.get(i.name.name) ?? 0) + v)
    }
    const coverage = totalEnergy > 0 ? known / totalEnergy : 0
    const avgFood = days ? food / days : 0
    const avgSupp = days ? supp / days : 0
    const avg = avgFood + avgSupp
    // a supplement that alone covers the reference settles it, whatever the food data says
    let status = driStatus(avg, ref, coverage)
    if (status === 'unknown' && !ref.limit && avgSupp >= ref.value && (ref.ul === null || avg <= ref.ul)) status = 'good'
    const sources = [...bySource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, v]) => ({ name, share: food + supp > 0 ? Math.round((v / (food + supp)) * 100) / 100 : 0 }))
    return { code, unit: NUTRIENT_BY_CODE[code].unit, avg: Math.round(avg * 100) / 100, avgFood: Math.round(avgFood * 100) / 100, avgSupp: Math.round(avgSupp * 100) / 100, reference: ref.value, standard: base.value, own: !!own, ul: ref.ul, limit: ref.limit, pct: Math.round((avg / ref.value) * 100), coverage: Math.round(coverage * 100) / 100, status, sources }
  })
  return { from, to, days, sex, age, items }
}

type SourceRow = { id: string; name: string; names: Partial<Record<string, string>>; source: string; basisUnit: string; amount: number; energy: number }
const sourcesCache = new Map<string, { at: number; rows: SourceRow[] }>()

/**
 * Where to get more of one vitamin or mineral: first the foods this person already eats, by what
 * their usual portion brings, then plain catalogue foods ranked per 100 g or per 100 kcal, one per
 * kind of food, so the list is not ten cuts of liver.
 */
export async function nutrientSources(db: Db, user: User, code: NutrientCode, per: '100g' | '100kcal', today: string) {
  const who = referencePerson(user.settings.profile)
  const base = referenceFor(code, who.sex, who.age)
  const own = user.settings.nutrientRefs?.[code]
  const ref = base && own ? { ...base, value: own } : base
  if (!ref || ref.limit) throw new HttpError(400, 'invalid_nutrient', 'No sources list for this nutrient')
  const since = new Date(Date.parse(today + 'T12:00:00Z') - 120 * 86_400_000).toISOString().slice(0, 10)
  const entries = await repos(db).analytics.entryNutrients(user.id, since, today)
  const by = new Map<string, { name: string; foodId: string | null; total: number; times: number }>()
  for (const e of entries) {
    const v = e.nutrients[code]
    if (v === undefined) continue
    const k = e.foodId ?? `n:${e.name}`
    const g = by.get(k) ?? { name: e.name, foodId: e.foodId, total: 0, times: 0 }
    g.total += v
    g.times++
    by.set(k, g)
  }
  const mine = [...by.values()]
    .map((g) => ({ name: g.name, foodId: g.foodId, perPortion: g.total / g.times, times: g.times }))
    .filter((g) => g.perPortion > 0)
    .sort((a, b) => b.perPortion - a.perPortion)
    .slice(0, 6)

  // the same for everyone and slow-ish (every food with this nutrient), so kept for an hour
  const key = `${code}:${per}`
  let catalogue = sourcesCache.get(key)
  if (!catalogue || catalogue.at < Date.now() - 3_600_000) {
    let rows: SourceRow[] = await repos(db).analytics.nutrientSources({ code, per, wider: false })
    if (rows.length < 5) rows = await repos(db).analytics.nutrientSources({ code, per, wider: true })
    catalogue = { at: Date.now(), rows }
    sourcesCache.set(key, catalogue)
  }
  return {
    code,
    unit: NUTRIENT_BY_CODE[code].unit,
    reference: ref.value,
    mine,
    catalogue: catalogue.rows,
  }
}

/** Patterns over the last eight weeks (yesterday back), see `findPatterns`. */
export async function patterns(db: Db, user: User, today: string) {
  const to = new Date(Date.parse(today + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10)
  const from = new Date(Date.parse(today + 'T12:00:00Z') - 56 * 86_400_000).toISOString().slice(0, 10)
  const h = await history(db, user, from, to)
  const entries = await repos(db).analytics.entryNutrients(user.id, from, to)
  return findPatterns(
    h.days.map((d) => ({ date: d.date, complete: d.logged && !d.incomplete && (d.food.energy ?? 0) >= 800, energy: d.food.energy, protein: d.food.protein, fibre: d.food.fibre, targetEnergy: d.targets?.energy ?? null })),
    entries.filter((e) => e.slot !== DRINKS_SLOT).map((e) => ({ date: e.date, slot: e.slot, name: e.name, energy: e.nutrients.energy, protein: e.nutrients.protein })),
    user.settings.mealSlots[0]?.id,
  )
}
