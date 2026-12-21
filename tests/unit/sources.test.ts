import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { normalizeOffProduct } from '@/modules/sources/off'
import { normalizeFdcFood } from '@/modules/sources/usda'
import { mapSwissHeader, normalizeSwissRow } from '@/modules/sources/swiss'
import { normalizeDsldLabel } from '@/modules/sources/dsld'

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'))

describe('Open Food Facts normalisation', () => {
  it('keeps Nutri-Score and NOVA when Open Food Facts has them, and only valid ones', () => {
    const p = fixture('off-3017620422003.json').product
    expect(normalizeOffProduct({ ...p, nutriscore_grade: 'E', nova_group: 4 })!.scores).toEqual({ nutriscore: 'e', nova: 4 })
    expect(normalizeOffProduct({ ...p, nutriscore_grade: 'unknown', nova_group: '7' })!.scores).toEqual({})
  })
  it('maps a solid product per 100 g with provenance and licence', () => {
    const f = normalizeOffProduct(fixture('off-3017620422003.json').product)!
    expect(f.source).toBe('off')
    expect(f.barcode).toBe('3017620422003')
    expect(f.basisUnit).toBe('g')
    expect(f.nutrients.energy).toBe(539)
    expect(f.nutrients.protein).toBe(6.3)
    expect(f.nutrients.fibre).toBe(0) // declared zero stays zero
    expect(f.nutrients.sodium).toBeCloseTo(42.8) // g -> mg
    expect(f.nutrients.vitamin_c).toBeUndefined() // not declared: unknown, not zero
    expect(f.packageQuantity).toBe(400)
    expect(f.license).toBe('ODbL-1.0')
    expect(f.attribution).toMatch(/Open Food Facts/)
    expect(f.imageLicense).toBe('CC-BY-SA-3.0')
  })
  it('detects liquids and keeps the serving', () => {
    const f = normalizeOffProduct(fixture('off-5449000000996.json').product)!
    expect(f.basisUnit).toBe('ml')
    expect(f.packageUnit).toBe('ml')
    expect(f.servings[0]).toMatchObject({ quantity: 330, unit: 'ml' })
    expect(f.barcodeAliases).toContain('5449000000996')
  })
  it('derives kcal from kJ and sodium from salt, and flags them', () => {
    const f = normalizeOffProduct({ code: '4006381333931', product_name: 'Test', nutriments: { 'energy-kj_100g': 418.4, salt_100g: 1 } })!
    expect(f.nutrients.energy).toBeCloseTo(100)
    expect(f.nutrientFlags.energy).toBe('derived')
    expect(f.nutrients.sodium).toBeCloseTo(400)
    expect(f.nutrientFlags.sodium).toBe('derived')
  })
  it('flags products with no nutrition data and refuses nameless ones', () => {
    expect(normalizeOffProduct({ code: '4006381333931', product_name: 'Bare', nutriments: {} })!.qualityFlags).toContain('no_nutrition_data')
    expect(normalizeOffProduct({ code: '4006381333931', nutriments: {} })).toBeNull()
  })
  it('falls back to per-serving data', () => {
    const f = normalizeOffProduct({ code: '4006381333931', product_name: 'Bar', serving_quantity: 50, serving_size: '1 bar (50 g)', nutriments: { 'energy-kcal_serving': 200, proteins_serving: 20 } })!
    expect(f.basisUnit).toBe('g')
    expect(f.nutrients.energy).toBeCloseTo(400)
    expect(f.qualityFlags).toContain('per_serving_only')
  })
  it('keeps the Chinese label name for the Simplified interface', () => {
    const f = normalizeOffProduct({ code: '4006381333931', product_name: 'Oat flakes', product_name_zh: '燕麦片', nutriments: { 'energy-kcal_100g': 380 } })!
    expect(f.names?.['zh-Hans']).toBe('燕麦片')
    // one Chinese label name, in whichever script it is printed: both Chinese languages show it
    expect(f.names?.['zh-Hant']).toBe('燕麦片')
  })
})

