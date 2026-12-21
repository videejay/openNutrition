import { describe, expect, it } from 'vitest'
import { labelToNutrients } from '@/modules/ai/label'

const base = { isLabel: true, productName: null, brand: null, per: '100g', energyKcal: 400, fat: 10, carbohydrate: 50, protein: 20 }

describe('reading a nutrition label', () => {
  it('keeps per-100 g values, turns salt into sodium, leaves the unprinted out', () => {
    const r = labelToNutrients({ ...base, salt: 1.25, sugars: null })!
    expect(r.nutrients).toEqual({ energy: 400, fat: 10, carbohydrate: 50, protein: 20, sodium: 500 })
    expect(r).toMatchObject({ basisUnit: 'g', convertedFromServing: false })
  })
  it('converts a per-serving label to per 100 g, kJ when kcal is missing', () => {
    const r = labelToNutrients({ ...base, per: 'serving', servingSize: 40, energyKcal: null, energyKj: 837, fat: 4, carbohydrate: 20, protein: 8 })!
    expect(r.nutrients.energy).toBeCloseTo(500, 0)
    expect(r.nutrients.protein).toBe(20)
    expect(r.convertedFromServing).toBe(true)
  })
  it('keeps a per-serving label without a weight per serving, for the form to ask (Discord, US label)', () => {
    const r = labelToNutrients({ ...base, per: 'serving', servingSize: null, energyKcal: 230 })!
    expect(r).toMatchObject({ perServing: true, servingSize: null, convertedFromServing: false })
    expect(r.nutrients.energy).toBe(230)
  })
  it('reads the ways small models write the basis', () => {
    expect(labelToNutrients({ ...base, per: '100 g' })!.basisUnit).toBe('g')
    expect(labelToNutrients({ ...base, per: 'per 100ml' })!.basisUnit).toBe('ml')
    expect(labelToNutrients({ ...base, per: 'Per Serving', servingSize: 50 })!.convertedFromServing).toBe(true)
  })
  it('says no for a photo without a table, and rejects garbage', () => {
    expect(labelToNutrients({ ...base, isLabel: false })).toBeNull()
    expect(() => labelToNutrients('not json')).toThrow()
    expect(labelToNutrients('```json\n' + JSON.stringify({ ...base, per: '100ml' }) + '\n```')!.basisUnit).toBe('ml')
  })
})
