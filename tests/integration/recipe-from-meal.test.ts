import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { GET as recipes, POST as createRecipe } from '@/app/api/v1/recipes/route'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
let bo: Awaited<ReturnType<typeof signUp>>
let rice: string, dal: string
const food = (sourceId: string, name: string, energy: number): NormalizedFood => ({
  source: 'usda', sourceId, name, brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: { energy, protein: 5 }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null,
})
const D = '2026-12-07'
const meal = async (cookie: string, id = 'dinner') => (await call(day, 'GET', '/x', { cookie, params: { date: D } })).json.meals.find((m: { id: string }) => m.id === id)

beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
  bo = await signUp('bo')
  ;[rice, dal] = (await upsertFoods(h.db, [food('r', 'Rice', 130), food('d', 'Dal', 110)])).map((i) => i.id)
  await call(add, 'POST', '/x', { cookie: ola.cookie, body: { date: D, mealSlot: 'dinner', custom: { name: 'Pickle', nutrients: { energy: 20 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
  await call(add, 'POST', '/x', { cookie: ola.cookie, body: { date: D, mealSlot: 'dinner', foodId: rice, amount: 200, unit: 'g' } })
  await call(add, 'POST', '/x', { cookie: ola.cookie, body: { date: D, mealSlot: 'dinner', foodId: dal, amount: 150, unit: 'g' } })
})
afterAll(() => h.close())

describe('a recipe from a meal (#53)', () => {
  it('takes the place of the foods it was made of, with the same numbers', async () => {
    const before = await meal(ola.cookie)
    const foods = before.entries.filter((e: { foodId: string | null }) => e.foodId)
    const r = await call(createRecipe, 'POST', '/x', {
      cookie: ola.cookie,
      body: { name: 'Dal rice', servings: 1, ingredients: foods.map((e: { foodId: string; amount: number; unit: string }) => ({ foodId: e.foodId, amount: e.amount, unit: e.unit })), replace: { date: D, mealSlot: 'dinner', entryIds: foods.map((e: { id: string }) => e.id) } },
    })
    expect(r.status).toBe(201)
    const after = await meal(ola.cookie)
    expect(after.entries.map((e: { name: string }) => e.name)).toEqual(['Pickle', 'Dal rice'])
    expect(after.entries[1]).toMatchObject({ sourceKind: 'recipe', amount: 1, unit: 'serving' })
    expect(after.subtotal.totals.energy).toBeCloseTo(before.subtotal.totals.energy)
  })

  it('saves nothing when the meal changed or is not yours', async () => {
    const pickle = (await meal(ola.cookie)).entries[0].id
    const n = (await call(recipes, 'GET', '/x', { cookie: ola.cookie })).json.items.length
    const body = (entryIds: string[]) => ({ name: 'X', servings: 1, ingredients: [{ foodId: rice, amount: 100, unit: 'g' }], replace: { date: D, mealSlot: 'dinner', entryIds } })
    expect((await call(createRecipe, 'POST', '/x', { cookie: ola.cookie, body: body([pickle, '00000000-0000-4000-8000-000000000000']) })).status).toBe(409)
    expect((await call(createRecipe, 'POST', '/x', { cookie: bo.cookie, body: body([pickle]) })).status).toBe(409)
    expect((await call(recipes, 'GET', '/x', { cookie: ola.cookie })).json.items.length).toBe(n)
    expect((await meal(ola.cookie)).entries).toHaveLength(2)
  })
})