describe('USDA FoodData Central normalisation', () => {
  const foods = JSON.parse(gunzipSync(readFileSync(new URL('../../seed/usda-foundation-2026-04-30.json.gz', import.meta.url))).toString()).FoundationFoods.filter(Boolean)
  it('maps nutrients with unit conversion and portions', () => {
    const hummus = normalizeFdcFood(foods.find((f: { fdcId: number }) => f.fdcId === 321358))!
    expect(hummus.name).toBe('Hummus, commercial')
    expect(hummus.license).toBe('CC0-1.0')
    expect(hummus.nutrients.protein).toBeGreaterThan(5)
    expect(hummus.nutrients.energy).toBeGreaterThan(100)
    expect(hummus.servings.some((s) => s.unit === 'g' && s.quantity === 33.9)).toBe(true)
  })
  it('normalises every record in the seed without throwing', () => {
    const out = foods.map(normalizeFdcFood)
    expect(out.filter(Boolean).length).toBe(foods.length)
    const withEnergy = out.filter((f: { nutrients: { energy?: number } } | null) => f?.nutrients.energy !== undefined).length
    expect(withEnergy / out.length).toBeGreaterThan(0.8)
  })
  it('derives density only from measured volume portions', () => {
    const milk = normalizeFdcFood({ fdcId: 2, description: 'Milk', foodNutrients: [], foodPortions: [{ id: 1, amount: 1, measureUnit: { name: 'cup' }, gramWeight: 244 }] })!
    expect(milk.density).toBeCloseTo(1.031, 2)
    const bread = normalizeFdcFood({ fdcId: 3, description: 'Bread', foodNutrients: [], foodPortions: [{ id: 1, amount: 1, measureUnit: { name: 'slice' }, gramWeight: 30 }] })!
    expect(bread.density).toBeNull()
  })
  it('survey portions read their words, not the code in modifier (Egg, whole, raw showed "60710")', () => {
    const egg = normalizeFdcFood({ fdcId: 4, description: 'Egg, whole, raw', foodNutrients: [], foodPortions: [
      { id: 297263, modifier: '60710', portionDescription: '1 large', gramWeight: 50, measureUnit: { name: 'undetermined' } },
      { id: 297265, modifier: '90000', portionDescription: 'Quantity not specified', gramWeight: 50, measureUnit: { name: 'undetermined' } },
      { id: 297264, modifier: '10205', portionDescription: '1 cup', gramWeight: 245, measureUnit: { name: 'undetermined' } },
      { id: 9, amount: 1, modifier: 'egg whole without shell', gramWeight: 50.3, measureUnit: { name: 'undetermined' } },
    ] })!
    expect(egg.servings.map((s) => s.label)).toEqual(['1 large', '1 cup', '1 egg whole without shell'])
  })
  it('reads the flattened API search shape', () => {
    const f = normalizeFdcFood({ fdcId: 1, description: 'X', foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 50 }, { nutrientId: 1087, unitName: 'MG', value: 12 }, { nutrientId: 1114, unitName: 'UG', value: 2 }] })!
    expect(f.nutrients).toEqual({ energy: 50, calcium: 12, vitamin_d: 2 })
  })
})

describe('Swiss Food Composition Database normalisation', () => {
  const header = [
    'ID', 'ID V 4.0', 'ID SwissFIR', 'Name', 'Synonyme', 'Kategorie', 'Dichte', 'Bezugseinheit',
    'Energie, Kilojoule (kJ)', 'Herleitung des Wertes', 'Quelle',
    'Energie, Kilokalorien (kcal)', 'Herleitung des Wertes', 'Quelle',
    'Fett, total (g)', 'Herleitung des Wertes', 'Quelle',
    'Fettsäuren, gesättigt (g)', 'Herleitung des Wertes', 'Quelle',
    'Kohlenhydrate, verfügbar (g)', 'Herleitung des Wertes', 'Quelle',
    'Zucker (g)', 'Herleitung des Wertes', 'Quelle',
    'Protein (g)', 'Herleitung des Wertes', 'Quelle',
    'Vitamin C (Ascorbinsäure) (mg)', 'Herleitung des Wertes', 'Quelle',
    'Eicosapentaensäure (EPA) (g)', 'Herleitung des Wertes', 'Quelle',
  ]
  const map = mapSwissHeader(header)
  it('maps values, unknowns, traces and estimates', () => {
    const row = ['10536', null, null, 'Agavensirup', 'Agavendicksaft', 'Süssigkeiten', '1.38', 'pro 100g essbarer Anteil', '1310', 'Automatisierte Berechnung', null, '310', 'Automatisierte Berechnung', null, '0.5', 'Schätzung', '1699', 'k.A.', null, null, '76.2', '-', '1', '68', '-', '1', '0.1', '-', '1', 'Sp.', '-', '1', '0.02', '-', '1']
    const f = normalizeSwissRow(row, map, 'generic', 'V 7.1')!
    expect(f.sourceId).toBe('g10536')
    expect(f.nutrients.energy).toBe(310)
    expect(f.nutrients.fat).toBe(0.5)
    expect(f.nutrientFlags.fat).toBe('estimated')
    expect(f.nutrients.saturated_fat).toBeUndefined() // k.A. = unknown
    expect(f.nutrients.vitamin_c).toBe(0)
    expect(f.nutrientFlags.vitamin_c).toBe('trace')
    expect(f.nutrients.omega3_epa).toBeCloseTo(20) // g -> mg
    expect(f.density).toBe(1.38)
    expect(f.synonyms).toEqual(['Agavendicksaft'])
    expect(f.attribution).toMatch(/FSVO.*V 7.1/)
  })
  it('rejects a workbook it does not recognise', () => {
    expect(() => mapSwissHeader(['foo', 'bar'])).toThrow(/not look like/)
  })
})

