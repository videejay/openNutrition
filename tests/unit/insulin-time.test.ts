import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setDayStart, localISO } from '@/lib/client/format'
import { takenAtOf } from '@/components/Insulin'

// Zurich: the clocks change on 2026-03-29 (02:00 → 03:00) and 2026-10-25 (03:00 → 02:00)
beforeAll(() => {
  process.env.TZ = 'Europe/Zurich'
})
afterEach(() => {
  vi.useRealTimers()
  setDayStart(0)
})

describe('localISO with a day start', () => {
  it('is the day before before the day start, across the autumn clock change', () => {
    setDayStart(4)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-25T02:30:00Z')) // 03:30 CET, the second 02:xx-to-03:xx hour
    expect(localISO()).toBe('2026-10-24')
    vi.setSystemTime(new Date('2026-10-25T03:30:00Z')) // 04:30 CET
    expect(localISO()).toBe('2026-10-25')
  })

  it('takes a given date as it is, whatever the day start', () => {
    setDayStart(4)
    expect(localISO(new Date(2026, 9, 25, 3, 30))).toBe('2026-10-25')
  })
})

describe('takenAtOf', () => {
  it('keeps valid times, with the offset of that moment', () => {
    expect(takenAtOf('2026-03-29', '01:30', 0)).toBe('2026-03-29T01:30:00+01:00')
    expect(takenAtOf('2026-03-29', '03:30', 0)).toBe('2026-03-29T03:30:00+02:00')
    expect(takenAtOf('2026-10-25', '02:30', 0)).toBe('2026-10-25T02:30:00+02:00')
  })

  it('moves a time the clock skips to the time the phone uses, with that offset', () => {
    const r = takenAtOf('2026-03-29', '02:30', 0)
    expect(r).toBe('2026-03-29T03:30:00+02:00')
    expect(Date.parse(r)).toBe(Date.parse('2026-03-29T01:30:00Z'))
  })

  it('reads a late day start into the next calendar date', () => {
    expect(takenAtOf('2026-03-28', '01:30', 4)).toBe('2026-03-29T01:30:00+01:00')
  })
})
