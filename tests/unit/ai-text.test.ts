import { describe, expect, it } from 'vitest'
import { aiPrompt, dayText, parsePasted } from '@/lib/aiText'

describe('pasting an AI answer', () => {
  it('reads our own line format', () => {
    expect(parsePasted('- Oats (60 g): 228 kcal, 10 g protein, 40 g carbs, 4 g fat, 6 g fibre')).toEqual([
      { name: 'Oats', grams: 60, nutrients: { energy: 228, protein: 10, carbohydrate: 40, fat: 4, fibre: 6 } },
    ])
  })
  it('reads the loose Discord example', () => {
    const [i] = parsePasted('Costco samples: (136 calories, 6.5protein, 5.8g carbs, 14.5g fat)')!
    expect(i.name).toBe('Costco samples')
    expect(i.nutrients).toEqual({ energy: 136, protein: 6.5, carbohydrate: 5.8, fat: 14.5 })
  })
  it('keeps saturated fat apart from fat, and reads kJ and decimal commas', () => {
    const [i] = parsePasted('Cheese - 1650 kJ, 25,5 g fat, 16 g saturated fat, 24 g protein')!
    expect(i.nutrients).toEqual({ energy: 394, fat: 25.5, saturated_fat: 16, protein: 24 })
  })
  it('skips headings and summary lines, also those of a copied day', () => {
    const text = '# openNutrition, Monday\n# Eaten: 1800 kcal, 100 g protein\n\nBreakfast\n- Egg (50 g): 72 kcal, 6.3 g protein, 0.4 g carbs, 4.8 g fat\nTotal: 72 kcal'
    expect(parsePasted(text)!.map((i) => i.name)).toEqual(['Egg'])
  })
  it('works out energy from the macros when only those are given', () => {
    expect(parsePasted('Chicken: 30 g protein, 0 g carbs, 3 g fat')![0].nutrients.energy).toBe(147)
  })
  it('reads JSON: fenced, wrapped in an object, with other key names', () => {
    const fenced = 'Here you go:\n```json\n[{"food":"Rice","grams":150,"calories":195,"protein_g":4,"carbs_g":42,"fat_g":0.4}]\n```'
    expect(parsePasted(fenced)).toEqual([{ name: 'Rice', grams: 150, nutrients: { energy: 195, protein: 4, carbohydrate: 42, fat: 0.4 } }])
    const wrapped = '{"items":[{"name":"Apple","nutrients":{"kcal":95,"fiber":"4.4 g"}}]}'
    expect(parsePasted(wrapped)).toEqual([{ name: 'Apple', grams: null, nutrients: { energy: 95, fibre: 4.4 } }])
  })
  it('reads a CSV with a header row', () => {
    const csv = 'name;kcal;protein;carbs;fat\nToast;80;3;15;1\nButter;72;0;0;8'
    expect(parsePasted(csv)!.map((i) => [i.name, i.nutrients.energy])).toEqual([['Toast', 80], ['Butter', 72]])
  })
  it('leaves ordinary descriptions alone', () => {
    for (const t of ['2 eggs, a banana and 200 g skyr', 'pizza', '', '200 g chicken']) expect(parsePasted(t)).toBeNull()
  })
})

describe('copying a day', () => {
  const text = dayText({
    title: 'Monday 7 December 2026',
    meals: [
      { name: 'Breakfast', entries: [{ name: 'Oats', amount: '60 g', nutrients: { energy: 228.4, protein: 10.04, carbohydrate: 40, fat: 4 } }] },
      { name: 'Lunch', entries: [] },
    ],
    totals: { energy: 228.4, protein: 10.04 },
    targets: { energy: 2200, protein: 150, water: 2500 },
    waterMl: 1200,
    note: 'Slept badly',
  })
  it('says what was eaten, per meal, with targets and totals', () => {
    expect(text).toBe(
      [
        '# openNutrition, Monday 7 December 2026',
        '# Targets: 2200 kcal, 150 g protein, 2.5 l water',
        '# Eaten: 228 kcal, 10 g protein, 1.2 l water',
        '',
        'Breakfast',
        '- Oats (60 g): 228 kcal, 10 g protein, 40 g carbs, 4 g fat',
        '',
        '# Note: Slept badly',
      ].join('\n'),
    )
  })
  it('pastes back in as the same foods', () => {
    expect(parsePasted(text)).toEqual([{ name: 'Oats', grams: 60, nutrients: { energy: 228, protein: 10, carbohydrate: 40, fat: 4 } }])
  })
  it('the prompt asks for exactly that line format', () => {
    const p = aiPrompt('German')
    expect(p).toContain('- Name (amount in g): 000 kcal, 00 g protein, 00 g carbs, 00 g fat, 0 g fibre')
    expect(p).toContain('Write the names in German.')
  })
})
