// Apple Health / Health Connect beyond the day's food (appleHealth.ts), each part behind a switch of its
// own on this phone, under the Health switch in Settings → App:
//  - weight: weigh-ins in Health (a scale's app, the Health app itself) come into the weight history,
//    one per day, without replacing one entered here (server: analytics addHealthWeights);
//  - insulin: doses logged here go to Apple Health as insulin delivery, with the blood glucose noted
//    with them as a glucose sample; doses a pump or pen app wrote to Apple Health come into the insulin
//    log, each once. Health Connect has no insulin type: on Android only the glucose goes.
// The phone's app has to know the methods (OnHealthPlugin readWeights, readInsulin, saveDoses …); an
// older build does not, and then the switches do not show. Never throws: Health is a copy of the
// diary and the log, and a failed sync is tried again next time.
import { api } from './api'
import { addDays, localISO } from './format'
import { callNative, hasNativeMethod } from './native'
import { appleHealthEnabled } from './appleHealth'
import type { InsulinDose, InsulinKind } from '@/lib/insulin'

export type HealthExtra = 'weight' | 'insulin'

/** What this phone's Health can do beyond the day's food. */
export interface HealthCapabilities {
  weight: boolean
  /** insulin doses written (iPhone only) */
  insulinWrite: boolean
  /** insulin doses read (iPhone only) */
  insulinRead: boolean
  /** blood glucose written with a dose (both) */
  glucoseWrite: boolean
}

const KEY = { weight: 'on.appleHealth.weight', insulin: 'on.appleHealth.insulin' } as const
const WEIGHT_READ = 'on.appleHealth.weight.readUntil'
const INSULIN_READ = 'on.appleHealth.insulin.readUntil'
const WRITTEN_DOSES = 'on.appleHealth.doses'
const LAST_SYNC = 'on.appleHealth.extras.at'
/** How far back the first read looks, in days. */
export const FIRST_READ_DAYS = 30
/** Doses logged here this many days back are kept in step in Health (an edit a week later still goes). */
export const WRITE_DAYS = 14
const THROTTLE_MS = 10 * 60_000

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** The app knows the methods of the extras (a build from before them does not). */
export const healthExtrasAvailable = () => hasNativeMethod('OnHealth', 'capabilities')

export async function healthCapabilities(): Promise<HealthCapabilities> {
  const none = { weight: false, insulinWrite: false, insulinRead: false, glucoseWrite: false }
  if (!healthExtrasAvailable()) return none
  try {
    return { ...none, ...(await callNative<Partial<HealthCapabilities>>('OnHealth', 'capabilities')) }
  } catch {
    return none
  }
}

export const healthExtraOn = (k: HealthExtra) => appleHealthEnabled() && healthExtrasAvailable() && store()?.getItem(KEY[k]) === '1'

/** Turns one on: Health's dialog for what it needs first. Resolves whether it is on now. */
export async function enableHealthExtra(k: HealthExtra): Promise<boolean> {
  const r = await callNative<{ weight?: boolean; insulin?: boolean }>('OnHealth', 'requestExtras', { [k]: true })
  if (!r[k]) return false
  store()?.setItem(KEY[k], '1')
  // read from FIRST_READ_DAYS back again: what came in before the switch was off counts
  store()?.removeItem(k === 'weight' ? WEIGHT_READ : INSULIN_READ)
  store()?.removeItem(LAST_SYNC)
  return true
}

/** Off on this phone. What came in stays in openNutrition, what went to Health stays there. */
export function disableHealthExtra(k: HealthExtra) {
  const s = store()
  s?.removeItem(KEY[k])
  if (k === 'insulin') s?.removeItem(WRITTEN_DOSES)
}

// ---------------------------------------------------------------- pure parts --

export interface HealthWeight {
  id: string
  /** ISO time */
  at: string
  kg: number
}

/** One weigh-in per local day, the latest of it (a scale may weigh three times a morning). */
export function latestPerDay(items: HealthWeight[], dayOf: (at: string) => string = (at) => localISO(new Date(at))): { date: string; weightKg: number }[] {
  const best = new Map<string, HealthWeight>()
  for (const w of items) {
    if (!(w.kg >= 20 && w.kg <= 400)) continue
    const d = dayOf(w.at)
    const cur = best.get(d)
    if (!cur || cur.at < w.at) best.set(d, w)
  }
  return [...best].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, w]) => ({ date, weightKg: Math.round(w.kg * 100) / 100 }))
}

export interface HealthInsulin {
  id: string
  at: string
  units: number
  /** HKInsulinDeliveryReason */
  reason: 'basal' | 'bolus' | null
}

