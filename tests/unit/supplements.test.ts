import { describe, expect, it } from 'vitest'
import { repeatIntakePayload } from '@/lib/client/supplements'
import { COMPOUNDS, elementalFraction, elementalFromCompound } from '@/modules/supplements/compounds'
import { normalizeIngredient, supplementContribution, toCanonical } from '@/modules/supplements/normalize'

describe('compound vs elemental amounts', () => {
  it('computes elemental fractions from the formula', () => {
    const f = (id: string) => elementalFraction(COMPOUNDS.find((c) => c.id === id)!)
    expect(f('magnesium_oxide')).toBeCloseTo(0.603, 3)
    expect(f('magnesium_citrate')).toBeCloseTo(0.1616, 3)
    expect(f('magnesium_bisglycinate')).toBeCloseTo(0.141, 3)
    expect(f('zinc_gluconate')).toBeCloseTo(0.1435, 3)
    expect(f('calcium_citrate_tetrahydrate')).toBeCloseTo(0.2108, 3)
    expect(f('creatine_monohydrate')).toBeCloseTo(0.879, 3)
  })
  it('500 mg magnesium citrate is about 81 mg magnesium, not 500', () => {
    expect(elementalFromCompound('magnesium_citrate', 500)).toBeCloseTo(80.8, 0)
    expect(elementalFromCompound('nonsense', 500)).toBeNull()
  })
  it('normalises a compound declaration into a calculated elemental amount', () => {
    const i = normalizeIngredient({ name: 'Magnesium citrate', amount: 1000, unit: 'mg', amountBasis: 'compound', compoundId: 'magnesium_citrate' })
    expect(i.nutrientCode).toBe('magnesium')
    expect(i.elementalAmount).toBeCloseTo(161.6, 0)
    expect(i.elementalSource).toBe('calculated')
  })
  it('prefers a declared elemental amount over calculation', () => {
    const i = normalizeIngredient({ name: 'Magnesium citrate', amount: 1000, unit: 'mg', amountBasis: 'compound', compoundId: 'magnesium_citrate', declaredElemental: { amount: 150, unit: 'mg' } })
    expect(i.elementalAmount).toBe(150)
    expect(i.elementalSource).toBe('declared')
  })
  it('does not invent an elemental amount for an unknown form', () => {
    const i = normalizeIngredient({ name: 'Magnesium (mystery chelate)', amount: 1000, unit: 'mg', amountBasis: 'compound', nutrientCode: 'magnesium' })
    expect(i.elementalAmount).toBeNull()
  })
})

describe('unit conversion for labels', () => {
  it('converts mcg, mg and vitamin D IU only', () => {
    expect(toCanonical('vitamin_d', 1000, 'IU')).toEqual({ value: 25, calculated: true })
    expect(toCanonical('vitamin_a', 1000, 'IU')).toBeNull()
    expect(toCanonical('vitamin_b12', 0.5, 'mg')).toEqual({ value: 500, calculated: false })
    expect(toCanonical('vitamin_b9', 400, 'mcg DFE')).toEqual({ value: 400, calculated: false })
    expect(toCanonical('energy', 120, 'kcal')).toEqual({ value: 120, calculated: false })
    expect(toCanonical('protein', 24, 'Gram(s)')).toEqual({ value: 24, calculated: false })
  })
})

describe('supplement nutrient contribution', () => {
  const ing = (o: Partial<ReturnType<typeof normalizeIngredient>>) => ({
    name: 'x', amount: null, unit: null, form: null, amountBasis: 'nutrient' as const, nutrientCode: null, elementalAmount: null, elementalSource: null, ...o,
  })
  it('scales by servings and counts only known amounts', () => {
    const r = supplementContribution({ ingredients: [ing({ nutrientCode: 'zinc', elementalAmount: 15, elementalSource: 'declared' }), ing({ name: 'Ashwagandha', amountBasis: 'ingredient' })] }, 2)
    expect(r.nutrients).toEqual({ zinc: 30 })
  })
  it('never double-counts a nutrient declared both ways on one label', () => {
    const r = supplementContribution(
      {
        ingredients: [
          ing({ name: 'Magnesium citrate', amountBasis: 'compound', nutrientCode: 'magnesium', elementalAmount: 161, elementalSource: 'calculated' }),
          ing({ name: 'Magnesium', nutrientCode: 'magnesium', elementalAmount: 150, elementalSource: 'declared' }),
        ],
      },
      1,
    )
    expect(r.nutrients.magnesium).toBe(150)
    expect(r.flags.magnesium).toBeUndefined()
  })
  it('marks calculated contributions', () => {
    const r = supplementContribution({ ingredients: [ing({ amountBasis: 'compound', nutrientCode: 'magnesium', elementalAmount: 80, elementalSource: 'calculated' })] }, 1)
    expect(r.flags.magnesium).toBe('calculated')
  })
})

describe('repeatIntakePayload', () => {
  const now = '2026-12-09T23:00:00.000Z'
  it('reuses supplement, servings and countsTowardTotals on the target date with takenAt', () => {
    expect(repeatIntakePayload({ supplementId: 'supp-1', servings: 1.5, countsTowardTotals: true }, '2026-12-09', [], now)).toEqual({
      supplementId: 'supp-1',
      servings: 1.5,
      date: '2026-12-09',
      takenAt: now,
      scheduledTime: null,
      countsTowardTotals: true,
    })
    expect(repeatIntakePayload({ supplementId: 'supp-1', servings: 2, countsTowardTotals: false }, '2026-12-09', [], now)).toEqual({
      supplementId: 'supp-1',
      servings: 2,
      date: '2026-12-09',
      takenAt: now,
      scheduledTime: null,
      countsTowardTotals: false,
    })
  })

  it('fulfils the next untaken scheduled dose when the supplement is in the stack', () => {
    const stack = [
      {
        supplementId: 'supp-1',
        today: {
          intakeCount: 1,
          doses: [
            { time: '08:00', servings: 1, taken: true },
            { time: '20:00', servings: 1, taken: false },
          ],
        },
      },
    ]
    expect(repeatIntakePayload({ supplementId: 'supp-1', servings: 1, countsTowardTotals: true }, '2026-12-09', stack)).toMatchObject({
      scheduledTime: '20:00',
    })
  })

  it('logs an unscheduled intake when all scheduled doses are already taken', () => {
    const stack = [
      {
        supplementId: 'supp-1',
        today: {
          intakeCount: 1,
          doses: [{ time: '08:00', servings: 1, taken: true }],
        },
      },
    ]
    expect(repeatIntakePayload({ supplementId: 'supp-1', servings: 1, countsTowardTotals: true }, '2026-12-09', stack)).toMatchObject({
      scheduledTime: null,
    })
  })

  it('returns null when the original supplement has been deleted', () => {
    expect(repeatIntakePayload({ supplementId: null, servings: 1, countsTowardTotals: true }, '2026-12-09')).toBeNull()
  })
})
