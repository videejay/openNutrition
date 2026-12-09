import { describe, expect, it } from 'vitest'
import { deriveFoods, quantityOf } from '@/lib/import/derive-foods'
import type { FoodRow } from '@/lib/import/parse'

const row = (name: string, amount: string | null, energy: number, extra: Record<string, number> = {}, date = '2026-11-01'): FoodRow => ({ date, meal: 'Lunch', name, amount, nutrients: { energy, ...extra } })

describe('quantityOf', () => {
  it('reads a weight or a volume at the end of the amount', () => {
    expect(quantityOf('200 g')).toEqual({ qty: 200, unit: 'g' })
    expect(quantityOf('80.00 g')).toEqual({ qty: 80, unit: 'g' })
    expect(quantityOf('1 misurino (30 g)')).toEqual({ qty: 30, unit: 'g' })
    expect(quantityOf('4 x 1 biscotto, 34 g')).toEqual({ qty: 34, unit: 'g' })
    expect(quantityOf('2500 ml')).toEqual({ qty: 2500, unit: 'ml' })
    expect(quantityOf('1,5 kg')).toEqual({ qty: 1500, unit: 'g' })
    expect(quantityOf('3 oz')).toEqual({ qty: 85.05, unit: 'g' })
    expect(quantityOf('33 cl')).toEqual({ qty: 330, unit: 'ml' })
  })
  it('gives nothing when the amount is not a weight, or does not say what the weight is for', () => {
    for (const a of [null, '', '1 slice', '3 eggs', '12 arrosticini', '1 serving', '2 x 100 g', '2 × 100 g', '3 * 50 g', '0 g', '99999 g']) expect(quantityOf(a)).toBeNull()
  })
  it('does not guess between a decimal and a thousands separator', () => {
    expect(quantityOf('0,005 kg')).toEqual({ qty: 5, unit: 'g' })
    expect(quantityOf('0.250 kg')).toEqual({ qty: 250, unit: 'g' })
    expect(quantityOf('1,5 kg')).toEqual({ qty: 1500, unit: 'g' })
    expect(quantityOf('1,200 g')).toBeNull()
    expect(quantityOf('1.200 g')).toBeNull()
  })
})

describe('deriveFoods', () => {
  const bread = (date: string, g: number) => row('Pane Bianco', `${g} g`, g * 2.66, { protein: g * 0.076, carbohydrate: g * 0.5 }, date)

  it('makes one food per name, per 100 g, from every row that states a weight', () => {
    const rows = [bread('2026-11-01', 80), bread('2026-11-02', 50), bread('2026-11-03', 80), row('Egg', '1 medium', 70)]
    const { foods, foodOf, qtyOf } = deriveFoods(rows, 'fatsecret')
    expect(foods).toHaveLength(1)
    expect(foods[0]).toMatchObject({ name: 'Pane Bianco', basisUnit: 'g', portion: 80, rows: 3 })
    expect(foods[0].nutrients.energy).toBeCloseTo(266, 0)
    expect(foods[0].nutrients.protein).toBeCloseTo(7.6, 1)
    expect(foodOf).toEqual([0, 0, 0, null])
    expect(qtyOf).toEqual([80, 50, 80, null])
  })

  it('treats the same name in different case and accents as one food', () => {
    const { foods } = deriveFoods([row('Caffè Latte', '200 ml', 90), row('caffe latte', '200 ml', 92)], 'fatsecret')
    expect(foods).toHaveLength(1)
    expect(foods[0].basisUnit).toBe('ml')
  })

  it('leaves out a name whose rows disagree or are not credible', () => {
    const beer = [row('Beer', '500 ml', 22), row('Beer', '500 ml', 250)]
    expect(deriveFoods(beer, 'fatsecret').foods).toHaveLength(0)
    expect(deriveFoods([row('Typo', '1 g', 900)], 'fatsecret').foods).toHaveLength(0)
  })

  it('does not make foods of rows that are not foods (a whole meal in one line)', () => {
    const rows = [row('MyFitnessPal: Lunch', '300 g', 600), row('MyFitnessPal', '300 g', 600)]
    expect(deriveFoods(rows, 'myfitnesspal').foods).toHaveLength(0)
  })

  it('leaves a nutrient out when no row states it', () => {
    const { foods } = deriveFoods([row('Rice', '100 g', 130, { carbohydrate: 28 })], 'fatsecret')
    expect(foods[0].nutrients).toEqual({ energy: 130, carbohydrate: 28 })
  })
})