/** Doses read from Apple Health, as the server takes them. Apple Health knows basal and bolus only. */
export function healthDoses(items: HealthInsulin[], dayOf: (at: string) => string = (at) => localISO(new Date(at))) {
  return items
    .filter((i) => i.units > 0 && i.units <= 300 && !!i.id)
    .map((i) => ({ externalId: i.id, date: dayOf(i.at), takenAt: new Date(i.at).toISOString(), units: Math.round(i.units * 100) / 100, kind: (i.reason === 'basal' ? 'basal' : 'bolus') as InsulinKind }))
}

/** A dose as Health gets it: openNutrition's own id names the samples, so a write replaces the one before. */
export interface DoseOut {
  id: string
  at: string
  units: number
  kind: InsulinKind
  glucose: number | null
}

/**
 * What to write and what to remove so Health matches the doses logged here in the window: a dose that
 * is new or changed since the last write goes, one written before and gone now is removed. Doses read
 * from Health never go back. `written` is what was written before (dose id → fingerprint, with its day).
 */
export function doseChanges(doses: InsulinDose[], written: Record<string, { fp: string; date: string }>, from: string) {
  const save: DoseOut[] = []
  const next: Record<string, { fp: string; date: string }> = {}
  for (const d of doses) {
    if (d.source === 'health' || d.date < from) continue
    const out: DoseOut = { id: d.id, at: d.takenAt, units: d.units, kind: d.kind, glucose: d.glucose }
    const fp = JSON.stringify([out.at, out.units, out.kind, out.glucose])
    next[d.id] = { fp, date: d.date }
    if (written[d.id]?.fp !== fp) save.push(out)
  }
  // a dose of the window that is not there any more was deleted here; older ones are simply forgotten
  const remove = Object.entries(written)
    .filter(([id, w]) => !next[id] && w.date >= from)
    .map(([id]) => id)
  return { save, remove, next }
}

// ---------------------------------------------------------------- the sync --

const readJson = <T>(k: string, fallback: T): T => {
  try {
    return (JSON.parse(store()?.getItem(k) ?? '') as T) ?? fallback
  } catch {
    return fallback
  }
}

/** Since when to read: the last read, a day overlapping (a sample written late), or FIRST_READ_DAYS. */
function readFrom(k: string, now: Date): string {
  const last = store()?.getItem(k)
  const first = new Date(now.getTime() - FIRST_READ_DAYS * 86_400_000)
  if (!last) return first.toISOString()
  const t = new Date(new Date(last).getTime() - 86_400_000)
  return (t < first ? first : t).toISOString()
}

let running: Promise<void> | null = null

/**
 * Weigh-ins in, insulin in and out, as far as the switches say. At most every few minutes unless
 * `force` (a dose was just logged or changed); `insulinLog` is whether the insulin log is on.
 */
export function syncHealthExtras(opts: { insulinLog: boolean; force?: boolean }): Promise<void> {
  if (running) return running
  running = run(opts).finally(() => (running = null))
  return running
}

async function run({ insulinLog, force }: { insulinLog: boolean; force?: boolean }) {
  const s = store()
  if (!s || !healthExtrasAvailable() || !appleHealthEnabled()) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  const now = new Date()
  if (!force && Date.now() - Number(s.getItem(LAST_SYNC) ?? 0) < THROTTLE_MS) return
  s.setItem(LAST_SYNC, String(Date.now()))
  const caps = await healthCapabilities()

  if (healthExtraOn('weight') && caps.weight) {
    try {
      const r = await callNative<{ items: HealthWeight[] }>('OnHealth', 'readWeights', { from: readFrom(WEIGHT_READ, now) })
      const items = latestPerDay(r.items ?? [])
      if (items.length) await api('/api/v1/body-weights/health', { body: { items } })
      s.setItem(WEIGHT_READ, now.toISOString())
    } catch {
      // next time
    }
  }

  if (!insulinLog || !healthExtraOn('insulin')) return
  if (caps.insulinRead) {
    try {
      const r = await callNative<{ items: HealthInsulin[] }>('OnHealth', 'readInsulin', { from: readFrom(INSULIN_READ, now) })
      const items = healthDoses(r.items ?? [])
      if (items.length) await api('/api/v1/insulin/health', { body: { items } })
      s.setItem(INSULIN_READ, now.toISOString())
    } catch {
      // next time
    }
  }
  if (caps.insulinWrite || caps.glucoseWrite) {
    try {
      const today = localISO()
      const from = addDays(today, -(WRITE_DAYS - 1))
      const { items } = await api<{ items: InsulinDose[] }>(`/api/v1/insulin?from=${from}&to=${today}`)
      const { save, remove, next } = doseChanges(items, readJson(WRITTEN_DOSES, {}), from)
      if (save.length) await callNative('OnHealth', 'saveDoses', { doses: save })
      if (remove.length) await callNative('OnHealth', 'removeDoses', { ids: remove })
      s.setItem(WRITTEN_DOSES, JSON.stringify(next))
    } catch {
      // next time
    }
  }
}
