import { describe, expect, it } from 'vitest'
import { suggestTargets, type Profile } from '@/lib/targets'

const base: Profile = { goal: 'maintain', sex: 'male', birthYear: 1996, heightCm: 180, weightKg: 80, everyday: 'sitting', trainingDays: 4 }

describe('suggestTargets', () => {
  it('uses Mifflin-St Jeor and an activity factor', () => {
    const s = suggestTargets(base, 2026) // age 30
    expect(s.bmr).toBe(1780) // 800 + 1125 - 150 + 5
    expect(s.tdee).toBe(Math.round(1780 * 1.45))
    expect(s.adjustment).toBe(0)
    expect(s.energy).toBe(2580)
  })
  it('splits energy into protein per kg, a quarter fat and carbs for the rest', () => {
    const s = suggestTargets(base, 2026)
    expect(s.protein).toBe(130) // 1.6 g/kg
    expect(s.fat).toBe(70) // 2580 * 0.25 / 9 = 71.7 -> 70
    expect(s.carbohydrate).toBe(Math.round((2580 - 130 * 4 - 70 * 9) / 4 / 5) * 5)
    expect(s.protein * 4 + s.fat * 9 + s.carbohydrate * 4).toBeGreaterThan(2550)
  })
  it('applies the weekly pace for losing and gaining', () => {
    const lose = suggestTargets({ ...base, goal: 'lose', pace: 'normal' }, 2026)
    expect(lose.adjustment).toBe(-550)
    expect(lose.protein).toBe(160)
    const gain = suggestTargets({ ...base, goal: 'gain', pace: 'easy' }, 2026)
    expect(gain.adjustment).toBe(110)
  })
  it('suggests a water goal from body weight and training', () => {
    expect(suggestTargets(base, 2026).water).toBe(2900) // 80 kg * 35 + 1 extra training day
    expect(suggestTargets({ ...base, weightKg: 40, trainingDays: 0 }, 2026).water).toBe(1500)
    expect(suggestTargets({ ...base, weightKg: 150, trainingDays: 7 }, 2026).water).toBe(4000)
  })
  it('never goes below resting energy or the minimum', () => {
    const s = suggestTargets({ ...base, sex: 'female', weightKg: 48, heightCm: 155, birthYear: 1970, goal: 'lose', pace: 'fast', trainingDays: 0 }, 2026)
    expect(s.floored).toBe(true)
    expect(s.energy).toBeGreaterThanOrEqual(1200)
    expect(s.energy).toBeGreaterThanOrEqual(s.bmr - 5)
  })

  it('"other" can calculate with either set of values, or stays in the middle', () => {
    const mid = suggestTargets({ ...base, sex: 'other' }, 2026)
    const asMale = suggestTargets({ ...base, sex: 'other', calcAs: 'male' }, 2026)
    const asFemale = suggestTargets({ ...base, sex: 'other', calcAs: 'female' }, 2026)
    expect(asMale.bmr).toBe(suggestTargets(base, 2026).bmr)
    expect(asFemale.bmr).toBe(suggestTargets({ ...base, sex: 'female' }, 2026).bmr)
    expect(mid.bmr).toBe(Math.round((asMale.bmr + asFemale.bmr) / 2))
    // the pick means nothing for someone who chose male or female
    expect(suggestTargets({ ...base, calcAs: 'female' }, 2026).bmr).toBe(suggestTargets(base, 2026).bmr)
  })
})

describe('a measured resting energy (#8)', () => {
  const base = { goal: 'maintain' as const, sex: 'male' as const, birthYear: 1996, heightCm: 180, weightKg: 80, everyday: 'mixed' as const, trainingDays: 3 }
  it('replaces the formula, and everything else builds on it', () => {
    const formula = suggestTargets(base, 2026)
    const measured = suggestTargets({ ...base, restingKcal: 2000 }, 2026)
    expect(formula.bmr).not.toBe(2000)
    expect(measured.bmr).toBe(2000)
    expect(measured.tdee).toBe(Math.round(2000 * (1.4 + 0.15)))
  })
  it('without one, nothing changes', () => {
    expect(suggestTargets({ ...base, restingKcal: undefined }, 2026)).toEqual(suggestTargets(base, 2026))
  })
})
