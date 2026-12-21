import { describe, expect, it } from 'vitest'
import { suggestTargets, type Profile } from '@/lib/targets'

const base: Profile = { goal: 'maintain', sex: 'male', birthYear: 1996, heightCm: 180, weightKg: 80, everyday: 'sitting', trainingDays: 4 }

describe('suggestTargets', () => {
  it('uses Mifflin-St Jeor and an activity factor', () => {
    const s = suggestTargets(base, 2026) // age 30
    expect(s.bmr).toBe(1780) // 800 + 1125 - 150 + 5
    expect(s.tdee).toBe(Math.round(1780 * 1.36)) // 1.2 sitting + 4 × 0.04
    expect(s.adjustment).toBe(0)
    expect(s.energy).toBe(2420)
  })
  it('splits energy into protein and fat per kg and carbs for the rest', () => {
    const s = suggestTargets(base, 2026)
    expect(s.protein).toBe(145) // 1.8 g/kg: holding, with four training days
    expect(s.fat).toBe(65) // 0.8 g/kg = 64 -> 65
    expect(s.carbohydrate).toBe(Math.round((2420 - 145 * 4 - 65 * 9) / 4 / 5) * 5)
    expect(s.protein * 4 + s.fat * 9 + s.carbohydrate * 4).toBeGreaterThan(2390)
  })
  it('applies the weekly pace for losing and gaining', () => {
    const lose = suggestTargets({ ...base, goal: 'lose', pace: 'normal' }, 2026)
    expect(lose.adjustment).toBe(-440) // 0.5 % of 80 kg = 0.4 kg a week
    expect(lose.protein).toBe(160)
    const gain = suggestTargets({ ...base, goal: 'gain', pace: 'easy' }, 2026)
    expect(gain.adjustment).toBe(88) // 0.1 % = 80 g a week
    expect(gain.protein).toBe(160)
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

describe('a lean lifter (Discord review, Dec 2026)', () => {
  const lifter: Profile = { goal: 'gain', pace: 'normal', sex: 'male', birthYear: 1990, heightCm: 172, weightKg: 63, everyday: 'mixed', trainingDays: 4 }
  it('gains about 100 g a week, eats 2 g/kg protein and about 0.8 g/kg fat', () => {
    const s = suggestTargets(lifter, 2026)
    expect(Math.round((s.adjustment * 7) / 7700 * 1000)).toBe(95) // 0.15 % of 63 kg
    expect(s.protein).toBe(125) // 2 g/kg = 126
    expect(s.fat).toBe(55) // 0.8 g/kg = 50 g, lifted to a fifth of ~2,360 kcal
  })
  it('keeps fat between a fifth and about a third of the energy', () => {
    const heavy = suggestTargets({ ...lifter, goal: 'lose', weightKg: 140, heightCm: 175, everyday: 'sitting', trainingDays: 0 }, 2026)
    expect(heavy.fat * 9).toBeLessThanOrEqual(heavy.energy * 0.35 + 45)
    const light = suggestTargets({ ...lifter, weightKg: 45, heightCm: 190, everyday: 'active', trainingDays: 7 }, 2026)
    expect(light.fat * 9).toBeGreaterThanOrEqual(light.energy * 0.2 - 45)
  })
})

describe('a measured resting energy (#8)', () => {
  const base = { goal: 'maintain' as const, sex: 'male' as const, birthYear: 1996, heightCm: 180, weightKg: 80, everyday: 'mixed' as const, trainingDays: 3 }
  it('replaces the formula, and everything else builds on it', () => {
    const formula = suggestTargets(base, 2026)
    const measured = suggestTargets({ ...base, restingKcal: 2000 }, 2026)
    expect(formula.bmr).not.toBe(2000)
    expect(measured.bmr).toBe(2000)
    expect(measured.tdee).toBe(Math.round(2000 * (1.35 + 0.12)))
  })
  it('without one, nothing changes', () => {
    expect(suggestTargets({ ...base, restingKcal: undefined }, 2026)).toEqual(suggestTargets(base, 2026))
  })
})
