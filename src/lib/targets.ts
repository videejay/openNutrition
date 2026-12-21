// Suggested daily targets from a few answers. Resting energy uses the Mifflin-St Jeor equation
// (or the value someone had measured, when they enter one),
// daily energy multiplies it by an activity factor (everyday movement plus training days), and
// the goal shifts it by a weekly pace in % of body weight (7700 kcal per kg). Protein and fat are
// set per kg of body weight, fat kept between a fifth and about a third of the energy, carbohydrate
// takes the rest. These are a starting point the user edits, not a prescription; the result says
// how it was derived, and the weekly check-in replaces the estimate with what really happens.
//
// Dec 2026, from a lifter's review (Discord): the old factors (1.25 / 1.4 / 1.6 + 0.05 a training
// day) put lean people 25 % over what they burn, a pace in fixed kg is too much for a 50 kg person
// and too little for a 120 kg one, and fat at a quarter of the energy came to 1.2 g/kg.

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

/** The weekly pace in % of body weight: slows down by itself as the weight comes off. */
export const PACE_PCT_PER_WEEK: Record<'lose' | 'gain', Record<Pace, number>> = {
  lose: { easy: 0.25, normal: 0.5, fast: 0.75 },
  gain: { easy: 0.1, normal: 0.15, fast: 0.25 },
}
/** kg a week for a goal and pace at this body weight, signed (losing is negative). */
export function paceKgPerWeek(goal: 'lose' | 'gain', pace: Pace, weightKg: number): number {
  return ((goal === 'lose' ? -1 : 1) * Math.round(PACE_PCT_PER_WEEK[goal][pace] * weightKg * 10)) / 1000
}
export const EVERYDAY_FACTOR: Record<Everyday, number> = { sitting: 1.2, mixed: 1.35, active: 1.5 }
/** what each training day a week adds to the factor */
export const TRAINING_STEP = 0.04
export function activityFactor(everyday: Everyday, trainingDays: number): number {
  return Math.min(2, EVERYDAY_FACTOR[everyday] + TRAINING_STEP * Math.min(7, Math.max(0, trainingDays)))
}
export const FAT_PER_KG = 0.8
/** Protein per kg: 2 g in a deficit or a surplus, 1.6 g when holding, 1.8 g when holding with three or more training days. */
export function proteinPerKg(goal: Goal, trainingDays: number): number {
  if (goal === 'maintain') return trainingDays >= 3 ? 1.8 : 1.6
  return 2.0
}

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
  const tdee = bmr * activityFactor(p.everyday, p.trainingDays)
  let adjustment = 0
  if (p.goal === 'lose' || p.goal === 'gain') adjustment = (paceKgPerWeek(p.goal, p.pace ?? 'normal', p.weightKg) * 7700) / 7
  else if (p.goal === 'recomp') adjustment = -0.05 * tdee
  const floor = Math.max(bmr, sex === 'male' ? 1500 : 1200)
  const raw = tdee + adjustment
  const energy = round(Math.max(raw, floor), 10)
  const protein = round(proteinPerKg(p.goal, p.trainingDays) * p.weightKg, 5)
  // 0.8 g/kg keeps hormones where they belong; a fifth of the energy at least, about a third at most
  const fat = round(Math.min((energy * 0.35) / 9, Math.max((energy * 0.2) / 9, FAT_PER_KG * p.weightKg)), 5)
  const carbohydrate = round(Math.max(0, (energy - protein * 4 - fat * 9) / 4), 5)
  const fibre = round(Math.max(25, (energy / 1000) * 14), 1)
  const water = Math.min(4000, Math.max(1500, round(35 * p.weightKg + Math.max(0, p.trainingDays - 3) * 100, 100)))
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), adjustment: Math.round(adjustment), floored: raw < floor, energy, protein, carbohydrate, fat, fibre, water }
}
