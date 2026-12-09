import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as average } from '@/app/api/v1/diary/average/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { PUT as setTargets } from '@/app/api/v1/me/targets/route'
import { mealShare, meanOfDays } from '@/modules/diary/average'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>

const TODAY = '2026-11-17'
const log = (who: { cookie: string }, date: string, mealSlot: string, nutrients: Record<string, number>, extra: object = {}) =>
  call(add, 'POST', '/x', { cookie: who.cookie, body: { date, mealSlot, custom: { name: 'Meal', nutrients }, amount: 1, unit: 'serving', sourceKind: 'custom', ...extra } })
const get = (who: { cookie: string }, meal: string, date = TODAY) => call(average, 'GET', `/x?meal=${meal}&date=${date}`, { cookie: who.cookie })

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
})
afterAll(async () => {
  await h.close()
})

describe('my average meal', () => {
  it('with little history: a usual share of a reference day, then of the own target', async () => {
    const r = await get(alice, 'dinner')
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ basis: 'typical', days: 0, fromTargets: false, share: 0.3, nutrients: { energy: 600, protein: 15, carbohydrate: 78, fat: 21 } })
    const set = await call(setTargets, 'PUT', '/x', { cookie: alice.cookie, body: { effectiveFrom: '2026-01-01', targets: { energy: 2400, protein: 160 } } })
    expect(set.status).toBe(200)
    const mine = await get(alice, 'breakfast')
    expect(mine.json).toMatchObject({ basis: 'typical', fromTargets: true, nutrients: { energy: 600, protein: 40 } })
    expect(mine.json.nutrients.fat).toBeUndefined()
  })

  it('with three days of that meal: the mean of those days, several entries of a day added up', async () => {
    await log(alice, '2026-11-10', 'dinner', { energy: 500, protein: 30, fibre: 6 })
    await log(alice, '2026-11-10', 'dinner', { energy: 100, protein: 5 })
    await log(alice, '2026-11-12', 'dinner', { energy: 800, protein: 40 })
    expect((await get(alice, 'dinner')).json.basis).toBe('typical')
    await log(alice, '2026-11-14', 'dinner', { energy: 700, protein: 45 })
    const r = await get(alice, 'dinner')
    expect(r.json).toMatchObject({ basis: 'own', days: 3, nutrients: { energy: 700, protein: 40, fibre: 2 } })
  })

  it('leaves out today, other meals, other people, days older than the window and earlier averages', async () => {
    await log(alice, TODAY, 'dinner', { energy: 5000 })
    await log(alice, '2026-11-13', 'lunch', { energy: 5000 })
    await log(bob, '2026-11-13', 'dinner', { energy: 5000 })
    await log(alice, '2026-07-01', 'dinner', { energy: 5000 })
    const avg = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: '2026-11-15', mealSlot: 'dinner', amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true, snapshot: { name: 'My average dinner', source: 'average', sourceId: 'dinner', basisUnit: 'serving', nutrients: { energy: 5000 }, servings: [{ id: 'entry', label: 'entry', quantity: 1, unit: 'serving' }], defaultServingId: 'entry' } } })
    expect(avg.status).toBe(201)
    expect(avg.json.entry.nutrients.energy).toBe(5000)
    expect((await get(alice, 'dinner')).json).toMatchObject({ basis: 'own', days: 3, nutrients: { energy: 700 } })
  })

  it('refuses a meal the person does not have, drinks and a bad date', async () => {
    expect((await get(alice, 'brunch')).status).toBe(404)
    expect((await get(alice, 'drinks')).status).toBe(404)
    expect((await get(alice, 'dinner', 'yesterday')).status).toBe(400)
    expect((await call(average, 'GET', `/x?meal=dinner&date=${TODAY}`)).status).toBe(401)
  })

  it('shares and means', () => {
    const slots = [{ id: 'breakfast', name: 'Frühstück' }, { id: 'a', name: 'Mittagessen' }, { id: 'b', name: 'Abendessen' }, { id: 'snacks', name: 'Snacks' }, { id: 'c', name: 'Spätmahl' }]
    expect(mealShare(slots[0], slots)).toBe(0.25)
    expect(mealShare(slots[1], slots)).toBe(0.3)
    expect(mealShare(slots[2], slots)).toBe(0.3)
    expect(mealShare(slots[3], slots)).toBeCloseTo(0.075)
    // Chinese meal names count as a whole: 晚餐後點心 is a snack after dinner, not dinner
    const zh = [{ id: 'a', name: '早餐' }, { id: 'b', name: '午餐' }, { id: 'c', name: '晚餐' }, { id: 'd', name: '晚餐後點心' }]
    expect(mealShare(zh[0], zh)).toBe(0.25)
    expect(mealShare(zh[1], zh)).toBe(0.3)
    expect(mealShare(zh[2], zh)).toBe(0.3)
    expect(mealShare(zh[3], zh)).toBeCloseTo(0.15)
    expect(mealShare({ id: 'x', name: '午飯' }, zh)).toBe(0.3)
    expect(meanOfDays([{ date: 'a', nutrients: { energy: 301, protein: 10.04 } }, { date: 'b', nutrients: { energy: 400 } }])).toEqual({ energy: 351, protein: 5 })
  })
})
