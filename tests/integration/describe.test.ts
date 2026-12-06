import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as describeMeal } from '@/app/api/v1/foods/describe/route'
import { splitMeal } from '@/modules/foods/match'
import { resetConfig } from '@/server/config'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

const base = (o: Partial<NormalizedFood>): NormalizedFood => ({
  source: 'usda', sourceId: '1', name: 'X', brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: {}, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null, ...o,
})

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  await upsertFoods(h.db, [
    base({ sourceId: 'e', name: 'Egg, whole, raw', nutrients: { energy: 143 }, servings: [{ id: 'p1', label: '1 large', quantity: 50, unit: 'g' }] }),
    base({ sourceId: 'b', name: 'Bananas, ripe and slightly ripe, raw', nutrients: { energy: 89 }, servings: [{ id: 'p2', label: '1 medium', quantity: 118, unit: 'g' }] }),
    base({ sourceId: 's', name: 'Yogurt, Greek, plain, nonfat', nutrients: { energy: 59 } }),
    base({ sourceId: 'r1', name: 'Rice, white, long-grain, raw', nutrients: { energy: 365 } }),
    base({ sourceId: 'r2', name: 'Rice, white, long-grain, cooked', nutrients: { energy: 130 } }),
  ])
})
afterAll(() => h.close())

describe('describe your meal', () => {
  it('splits a sentence into foods, in English and German', () => {
    expect(splitMeal('2 eggs, a banana and 200 g greek yogurt')).toEqual(['2 eggs', 'a banana', '200 g greek yogurt'])
    expect(splitMeal('zwei Eier mit Toast\n1,5 dl Milch')).toEqual(['zwei Eier', 'Toast', '1,5 dl Milch'])
    expect(splitMeal('2 œufs et une banane')).toEqual(['2 œufs', 'une banane'])
    expect(splitMeal('200 g de arroz con pollo y una manzana')).toEqual(['200 g de arroz', 'pollo', 'una manzana'])
    expect(splitMeal('2 quả trứng và 1 quả chuối')).toEqual(['2 quả trứng', '1 quả chuối'])
    // "com" splits Portuguese ("with") but is unaccented "cơm" (rice) in Vietnamese
    expect(splitMeal('frango com arroz', 'pt')).toEqual(['frango', 'arroz'])
    expect(splitMeal('thit kho com trung', 'vi')).toEqual(['thit kho com trung'])
    expect(splitMeal('cơm tấm với trứng', 'vi')).toEqual(['cơm tấm', 'trứng'])
  })
  it('matches each part to a food with an amount it understands', async () => {
    const r = await call(describeMeal, 'POST', '/x', { cookie: alice.cookie, body: { text: '2 eggs, a banana and 200 g greek yogurt and a moon rock' } })
    expect(r.status).toBe(200)
    const [eggs, banana, yogurt, rock] = r.json.items
    expect(eggs).toMatchObject({ food: { name: 'Egg, whole, raw' }, amount: 2, unit: 'serving:p1' })
    expect(banana).toMatchObject({ food: { name: 'Bananas, ripe and slightly ripe, raw' }, amount: 1, unit: 'serving:p2' })
    expect(yogurt).toMatchObject({ food: { name: 'Yogurt, Greek, plain, nonfat' }, amount: 200, unit: 'g' })
    expect(rock.food).toBeNull()
  })
  it('with the AI: the model names foods and amounts, the catalogue gives the nutrients, and what it lacks keeps the model\'s estimate', async () => {
    const before = process.env.AI_PROVIDER
    process.env.AI_PROVIDER = 'mock'
    resetConfig()
    try {
      await upsertFoods(h.db, [base({ sourceId: 'o', name: 'Oats, rolled, dry', nutrients: { energy: 379 } })])
      const r = await call(describeMeal, 'POST', '/x', { cookie: alice.cookie, body: { text: 'a bowl of porridge and one of those pink smoothie bowls', ai: true } })
      expect(r.status).toBe(200)
      expect(r.json.ai).toBe(true)
      const [oats, bowl] = r.json.items
      expect(oats).toMatchObject({ line: 'Oats', food: { name: 'Oats, rolled, dry' }, amount: 60, unit: 'g', estimate: { nutrients: { energy: 228 } } })
      expect(bowl).toMatchObject({ line: 'Smoothie bowl', food: null, estimate: { name: 'Smoothie bowl', grams: 350, nutrients: { energy: 310, protein: 6, carbohydrate: 58, fat: 5 } } })
    } finally {
      if (before === undefined) delete process.env.AI_PROVIDER
      else process.env.AI_PROVIDER = before
      resetConfig()
    }
  })
  it('asked for the AI where none is set up: the plain search answers and says so', async () => {
    const before = process.env.AI_PROVIDER
    process.env.AI_PROVIDER = 'none'
    resetConfig()
    try {
      const r = await call(describeMeal, 'POST', '/x', { cookie: alice.cookie, body: { text: '2 eggs', ai: true } })
      expect(r.json).toMatchObject({ ai: false, aiError: 'ai_disabled' })
      expect(r.json.items[0]).toMatchObject({ food: { name: 'Egg, whole, raw' }, amount: 2, estimate: null })
    } finally {
      if (before === undefined) delete process.env.AI_PROVIDER
      else process.env.AI_PROVIDER = before
      resetConfig()
    }
  })
  it('a described plate means cooked rice, unless it says raw', async () => {
    const r = await call(describeMeal, 'POST', '/x', { cookie: alice.cookie, body: { text: '150 g rice, 80 g raw rice' } })
    expect(r.json.items[0].food.name).toBe('Rice, white, long-grain, cooked')
    expect(r.json.items[1].food.name).toBe('Rice, white, long-grain, raw')
  })
})
