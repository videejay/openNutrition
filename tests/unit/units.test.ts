import { describe, expect, it } from 'vitest'
import { defaultAmount, isPiece, portionFor } from '@/components/units'
import type { NutritionBasis } from '@/lib/nutrients/calc'

const b = (o: Partial<NutritionBasis>): NutritionBasis => ({ basisUnit: 'g', nutrients: {}, ...o })

describe('defaultAmount (B7)', () => {
  it('starts at 100 g instead of a catalogue reference serving', () => {
    const wing = b({ servings: [{ id: 'p1', label: '1 reference serving', quantity: 114, unit: 'g' }] })
    expect(defaultAmount(wing, false)).toEqual({ amount: 100, unit: 'g' })
    expect(defaultAmount({ ...wing, defaultServingId: 'p1' }, false)).toEqual({ amount: 100, unit: 'g' })
  })
  it('ignores measured catalogue portions like "1 cup" too', () => {
    const rice = b({ servings: [{ id: 'p8812', label: '1 cup', quantity: 158, unit: 'g' }], defaultServingId: 'p8812' })
    expect(defaultAmount(rice, false)).toEqual({ amount: 100, unit: 'g' })
  })
  it('keeps a product label serving when the source marks it as default', () => {
    const bar = b({ servings: [{ id: 'label', label: '1 bar', quantity: 45, unit: 'g' }], defaultServingId: 'label' })
    expect(defaultAmount(bar, false)).toEqual({ amount: 1, unit: 'serving:label' })
  })
  it('uses ml and imperial where they apply', () => {
    expect(defaultAmount(b({ basisUnit: 'ml' }), false)).toEqual({ amount: 100, unit: 'ml' })
    expect(defaultAmount(b({}), true)).toEqual({ amount: 3.5, unit: 'oz' })
  })
  it('starts at one piece when the catalogue has a countable portion (Discord: eggs)', () => {
    const egg = b({ servings: [{ id: 'p193781', label: '1 egg whole without shell', quantity: 50.3, unit: 'g' }, { id: 'p312625', label: '1 reference serving', quantity: 50, unit: 'g' }], defaultServingId: 'p193781' })
    expect(defaultAmount(egg, false)).toEqual({ amount: 1, unit: 'serving:p193781' })
    const banana = b({ servings: [{ id: 'p267795', label: '1 Banana Peeled', quantity: 115, unit: 'g' }] })
    expect(defaultAmount(banana, true)).toEqual({ amount: 1, unit: 'serving:p267795' })
  })
  it('tells a piece from a measure', () => {
    for (const l of ['1 egg whole without shell', '1 Banana Peeled', '1 slice', '1 medium', '1 large egg']) expect(isPiece(l), l).toBe(true)
    for (const l of ['1 cup', '1 oz', '1 tablespoon', '1 reference serving', '1 cup sifted', '2 slices', '1 fl oz', '1 NLEA serving']) expect(isPiece(l), l).toBe(false)
  })
  it('a per-serving label without weight still starts at one serving', () => {
    const caps = b({ basisUnit: 'serving', servings: [{ id: 's', label: '2 capsules', quantity: 1, unit: 'serving' }] })
    expect(defaultAmount(caps, false)).toEqual({ amount: 1, unit: 'serving:s' })
  })
})

describe('portionFor (multi-add)', () => {
  const oats = b({ servings: [{ id: 'p1', label: '1 cup', quantity: 81, unit: 'g' }] })
  it('uses the last portion when it still fits the food', () => {
    expect(portionFor(oats, { amount: 60, unit: 'g' }, false)).toEqual({ amount: 60, unit: 'g' })
    expect(portionFor(oats, { amount: 2, unit: 'serving:p1' }, false)).toEqual({ amount: 2, unit: 'serving:p1' })
  })
  it('falls back to 100 g when there is none or it no longer fits', () => {
    expect(portionFor(oats, null, false)).toEqual({ amount: 100, unit: 'g' })
    expect(portionFor(oats, { amount: 1, unit: 'serving:gone' }, false)).toEqual({ amount: 100, unit: 'g' })
    expect(portionFor(oats, { amount: 250, unit: 'ml' }, false)).toEqual({ amount: 100, unit: 'g' })
  })
})
