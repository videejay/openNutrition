import { describe, expect, it } from 'vitest'
import { insulinDays, type InsulinDose } from '@/lib/insulin'
import { TODAY_CARDS, optionalCardOn, todayOrder } from '@/lib/todayLayout'

const d = (o: Partial<InsulinDose>): InsulinDose => ({ id: Math.random().toString(36), date: '2026-11-02', takenAt: '2026-11-02T08:00:00.000Z', units: 4, kind: 'bolus', insulin: null, glucose: null, note: null, source: 'manual', ...o })

describe('insulinDays', () => {
  it('groups by day, newest first, and adds the units up per day and per type', () => {
    const days = insulinDays([
      d({ units: 4.5 }),
      d({ takenAt: '2026-11-02T21:00:00.000Z', units: 16, kind: 'basal' }),
      d({ takenAt: '2026-11-02T12:00:00.000Z', units: 0.1 }),
      d({ takenAt: '2026-11-02T13:00:00.000Z', units: 0.2 }),
      d({ date: '2026-11-03', takenAt: '2026-11-03T07:00:00.000Z', units: 2, kind: 'correction' }),
    ])
    expect(days.map((x) => x.date)).toEqual(['2026-11-03', '2026-11-02'])
    expect(days[1].total).toBe(20.8)
    expect(days[1].byKind).toEqual({ bolus: 4.8, basal: 16 })
    expect(days[1].doses.map((x) => x.takenAt.slice(11, 16))).toEqual(['21:00', '13:00', '12:00', '08:00'])
  })
  it('is empty for no doses', () => {
    expect(insulinDays([])).toEqual([])
  })
})

describe('the insulin card on Today', () => {
  it('has a place after the supplements, also for an order saved before it existed', () => {
    expect(TODAY_CARDS.indexOf('insulin')).toBe(TODAY_CARDS.indexOf('supplements') + 1)
    const old = ['meals', 'supplements', 'overview', 'note']
    const order = todayOrder({ order: old, hidden: [] })
    expect(order.indexOf('insulin')).toBe(order.indexOf('supplements') + 1)
  })
  it('only exists while the log is switched on (off by default)', () => {
    expect(optionalCardOn('insulin', {})).toBe(false)
    expect(optionalCardOn('insulin', { insulin: { enabled: false } })).toBe(false)
    expect(optionalCardOn('insulin', { insulin: { enabled: true } })).toBe(true)
    expect(optionalCardOn('fasting', {})).toBe(false)
    expect(optionalCardOn('meals', {})).toBe(true)
  })
})

describe('takenAtOf', () => {
  it('writes the wall clock with the offset, and a small-hours dose after a late day start on the next date', async () => {
    const { takenAtOf } = await import('@/components/Insulin')
    const a = takenAtOf('2026-11-07', '08:15')
    expect(a).toMatch(/^2026-11-07T08:15:00[+-]\d{2}:\d{2}$/)
    expect(new Date(a).getHours()).toBe(8)
    expect(takenAtOf('2026-11-07', '01:30', 4).slice(0, 16)).toBe('2026-11-08T01:30')
    expect(takenAtOf('2026-11-07', '05:00', 4).slice(0, 10)).toBe('2026-11-07')
    expect(takenAtOf('2026-11-07', '04:00', 4).slice(0, 10)).toBe('2026-11-07')
  })
})
