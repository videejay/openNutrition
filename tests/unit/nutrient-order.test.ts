// #13: fibre, sugars and starch sit under carbs, the fats and omega-3s under fat, whatever the registry order.
import { describe, expect, it } from 'vitest'
import { displayOrder } from '@/components/NutrientRows'
import { NUTRIENTS, type NutrientCode } from '@/lib/nutrients/registry'

describe('nutrient display order', () => {
  it('puts each macro\'s parts right below it', () => {
    const all = NUTRIENTS.map((n) => n.code as NutrientCode)
    const o = displayOrder(all)
    const at = (c: NutrientCode) => o.indexOf(c)
    expect(o.slice(at('carbohydrate'), at('carbohydrate') + 4)).toEqual(['carbohydrate', 'fibre', 'sugars', 'starch'])
    expect(o.slice(at('fat'), at('fat') + 8)).toEqual(['fat', 'saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'trans_fat', 'omega3_ala', 'omega3_epa', 'omega3_dha'])
    expect(new Set(o)).toEqual(new Set(all))
    expect(o.length).toBe(all.length)
  })
  it('keeps parts whose macro is missing', () => {
    expect(displayOrder(['energy', 'fibre', 'sodium'])).toEqual(['energy', 'sodium', 'fibre'])
  })
})
