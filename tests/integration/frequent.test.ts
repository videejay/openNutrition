import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { GET as frequent } from '@/app/api/v1/foods/frequent/route'
import { upsertFoods } from '@/modules/foods/service'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
let bo: Awaited<ReturnType<typeof signUp>>
let oats: string, milk: string, apple: string, cake: string

const food = (sourceId: string, name: string): NormalizedFood => ({
  source: 'usda', sourceId, name, brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: { energy: 100 }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null,
})
const log = (cookie: string, date: string, mealSlot: string, foodId: string, amount = 100) =>
  call(add, 'POST', '/x', { cookie, body: { date, mealSlot, foodId, amount, unit: 'g' } })
const list = async (cookie: string, q: string) => (await call(frequent, 'GET', `/x?${q}`, { cookie })).json.items as { name: string; times: number; last: { amount: number } }[]

beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
  bo = await signUp('bo')
  ;[oats, milk, apple, cake] = (await upsertFoods(h.db, [food('o', 'Oats'), food('m', 'Milk'), food('a', 'Apple'), food('c', 'Cake')])).map((i) => i.id)
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) await log(ola.cookie, d, 'breakfast', oats, 60)
  await log(ola.cookie, '2026-12-04', 'breakfast', oats, 80)
  for (const d of ['2026-12-01', '2026-12-02']) await log(ola.cookie, d, 'snacks', apple)
  await log(ola.cookie, '2026-12-03', 'breakfast', apple)
  await log(ola.cookie, '2026-12-02', 'breakfast', milk) // once: not frequent
  await log(ola.cookie, '2026-08-01', 'dinner', cake) // too long ago
  await log(ola.cookie, '2026-08-02', 'dinner', cake)
  for (const d of ['2026-12-08', '2026-12-09', '2026-12-10']) await log(ola.cookie, d, 'lunch', milk) // planned ahead
})
afterAll(() => h.close())

describe('frequent foods', () => {
  it('counts the last 90 days up to today, twice or more, most often first', async () => {
    const all = await list(ola.cookie, 'today=2026-12-07')
    expect(all.map((f) => [f.name, f.times])).toEqual([['Oats', 4], ['Apple', 3]])
    expect(all[0].last.amount).toBe(80)
  })
  it('counts one meal only when asked', async () => {
    expect((await list(ola.cookie, 'today=2026-12-07&meal=snacks')).map((f) => [f.name, f.times])).toEqual([['Apple', 2]])
    expect((await list(ola.cookie, 'today=2026-12-07&meal=dinner'))).toEqual([])
  })
  it('counts planned days once they come, and only your own entries', async () => {
    expect((await list(ola.cookie, 'today=2026-12-10')).map((f) => f.name)).toContain('Milk')
    expect(await list(bo.cookie, 'today=2026-12-07')).toEqual([])
  })
  it('refuses a bad date or meal', async () => {
    expect((await call(frequent, 'GET', '/x?today=yesterday', { cookie: ola.cookie })).status).toBe(400)
    expect((await call(frequent, 'GET', '/x?today=2026-12-07&meal=x%27y', { cookie: ola.cookie })).status).toBe(400)
  })
})
