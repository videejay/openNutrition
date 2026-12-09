// Own products can be changed and deleted by the person who added them, nobody else (Discord).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as contribute } from '@/app/api/v1/foods/route'
import { DELETE as del, GET as get, PUT as put } from '@/app/api/v1/foods/[id]/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { GET as barcode } from '@/app/api/v1/barcode/[code]/route'
import { upsertFoods } from '@/modules/foods/service'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
})
afterAll(async () => h.close())

const product = (over: Record<string, unknown> = {}) => ({ name: 'Granola', basisUnit: 'g', nutrients: { energy: 450, protein: 10 }, servings: [], ...over })

describe('own foods', () => {
  it('the author changes and deletes it; the diary keeps its numbers', async () => {
    const id = (await call(contribute, 'POST', '/api/v1/foods', { cookie: alice.cookie, body: product() })).json.food.id
    const changed = await call(put, 'PUT', `/api/v1/foods/${id}`, { cookie: alice.cookie, params: { id }, body: product({ name: 'Granola crunchy', nutrients: { energy: 470, protein: 11 } }) })
    expect(changed.status).toBe(200)
    expect(changed.json.food.name).toBe('Granola crunchy')
    expect(changed.json.food.nutrients.energy).toBe(470)
    const date = '2026-12-01'
    await call(addEntry, 'POST', '/api/v1/diary/entries', { cookie: alice.cookie, body: { date, mealSlot: 'breakfast', foodId: id, amount: 50, unit: 'g', sourceKind: 'search' } })
    expect((await call(del, 'DELETE', `/api/v1/foods/${id}`, { cookie: alice.cookie, params: { id } })).status).toBe(200)
    expect((await call(get, 'GET', `/api/v1/foods/${id}`, { cookie: alice.cookie, params: { id } })).status).toBe(404)
    const d = await call(day, 'GET', `/api/v1/diary/${date}`, { cookie: alice.cookie, params: { date } })
    expect(Math.round(d.json.totals.food.totals.energy)).toBe(235)
  })
  it('somebody else cannot change or delete it', async () => {
    const id = (await call(contribute, 'POST', '/api/v1/foods', { cookie: alice.cookie, body: product() })).json.food.id
    expect((await call(put, 'PUT', `/api/v1/foods/${id}`, { cookie: bob.cookie, params: { id }, body: product({ name: 'Hacked' }) })).status).toBe(404)
    expect((await call(del, 'DELETE', `/api/v1/foods/${id}`, { cookie: bob.cookie, params: { id } })).status).toBe(404)
  })
  it('a food with gaps can be copied and filled in; the copy keeps the barcode and wins your scans (TestFlight)', async () => {
    const code = '4006381333931'
    await upsertFoods(h.db, [{
      source: 'off', sourceId: code, name: 'Honey', brand: null, category: null, barcode: code, barcodeAliases: [], basisUnit: 'g',
      nutrients: { energy: 304 }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
      ingredientsText: null, imageUrl: null, imageLicense: null, license: 'ODbL-1.0', attribution: 'Open Food Facts', sourceUrl: null, language: 'en',
      qualityFlags: [], sourceUpdatedAt: null,
    }])
    const theirs = (await call(barcode, 'GET', '/x', { cookie: bob.cookie, params: { code } })).json.food
    expect(theirs.source).toBe('off')
    const plain = await call(contribute, 'POST', '/api/v1/foods', { cookie: bob.cookie, body: product({ name: 'Honey', barcode: code }) })
    expect(plain.status).toBe(409)
    const copy = await call(contribute, 'POST', '/api/v1/foods', { cookie: bob.cookie, body: product({ name: 'Honey', barcode: code, nutrients: { energy: 304, protein: 0.3, carbohydrate: 82, fat: 0 }, copyOf: theirs.id }) })
    expect(copy.status).toBe(201)
    const mine = await call(barcode, 'GET', '/x', { cookie: bob.cookie, params: { code } })
    expect(mine.json.food.id).toBe(copy.json.food.id)
    expect(mine.json.food.nutrients.carbohydrate).toBe(82)
    const his = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code } })
    expect(his.json.food.id).toBe(theirs.id)
    // (bob is no admin: his copy waits for review, so alice still scans the catalogue's)
    // one copy of your own per barcode: the second one is refused
    const again = await call(contribute, 'POST', '/api/v1/foods', { cookie: bob.cookie, body: product({ name: 'Honey 2', barcode: code, copyOf: theirs.id }) })
    expect(again.status).toBe(409)
  })
})
