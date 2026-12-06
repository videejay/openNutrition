import { describe, expect, it } from 'vitest'
import { streaks } from '@/modules/analytics/service'

// newest first, like the repository returns them
const run = (to: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(to + 'T00:00:00Z') - i * 86_400_000).toISOString().slice(0, 10))

describe('streaks', () => {
  it('counts a run longer than any chart range', () => {
    expect(streaks(run('2026-12-04', 420), '2026-12-04')).toEqual({ current: 420, longest: 420 })
  })
  it('an empty today keeps the run, an empty yesterday ends it', () => {
    expect(streaks(run('2026-12-04', 420), '2026-12-05').current).toBe(420)
    expect(streaks(run('2026-12-04', 420), '2026-12-06')).toEqual({ current: 0, longest: 420 })
  })
  it('the longest run survives a gap', () => {
    expect(streaks([...run('2026-12-06', 3), ...run('2026-11-30', 10)], '2026-12-06')).toEqual({ current: 3, longest: 10 })
    expect(streaks([], '2026-12-06')).toEqual({ current: 0, longest: 0 })
  })
})
