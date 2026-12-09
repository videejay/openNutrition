import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as sources } from '@/app/api/v1/analytics/sources/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { POST as createToken } from '@/app/api/v1/me/tokens/route'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let ida: Awaited<ReturnType<typeof signUp>>
const TODAY = new Date().toISOString().slice(0, 10)
beforeAll(async () => {
  h = await freshDb()
  ida = await signUp('ida')
  const base = { brand: null, barcode: null, barcodeAliases: [], basisUnit: 'g', nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null, ingredientsText: null, imageUrl: null, imageLicense: null, license: 'x', attribution: 'x', sourceUrl: null, language: 'en', qualityFlags: [], sourceUpdatedAt: null }
  await upsertFoods(h.db, [
    { ...base, source: 'swiss', sourceId: 'g1', name: 'Spinat, roh', category: 'Gemüse/Gemüse frisch', nutrients: { energy: 23, iron: 2.7 } },
    { ...base, source: 'usda', sourceId: '1', name: 'Liver, beef', category: null, nutrients: { energy: 135, iron: 6.5 } },
    { ...base, source: 'usda', sourceId: '2', name: 'Liver, chicken', category: null, nutrients: { energy: 120, iron: 6 } }, // same kind as beef liver: one is enough
    { ...base, source: 'usda', sourceId: '3', name: 'Spices, thyme, dried', category: 'Spices and Herbs', nutrients: { energy: 276, iron: 124 } },
    { ...base, source: 'usda', sourceId: '4', name: 'Cereal, fortified with iron', category: null, nutrients: { energy: 380, iron: 45 } },
    { ...base, source: 'swiss', sourceId: 'g2', name: 'Guetzli, Schokolade', category: 'Süssigkeiten/Guetzli', nutrients: { energy: 500, iron: 9 } },
    { ...base, source: 'tfda', sourceId: 'E1', name: 'Amaranth, raw', names: { 'zh-TW': '莧菜' }, category: '蔬菜類', nutrients: { energy: 30, iron: 2 } },
    { ...base, source: 'tfda', sourceId: 'S1', name: 'Five-spice powder', category: '調味料及香辛料類', nutrients: { energy: 300, iron: 30 } },
  ] as NormalizedFood[])
  await call(add, 'POST', '/x', { cookie: ida.cookie, body: { date: TODAY, mealSlot: 'lunch', custom: { name: 'Lentil curry', nutrients: { energy: 450, iron: 6 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
})
afterAll(() => h.close())

describe('good sources of a nutrient', () => {
  it('lists your own foods first, then plain foods, without spices, fortified cereal or sweets', async () => {
    const r = await call(sources, 'GET', `/x?nutrient=iron&date=${TODAY}`, { cookie: ida.cookie })
    expect(r.status).toBe(200)
    expect(r.json.mine).toEqual([expect.objectContaining({ name: 'Lentil curry', perPortion: 6, times: 1 })])
    expect(r.json.catalogue.map((f: { name: string }) => f.name)).toEqual(['Liver, beef', 'Spinat, roh', 'Amaranth, raw'])
  })
  it('per 100 kcal favours the lean source', async () => {
    const r = await call(sources, 'GET', `/x?nutrient=iron&per=100kcal&date=${TODAY}`, { cookie: ida.cookie })
    expect(r.json.catalogue[0].name).toBe('Spinat, roh')
  })
  it('has no list for things you should eat less of', async () => {
    expect((await call(sources, 'GET', '/x?nutrient=sodium', { cookie: ida.cookie })).status).toBe(400)
    expect((await call(sources, 'GET', '/x?nutrient=gold', { cookie: ida.cookie })).status).toBe(400)
  })

  it('an app token (summary:read) sees no food names from the diary', async () => {
    const tok = await call(createToken, 'POST', '/x', { cookie: ida.cookie, body: { name: 'app', scopes: ['summary:read'] } })
    const r = await call(sources, 'GET', `/x?nutrient=iron&date=${TODAY}`, { headers: { authorization: `Bearer ${tok.json.token}` } })
    expect(r.status).toBe(200)
    expect(r.json.mine).toEqual([])
  })
})
