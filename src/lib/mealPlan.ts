// A meal plan: saved meals set to a meal on certain weekdays ("oats for breakfast, Monday to
// Friday"). Today shows each one in its meal until it is eaten; one tap on the check logs it.
// Days are 0 = Sunday to 6 = Saturday, like Date.getUTCDay and the day targets.

export interface MealPlanItem {
  /** short id of this line of the plan */
  id: string
  /** the saved meal */
  mealId: string
  /** the meal slot it goes into */
  slot: string
  /** weekdays, 0 = Sunday */
  days: number[]
}

export const MAX_PLAN = 40

/** The weekday of an ISO date, 0 = Sunday, the same everywhere on earth. */
export const weekdayOf = (date: string) => new Date(Date.parse(date + 'T12:00:00Z')).getUTCDay()

/** What the plan puts on this date, in plan order. */
export function plannedOn(plan: MealPlanItem[] | null | undefined, date: string): MealPlanItem[] {
  const d = weekdayOf(date)
  return (plan ?? []).filter((p) => p.days.includes(d))
}

/** Logged already: an entry from that saved meal sits in that meal on that day. */
export const isLogged = (item: Pick<MealPlanItem, 'mealId' | 'slot'>, entries: { savedMealId?: string | null; mealSlot: string }[]) =>
  entries.some((e) => e.savedMealId === item.mealId && e.mealSlot === item.slot)

/** Tidy a plan: known weekdays once each and sorted, no line without a day, no repeats of the same meal in the same slot. */
export function cleanPlan(plan: MealPlanItem[]): MealPlanItem[] {
  const out: MealPlanItem[] = []
  for (const p of plan) {
    const days = [...new Set(p.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    if (!days.length) continue
    const same = out.find((o) => o.mealId === p.mealId && o.slot === p.slot)
    if (same) same.days = [...new Set([...same.days, ...days])].sort((a, b) => a - b)
    else out.push({ ...p, days })
  }
  return out.slice(0, MAX_PLAN)
}

export const newPlanId = () => Math.random().toString(36).slice(2, 10)
