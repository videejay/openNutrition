// Own products can be changed and deleted by the person who added them, nobody else (Discord).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as contribute } from '@/app/api/v1/foods/route'
import { DELETE as del, GET as get, PUT as put } from '@/app/api/v1/foods/[id]/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'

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
})
