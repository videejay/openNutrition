import { describe, expect, it } from 'vitest'
import { cleanPlan, isLogged, plannedOn, weekdayOf } from '@/lib/mealPlan'

const plan = [
  { id: 'a', mealId: 'oats', slot: 'breakfast', days: [1, 2, 3, 4, 5] },
  { id: 'b', mealId: 'pancakes', slot: 'breakfast', days: [0, 6] },
  { id: 'c', mealId: 'rice', slot: 'lunch', days: [1, 3] },
]

describe('meal plan', () => {
  it('knows the weekday of a date, 0 = Sunday', () => {
    expect(weekdayOf('2026-12-07')).toBe(1)
    expect(weekdayOf('2026-12-13')).toBe(0)
    expect(weekdayOf('2026-12-12')).toBe(6)
  })

  it('puts on a day only what is planned for its weekday', () => {
    expect(plannedOn(plan, '2026-12-07').map((p) => p.id)).toEqual(['a', 'c'])
    expect(plannedOn(plan, '2026-12-08').map((p) => p.id)).toEqual(['a'])
    expect(plannedOn(plan, '2026-12-13').map((p) => p.id)).toEqual(['b'])
    expect(plannedOn(undefined, '2026-12-07')).toEqual([])
  })

  it('counts a planned meal as eaten only from that meal in that slot', () => {
    expect(isLogged(plan[0], [{ savedMealId: 'oats', mealSlot: 'breakfast' }])).toBe(true)
    expect(isLogged(plan[0], [{ savedMealId: 'oats', mealSlot: 'lunch' }])).toBe(false)
    expect(isLogged(plan[0], [{ savedMealId: null, mealSlot: 'breakfast' }, { mealSlot: 'breakfast' }])).toBe(false)
  })

  it('tidies days, merges repeats and drops lines without a day', () => {
    expect(
      cleanPlan([
        { id: 'a', mealId: 'm', slot: 's', days: [3, 1, 3, 9, -1] },
        { id: 'b', mealId: 'm', slot: 's', days: [0] },
        { id: 'c', mealId: 'm', slot: 't', days: [] },
      ]),
    ).toEqual([{ id: 'a', mealId: 'm', slot: 's', days: [0, 1, 3] }])
  })
})
