import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// the page fetch is replaced here; the fetcher's own address checks have unit tests (recipe-import.test.ts)
vi.mock('@/server/publicFetch', async (orig) => {
  const real = await orig<typeof import('@/server/publicFetch')>()
  return {
    ...real,
    fetchPublicText: async (url: string) => {
      if (/127\.0\.0\.1|192\.168|evil\.example|^file:/.test(url)) {
        const { HttpError } = await import('@/server/http')
        throw new HttpError(400, 'bad_url', 'Links into private networks are not fetched')
      }
      return { url, text: PAGE }
    },
  }
})

import { call, freshDb, signUp } from '../helpers'
import { PATCH as updateMe } from '@/app/api/v1/me/route'
import { POST as importRecipe } from '@/app/api/v1/recipes/import/route'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

const PAGE = `<script type="application/ld+json">{"@type":"Recipe","name":"Protein oats","recipeYield":"2","recipeIngredient":["160 g rolled oats","2 eggs","300 ml milk","1 pinch of unicorn dust"]}</script>`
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
    base({ sourceId: 'o', name: 'Oats, rolled', nutrients: { energy: 379, protein: 13 } }),
    base({ sourceId: 'e', name: 'Egg, whole, raw', nutrients: { energy: 143, protein: 12.6 }, servings: [{ id: 'p1', label: '1 large', quantity: 50, unit: 'g' }] }),
    base({ sourceId: 'm', name: 'Milk, whole', basisUnit: 'ml', nutrients: { energy: 61, protein: 3.2 } }),
    base({ sourceId: 'c', name: 'Chicken, breast, raw', nutrients: { energy: 165, protein: 31 } }),
  ])
})
afterAll(() => h.close())

describe('recipe import from a link', () => {
  it('turns the page into a draft with matched foods and amounts they understand', async () => {
    const r = await call(importRecipe, 'POST', '/x', { cookie: alice.cookie, body: { url: 'https://recipes.example/oats' } })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ name: 'Protein oats', servings: 2 })
    const [oats, eggs, milk, dust] = r.json.ingredients
    expect(oats).toMatchObject({ food: { name: 'Oats, rolled' }, amount: 160, unit: 'g' })
    expect(eggs).toMatchObject({ food: { name: 'Egg, whole, raw' }, amount: 2, unit: 'serving:p1' })
    expect(milk).toMatchObject({ food: { name: 'Milk, whole' }, amount: 300, unit: 'ml' })
    expect(dust).toMatchObject({ food: null, line: '1 pinch of unicorn dust' })
  })
  it('takes a pasted list too: bullets, numbers and headings fall away', async () => {
    const text = 'For the oats:\n- 160 g rolled oats\n2) 2 eggs\n• 300 ml milk\n\n'
    const r = await call(importRecipe, 'POST', '/x', { cookie: alice.cookie, body: { text } })
    expect(r.status).toBe(200)
    expect(r.json.ingredients.map((i: { food: { name: string } | null }) => i.food?.name)).toEqual(['Oats, rolled', 'Egg, whole, raw', 'Milk, whole'])
    expect(r.json.ingredients[1]).toMatchObject({ amount: 2, unit: 'serving:p1' })
    expect((await call(importRecipe, 'POST', '/x', { cookie: alice.cookie, body: { text: 'Sauce:' } })).status).toBe(422)
  })
  it('uses the Chinese user locale for the food lookup and keeps single-character ingredients', async () => {
    expect((await call(updateMe, 'PATCH', '/x', { cookie: alice.cookie, body: { locale: 'zh-Hans' } })).status).toBe(200)
    const r = await call(importRecipe, 'POST', '/x', { cookie: alice.cookie, body: { text: '1、鸡胸肉 200克\n2、盐' } })
    expect(r.status).toBe(200)
    expect(r.json.ingredients[0]).toMatchObject({ food: { name: 'Chicken, breast, raw' }, amount: 200, unit: 'g' })
    expect(r.json.ingredients[1]).toMatchObject({ food: null, line: '盐' })
  })
  it('never fetches into private networks', async () => {
    for (const url of ['http://127.0.0.1/x', 'http://192.168.1.159/', 'https://evil.example/r', 'file:///etc/passwd']) {
      const r = await call(importRecipe, 'POST', '/x', { cookie: alice.cookie, body: { url } })
      expect(r.status).toBe(400)
    }
  })
})
