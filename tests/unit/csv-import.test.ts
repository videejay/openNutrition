import { describe, expect, it } from 'vitest'
import { delimiterOf, key, mapHeader, normalizeCsvRow, splitLine, type CsvDataset } from '@/modules/sources/csv'

const ds: CsvDataset = { id: 'ifct', name: 'Indian Food Composition Tables', license: 'CC-BY-4.0', attribution: 'NIN Hyderabad', per: 'g' }
const rows = (csv: string, d = ds) => {
  const [head, ...rest] = csv.trim().split('\n')
  const sep = delimiterOf(head)
  const map = mapHeader(splitLine(head, sep))
  return rest.map((l) => normalizeCsvRow(splitLine(l, sep), map, d, sep !== ','))
}

describe('CSV food tables (#64)', () => {
  it('reads headers loosely', () => {
    expect(key('Energy (kcal)')).toBe('energy')
    expect(key('Energy (kJ)')).toBe('energy_kj')
    expect(key('Saturated fat [g]')).toBe('saturated_fat')
    expect(key('﻿Food name')).toBe('food_name')
    expect(key('Sodium (mg)')).toBe('sodium')
    expect(key('kcal')).toBe('energy')
    expect([...mapHeader(['Name', 'Calories', 'Carbs (g)', 'Fiber', 'vitamin_c', 'Colour']).values()]).toEqual(['name', 'energy', 'carbohydrate', 'fibre', 'vitamin_c'])
    expect(() => mapHeader(['kcal', 'protein'])).toThrow(/name/)
  })

  it('turns rows into foods with the table on every one', () => {
    const [idli, dosa, empty, unnamed] = rows(`
id,Food name,Brand,Energy (kcal),Protein (g),Carbs,Fat,Salt,Serving (g),Serving name
A1,Idli,,"132",4.5,27,0.4,0.6,40,1 idli
A2,"Masala dosa, plain",Home,,4,30,7,,,
A3,Water,,,,,,,,
,,,100,1,1,1,,,
`)
    expect(idli).toMatchObject({ source: 'csv', sourceId: 'ifct:A1', name: 'Idli', brand: null, basisUnit: 'g', license: 'CC-BY-4.0', attribution: 'Indian Food Composition Tables: NIN Hyderabad' })
    expect(idli!.nutrients).toMatchObject({ energy: 132, protein: 4.5, carbohydrate: 27, fat: 0.4, sodium: 240 })
    expect(idli!.nutrientFlags.sodium).toBe('derived')
    expect(idli!.servings).toEqual([{ id: 'csv', label: '1 idli', quantity: 40, unit: 'g' }])
    // energy worked out from the macros when the table has none
    expect(dosa!.name).toBe('Masala dosa, plain')
    expect(dosa!.nutrients.energy).toBe(4 * 4 + 30 * 4 + 7 * 9)
    expect(dosa!.nutrientFlags.energy).toBe('calculated')
    expect(empty).toBeNull()
    expect(unnamed).toBeNull()
  })

  it('takes semicolons with decimal commas, kJ, traces and no id', () => {
    const [f] = rows(`
Name;Energy (kJ);Protein;Fat;Sugars
Rösti;600;2,5;tr;<0,5
`)
    expect(f!.sourceId).toBe('ifct:rosti')
    expect(f!.nutrients.energy).toBeCloseTo(143.4, 1)
    expect(f!.nutrients.protein).toBe(2.5)
    expect(f!.nutrients.fat).toBe(0)
    expect(f!.nutrientFlags.fat).toBe('trace')
    expect(f!.nutrients.sugars).toBe(0.5)
  })
})
