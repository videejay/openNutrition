import { describe, expect, it } from 'vitest'
import { adjustForDay, balanceWeek, isTrainingDay, MAX_DAY_SWAPS, setDaySwap, swappedDay, trainingPerWeek, weekBalance, type DayTargetsConf } from '@/lib/dayTargets'

const conf: DayTargetsConf = { enabled: true, source: 'weekdays', weekdays: [1, 3, 5], extraKcal: 200 }
const base = { energy: 2500, protein: 170, carbohydrate: 280, fat: 80 }

describe('training-day targets', () => {
  it('adds on training days, takes back on rest days, and the week adds up', () => {
    const train = adjustForDay(base, conf, true, 3)
    const rest = adjustForDay(base, conf, false, 3)
    expect(train.targets).toEqual({ energy: 2700, protein: 170, carbohydrate: 330, fat: 80 })
    expect(rest.targets!.energy).toBe(2350)
    expect(3 * train.targets!.energy! + 4 * rest.targets!.energy!).toBe(7 * 2500)
  })
  it('does nothing when off, without an energy target, or with 0 or 7 training days', () => {
    expect(adjustForDay(base, { ...conf, enabled: false }, true, 3).targets).toEqual(base)
    expect(adjustForDay({ protein: 170 }, conf, true, 3).targets).toEqual({ protein: 170 })
    expect(adjustForDay(base, conf, true, 7).delta).toBe(0)
  })
  it('knows training days by weekday or from openGym (done beats plan, unknown is rest)', () => {
    expect(isTrainingDay(conf, '2026-10-19', null)).toBe(true) // a Monday
    expect(isTrainingDay(conf, '2026-10-18', null)).toBe(false)
    const og = { done: new Set(['2026-10-14']), plan: { '2026-10-20': 'Legs', '2026-10-21': 'rest' } }
    const c = { ...conf, source: 'opengym' as const }
    expect(isTrainingDay(c, '2026-10-14', og)).toBe(true)
    expect(isTrainingDay(c, '2026-10-20', og)).toBe(true)
    expect(isTrainingDay(c, '2026-10-21', og)).toBe(false)
    expect(isTrainingDay(c, '2026-10-15', og)).toBe(false)
    const two = (days: string[]) => Object.fromEntries([...days, ...days].map((p, i) => [`d${i}`, p]))
    expect(trainingPerWeek(c, { plan: two(['Legs', 'rest', 'Push', 'rest', 'Pull', 'rest', 'rest']) })).toBe(3)
  })
  it('counts the free days openGym leaves out of its plan as rest (#90)', () => {
    const c = { ...conf, source: 'opengym' as const }
    // 14 days ahead, 10 workouts listed, the 4 free days missing
    const plan = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`2026-12-${String(10 + i).padStart(2, '0')}`, 'Full body']))
    expect(trainingPerWeek(c, { plan })).toBe(5)
    expect(trainingPerWeek(c, { plan: {} }, 4)).toBe(4) // no plan (a rotation): the setup's number
  })
})

describe('training-day targets: limits', () => {
  it('rest days never drop below three quarters of the base, and repeated weekdays count once', () => {
    const r = adjustForDay({ energy: 2000, carbohydrate: 200 }, { enabled: true, source: 'weekdays', weekdays: [1, 2, 3, 4, 5, 6], extraKcal: 1000 }, false, 6)
    expect(r.targets!.energy).toBe(1500)
    expect(trainingPerWeek({ enabled: true, source: 'weekdays', weekdays: [1, 1, 1], extraKcal: 200 })).toBe(1)
  })
  it('a custom week moves each weekday by its own amount, carbs carry it', () => {
    // Sunday first: a refeed Saturday, lower weekdays
    const c: DayTargetsConf = { ...conf, source: 'custom', perDay: [0, -100, -100, -100, -100, -100, 500] }
    expect(weekBalance(c.perDay)).toBe(0)
    expect(adjustForDay(base, c, null, 0, '2026-10-24').targets).toEqual({ energy: 3000, protein: 170, carbohydrate: 405, fat: 80 }) // a Saturday
    expect(adjustForDay(base, c, null, 0, '2026-10-19')).toMatchObject({ delta: -100, targets: { energy: 2400, carbohydrate: 255 } })
    expect(adjustForDay(base, c, null, 0, '2026-10-18').delta).toBe(0)
    expect(isTrainingDay(c, '2026-10-19', null)).toBe(null)
    // never below 60 % of the base, whatever was typed
    expect(adjustForDay(base, { ...c, perDay: [-1500, 0, 0, 0, 0, 0, 0] }, null, 0, '2026-10-18').targets!.energy).toBe(1500)
  })
  it('balancing a custom week keeps the high days and spreads the difference over the others', () => {
    const b = balanceWeek([0, 0, 0, 0, 0, 300, 400])
    expect(b.slice(5)).toEqual([300, 400])
    expect(weekBalance(b)).toBe(0)
    expect(Math.max(...b.slice(0, 5)) - Math.min(...b.slice(0, 5))).toBeLessThanOrEqual(10)
    expect(weekBalance(balanceWeek([-200, 0, 0, 0, 0, 0, 0]))).toBe(0)
    expect(weekBalance(balanceWeek([100, 100, 100, 100, 100, 100, 100]))).toBe(0)
    expect(balanceWeek([0, -50, 0, 50, 0, 0, 0])).toEqual([0, -50, 0, 50, 0, 0, 0])
  })
  it('a swapped day wins over the schedule, but only where there is a schedule (#91)', () => {
    expect(swappedDay(false, 'train')).toBe(true)
    expect(swappedDay(true, 'rest')).toBe(false)
    expect(swappedDay(true, undefined)).toBe(true)
    expect(swappedDay(null, 'train')).toBe(null) // off, or "My own week"
  })
  it('stores only real swaps: same as the schedule or null clears the day, and old ones go first', () => {
    let s = setDaySwap(undefined, '2026-12-14', 'rest', true)
    expect(s).toEqual({ '2026-12-14': 'rest' })
    s = setDaySwap(s, '2026-12-15', 'train', false)
    expect(s).toEqual({ '2026-12-14': 'rest', '2026-12-15': 'train' })
    expect(setDaySwap(s, '2026-12-14', 'train', true)).toEqual({ '2026-12-15': 'train' })
    expect(setDaySwap(s, '2026-12-15', null, false)).toEqual({ '2026-12-14': 'rest' })
    const many = Object.fromEntries(Array.from({ length: MAX_DAY_SWAPS }, (_, i) => [new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 'train' as const]))
    const kept = setDaySwap(many, '2026-12-14', 'rest', true)
    expect(Object.keys(kept)).toHaveLength(MAX_DAY_SWAPS)
    expect(kept['2025-01-01']).toBeUndefined()
    expect(kept['2026-12-14']).toBe('rest')
  })
  it('a swap moves one day only: a moved session keeps the week, an extra one adds its bonus', () => {
    const train = adjustForDay(base, conf, true, 3).targets!.energy!
    const rest = adjustForDay(base, conf, false, 3).targets!.energy!
    // Monday swapped to rest, Tuesday to training: still 3 and 4
    expect(3 * train + 4 * rest).toBe(7 * 2500)
    // an extra session on Sunday: 4 training days, the rest-day minus unchanged
    expect(4 * train + 3 * rest - 7 * 2500).toBe(200 + 150)
  })
})