describe('NIH DSLD normalisation', () => {
  it('stores label minerals as declared elemental amounts', () => {
    const s = normalizeDsldLabel(fixture('dsld-204235.json'))!
    expect(s.name).toBe('Magnesium Citrate')
    expect(s.category).toBe('mineral')
    expect(s.servingQuantity).toBe(2)
    expect(s.servingUnit).toBe('tablet')
    const mg = s.ingredients.find((i) => i.name === 'Magnesium')!
    expect(mg.amountBasis).toBe('nutrient')
    expect(mg.form).toBe('Magnesium Citrate')
    expect(mg.elementalAmount).toBe(400)
    expect(mg.elementalSource).toBe('declared')
    expect(s.barcode).toBe('0743715007291')
  })
  it('maps protein powder macros and skips form-dependent IU values', () => {
    const s = normalizeDsldLabel(fixture('dsld-21441.json'))!
    expect(s.category).toBe('protein')
    expect(s.servingWeightG).toBe(24)
    const by = (n: string) => s.ingredients.find((i) => i.name === n)!
    expect(by('Protein').elementalAmount).toBe(18)
    expect(by('Calories').nutrientCode).toBe('energy')
    expect(by('Calories').elementalAmount).toBe(90)
    expect(by('Vitamin A').elementalAmount).toBeNull() // IU for vitamin A depends on the form
    expect(by('Lactoperoxidase').amountBasis).toBe('ingredient')
  })
  it('keeps non-nutrient ingredients without a nutrient contribution', () => {
    const s = normalizeDsldLabel(fixture('dsld-43261.json'))!
    expect(s.category).toBe('creatine')
    const c = s.ingredients[0]
    expect(c.amountBasis).toBe('ingredient')
    expect(c.amount).toBe(1.5)
    expect(c.elementalAmount).toBeNull()
  })
})

describe('Open Food Facts bulk export with nutrition.input_sets (#34)', () => {
  const base = { code: '5391500000000', product_name: 'Soup', nutriments: {}, quantity: '400 g' }
  it('reads the label set, per 100 g, with mg and µg turned into grams', () => {
    const f = normalizeOffProduct({
      ...base,
      nutrition: {
        input_sets: [
          { source: 'estimate', preparation: 'as_sold', per: '100g', nutrients: { 'energy-kcal': { value: 999, unit: 'kcal' } } },
          { source: 'packaging', preparation: 'as_sold', per: '100g', nutrients: { 'energy-kcal': { value: 16, unit: 'kcal' }, proteins: { value: 1.0, unit: 'g' }, sodium: { value: 720, unit: 'mg' } } },
        ],
        aggregated_set: { per: '100g', nutrients: { fiber: { value: 0.44, unit: 'g', source: 'estimate', modifier: '~' } } },
      },
    })!
    expect(f.nutrients.energy).toBe(16)
    expect(f.nutrients.protein).toBe(1)
    expect(Math.round(f.nutrients.sodium!)).toBe(720)
    expect(f.nutrients.fibre).toBeUndefined()
    expect(f.qualityFlags).not.toContain('no_nutrition_data')
  })
  it('without a label set it still says there is no nutrition data', () => {
    const f = normalizeOffProduct({ ...base, nutrition: { input_sets: [{ source: 'estimate', per: '100g', nutrients: { 'energy-kcal': { value: 50, unit: 'kcal' } } }] } })!
    expect(f.qualityFlags).toContain('no_nutrition_data')
  })
  it('fills what the 100 g column lacks from the serving column (#89)', () => {
    const f = normalizeOffProduct({
      ...base,
      serving_quantity: 200,
      serving_size: '200 ml',
      nutrition: {
        input_sets: [
          { source: 'packaging', preparation: 'as_sold', per: '100g', nutrients: { calcium: { value: 120, unit: 'mg' } } },
          { source: 'packaging', preparation: 'as_sold', per: 'serving', nutrients: { 'energy-kcal': { value: 92, unit: 'kcal' }, proteins: { value: 6.2, unit: 'g' }, calcium: { value: 999, unit: 'mg' } } },
        ],
      },
    })!
    expect(f.nutrients.energy).toBeCloseTo(46)
    expect(f.nutrients.protein).toBeCloseTo(3.1)
    expect(Math.round(f.nutrients.calcium!)).toBe(120) // the 100 g value wins where both have one
    expect(f.qualityFlags).toContain('filled_from_serving')
    expect(f.basisUnit).toBe('g')
  })
  it('the legacy nutriments shape fills the same gaps', () => {
    const f = normalizeOffProduct({ ...base, serving_quantity: 50, nutriments: { calcium_100g: 0.1, 'energy-kcal_serving': 100, fat_serving: 5 } })!
    expect(f.nutrients.energy).toBe(200)
    expect(f.nutrients.fat).toBe(10)
  })
  it('without a serving size a sparse 100 g column stays as it is', () => {
    const f = normalizeOffProduct({ ...base, nutriments: { calcium_100g: 0.1, 'energy-kcal_serving': 100 } })!
    expect(f.nutrients.energy).toBeUndefined()
    expect(f.qualityFlags).not.toContain('filled_from_serving')
  })
  it('flags impossible values per 100 g', () => {
    const f = normalizeOffProduct({ ...base, nutriments: { 'energy-kcal_100g': 1650, proteins_100g: 12 } })!
    expect(f.qualityFlags).toContain('implausible')
  })
})
