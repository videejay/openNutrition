// Suggested daily targets from a few answers. Resting energy uses the Mifflin-St Jeor equation
// (or the value someone had measured, when they enter one),
// daily energy multiplies it by an activity factor (everyday movement plus training days), and
// the goal shifts it by a weekly pace (7700 kcal per kg of body weight). Protein is set per kg
// of body weight, fat at a quarter of the energy, carbohydrate takes the rest. These are a
// starting point the user edits, not a prescription; the result says how it was derived.

export type Goal = 'lose' | 'maintain' | 'gain' | 'recomp'
export type Pace = 'easy' | 'normal' | 'fast'
export type Sex = 'male' | 'female' | 'other'
export type Everyday = 'sitting' | 'mixed' | 'active'

export interface Profile {
  goal: Goal
  pace?: Pace
  sex: Sex
  /** with sex 'other': calculate like this body; absent = the average of both */
  calcAs?: 'male' | 'female'
  birthYear: number
  heightCm: number
  weightKg: number
  everyday: Everyday
  trainingDays: number
  /** resting energy someone had measured (indirect calorimetry), kcal; used instead of the formula (#8) */
  restingKcal?: number
}

export const PACE_KG_PER_WEEK: Record<'lose' | 'gain', Record<Pace, number>> = {
  lose: { easy: 0.25, normal: 0.5, fast: 0.75 },
  gain: { easy: 0.1, normal: 0.25, fast: 0.4 },
}
const EVERYDAY_FACTOR: Record<Everyday, number> = { sitting: 1.25, mixed: 1.4, active: 1.6 }
const PROTEIN_PER_KG: Record<Goal, number> = { lose: 2.0, maintain: 1.6, gain: 1.8, recomp: 2.0 }

export interface Suggestion {
  bmr: number
  tdee: number
  /** daily energy change for the goal, kcal (negative = deficit) */
  adjustment: number
  /** true when the floor (resting energy, or 1200/1500 kcal) lifted the target */
  floored: boolean
  energy: number
  protein: number
  carbohydrate: number
  fat: number
  fibre: number
  /** ml per day: 35 ml per kg, a little more with many training days, within 1.5 to 4 l */
  water: number
}

const round = (v: number, step: number) => Math.round(v / step) * step

export function suggestTargets(p: Profile, year = new Date().getFullYear()): Suggestion {
  const age = Math.min(100, Math.max(14, year - p.birthYear))
  const sex = p.sex === 'other' && p.calcAs ? p.calcAs : p.sex
  const sexTerm = sex === 'male' ? 5 : sex === 'female' ? -161 : -78
  const bmr = p.restingKcal && p.restingKcal > 0 ? p.restingKcal : 10 * p.weightKg + 6.25 * p.heightCm - 5 * age + sexTerm
  const factor = Math.min(2.1, EVERYDAY_FACTOR[p.everyday] + 0.05 * Math.min(7, Math.max(0, p.trainingDays)))
  const tdee = bmr * factor
  let adjustment = 0
  if (p.goal === 'lose' || p.goal === 'gain') {
    const kg = PACE_KG_PER_WEEK[p.goal][p.pace ?? 'normal']
    adjustment = ((p.goal === 'lose' ? -1 : 1) * kg * 7700) / 7
  } else if (p.goal === 'recomp') adjustment = -0.05 * tdee
  const floor = Math.max(bmr, sex === 'male' ? 1500 : 1200)
  const raw = tdee + adjustment
  const energy = round(Math.max(raw, floor), 10)
  const protein = round(PROTEIN_PER_KG[p.goal] * p.weightKg, 5)
  const fat = round(Math.max((energy * 0.25) / 9, 0.6 * p.weightKg), 5)
  const carbohydrate = round(Math.max(0, (energy - protein * 4 - fat * 9) / 4), 5)
  const fibre = round(Math.max(25, (energy / 1000) * 14), 1)
  const water = Math.min(4000, Math.max(1500, round(35 * p.weightKg + Math.max(0, p.trainingDays - 3) * 100, 100)))
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), adjustment: Math.round(adjustment), floored: raw < floor, energy, protein, carbohydrate, fat, fibre, water }
}
