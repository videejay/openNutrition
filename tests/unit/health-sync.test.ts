import { describe, expect, it } from 'vitest'
import { doseChanges, healthDoses, latestPerDay } from '@/lib/client/healthSync'
import type { InsulinDose } from '@/lib/insulin'

// days by UTC, so the tests do not depend on the machine's time zone
const utcDay = (at: string) => at.slice(0, 10)

describe('latestPerDay', () => {
  it('keeps the latest weigh-in of each day, in day order, and drops impossible values', () => {
    const r = latestPerDay(
      [
        { id: 'a', at: '2026-11-03T06:10:00.000Z', kg: 81.2 },
        { id: 'b', at: '2026-11-03T06:30:00.000Z', kg: 80.95 },
        { id: 'c', at: '2026-11-01T07:00:00.000Z', kg: 82.0456 },
        { id: 'd', at: '2026-11-02T07:00:00.000Z', kg: 5 },
      ],
      utcDay,
    )
    expect(r).toEqual([
      { date: '2026-11-01', weightKg: 82.05 },
      { date: '2026-11-03', weightKg: 80.95 },
    ])
  })
})

describe('healthDoses', () => {
  it('maps Apple Health reasons to basal and bolus and keeps the sample id', () => {
    expect(
      healthDoses(
        [
          { id: 'X1', at: '2026-11-03T07:00:00.000Z', units: 6.333, reason: 'bolus' },
          { id: 'X2', at: '2026-11-03T22:00:00.000Z', units: 18, reason: 'basal' },
          { id: 'X3', at: '2026-11-03T12:00:00.000Z', units: 2, reason: null },
          { id: 'X4', at: '2026-11-03T12:00:00.000Z', units: 0, reason: 'bolus' },
        ],
        utcDay,
      ),
    ).toEqual([
      { externalId: 'X1', date: '2026-11-03', takenAt: '2026-11-03T07:00:00.000Z', units: 6.33, kind: 'bolus' },
      { externalId: 'X2', date: '2026-11-03', takenAt: '2026-11-03T22:00:00.000Z', units: 18, kind: 'basal' },
      { externalId: 'X3', date: '2026-11-03', takenAt: '2026-11-03T12:00:00.000Z', units: 2, kind: 'bolus' },
    ])
  })
})

describe('doseChanges', () => {
  const dose = (o: Partial<InsulinDose>): InsulinDose => ({ id: 'd1', date: '2026-11-03', takenAt: '2026-11-03T07:00:00.000Z', units: 4, kind: 'bolus', insulin: null, glucose: 120, note: null, source: 'manual', ...o })

  it('writes new doses, never one read from Health', () => {
    const r = doseChanges([dose({}), dose({ id: 'h1', source: 'health' })], {}, '2026-10-21')
    expect(r.save.map((d) => d.id)).toEqual(['d1'])
    expect(r.save[0]).toEqual({ id: 'd1', at: '2026-11-03T07:00:00.000Z', units: 4, kind: 'bolus', glucose: 120 })
    expect(Object.keys(r.next)).toEqual(['d1'])
  })

  it('writes a dose again only when it changed, and removes one deleted here', () => {
    const first = doseChanges([dose({}), dose({ id: 'd2' })], {}, '2026-10-21').next
    const same = doseChanges([dose({}), dose({ id: 'd2' })], first, '2026-10-21')
    expect(same.save).toEqual([])
    expect(same.remove).toEqual([])
    const edited = doseChanges([dose({ units: 5 })], first, '2026-10-21')
    expect(edited.save.map((d) => d.units)).toEqual([5])
    expect(edited.remove).toEqual(['d2'])
  })

  it('forgets doses that left the window instead of removing them from Health', () => {
    const before = { old: { fp: 'x', date: '2026-10-01' } }
    const r = doseChanges([], before, '2026-10-21')
    expect(r.remove).toEqual([])
    expect(r.next).toEqual({})
  })
})
