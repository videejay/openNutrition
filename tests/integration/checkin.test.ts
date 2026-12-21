import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as state, POST as decide } from '@/app/api/v1/checkin/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { POST as weigh } from '@/app/api/v1/body-weights/route'
import { GET as getTargets, PUT as putTargets } from '@/app/api/v1/me/targets/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { eq } from 'drizzle-orm'
import { checkIns } from '@/db/schema'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
const TODAY = new Date().toISOString().slice(0, 10)
const day = (n: number) => new Date(Date.parse(TODAY + 'T12:00:00Z') - n * 86_400_000).toISOString().slice(0, 10)

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { profile: { goal: 'lose', pace: 'normal', sex: 'male', birthYear: 1996, heightCm: 180, everyday: 'sitting', trainingDays: 4 } } } })
  await call(putTargets, 'PUT', '/x', { cookie: alice.cookie, body: { effectiveFrom: day(60), targets: { energy: 2000, protein: 170, fat: 70, carbohydrate: 180, water: 3000 } } })
})
afterAll(() => h.close())

describe('weekly check-in', () => {
  it('waits for data and says what is missing', async () => {
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ ready: false, due: false, proposal: null, missing: { completeDays: 7, weighIns: 3 } })
  })

  it('finds a higher burn than the guess when eating 2000 kcal still loses 0.7 kg a week, and proposes more food', async () => {
    // 6 weeks: 2000 kcal a day, weight down 0.1 kg a day => burn ~2770 kcal
    for (let n = 42; n >= 1; n--) {
      if (n % 5 !== 0) await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: day(n), mealSlot: 'lunch', custom: { name: 'Food', nutrients: { energy: 2000, protein: 170 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
      if (n % 2 === 0) await call(weigh, 'POST', '/x', { cookie: alice.cookie, body: { date: day(n), weightKg: 90 - (42 - n) * 0.1 } })
    }
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(r.json.ready).toBe(true)
    expect(r.json.due).toBe(true)
    expect(r.json.estimate.tdee).toBeGreaterThan(r.json.estimate.prior)
    expect(r.json.estimate.basis.meanIntake).toBe(2000)
    // the setup's "lose, normal" is 0.5 % of the trend weight a week
    expect(r.json.pace.kgPerWeek).toBeCloseTo(-0.005 * r.json.trendKg, 2)
    // more food, but only halfway there, protein kept
    expect(r.json.proposal.energy).toBeGreaterThan(2000)
    expect(r.json.proposal.energy).toBeLessThan(r.json.proposal.raw)
    expect(r.json.proposal.protein).toBe(170)
  })

  it('accepting makes the proposal today\'s targets, keeps water, and the next one is due in a week', async () => {
    const before = (await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })).json.proposal
    const d = await call(decide, 'POST', '/x', { cookie: alice.cookie, body: { action: 'accept', date: TODAY } })
    expect(d.status).toBe(201)
    expect(d.json.checkIn).toMatchObject({ status: 'accepted', previous: { energy: 2000 } })
    const t = await call(getTargets, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(t.json.current).toMatchObject({ energy: before.energy, protein: 170, water: 3000 })
    const after = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(after.json.due).toBe(false)
    expect(after.json.history).toHaveLength(1)
    // accepting twice on the same day would move the targets again on the same data
    expect((await call(decide, 'POST', '/x', { cookie: alice.cookie, body: { action: 'accept', date: TODAY } })).status).toBe(409)
    // a week later it is due again
    await h.db.update(checkIns).set({ date: day(7) }).where(eq(checkIns.userId, alice.id))
    expect((await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })).json.due).toBe(true)
  })

  it('skip records the week without touching targets; edit needs numbers; far-off dates are not trusted', async () => {
    const t0 = (await call(getTargets, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })).json.current
    expect((await call(decide, 'POST', '/x', { cookie: alice.cookie, body: { action: 'skip', date: TODAY } })).json.checkIn.status).toBe('skipped')
    expect((await call(getTargets, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })).json.current).toEqual(t0)
    expect((await call(decide, 'POST', '/x', { cookie: alice.cookie, body: { action: 'edit', date: TODAY } })).status).toBe(400)
    const far = await call(decide, 'POST', '/x', { cookie: alice.cookie, body: { action: 'skip', date: '2099-01-01' } })
    expect(far.json.checkIn.date).toBe(TODAY)
  })

  it('a pace in % of body weight and per-kg macros both follow the trend weight', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { checkIn: { pctPerWeek: -0.5, kgPerWeek: -1 }, macroPerKg: { protein: 2.2, fat: 0.8 } } } })
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    const kg = r.json.trendKg as number
    // the % wins over a kg pace that is still stored
    expect(r.json.pace).toEqual({ kgPerWeek: Math.round(-0.5 * kg) / 100, reached: false, pctPerWeek: -0.5 })
    expect(r.json.pace.kgPerWeek).toBeLessThan(-0.4)
    expect(r.json.pace.kgPerWeek).toBeGreaterThan(-0.46)
    expect(r.json.proposal.protein).toBe(Math.round((2.2 * kg) / 5) * 5)
    expect(r.json.proposal.fat).toBe(Math.round((0.8 * kg) / 5) * 5)
    // out of range is refused, and switching both off brings the old behaviour back
    expect((await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { macroPerKg: { protein: 9 } } } })).status).toBe(400)
    expect((await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { checkIn: { pctPerWeek: -3 } } } })).status).toBe(400)
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { checkIn: {}, macroPerKg: null } } })
    const back = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(back.json.pace).toEqual({ kgPerWeek: Math.round(-0.5 * kg * 10) / 1000, reached: false })
    expect(back.json.proposal.protein).toBe(170)
  })

  it('aims to hold the goal weight once the trend reaches it', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { targetWeightKg: 88 } } })
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(r.json.pace).toEqual({ kgPerWeek: 0, reached: true })
  })

  it('eases the pace off over the last stretch before the goal weight, unless switched off', async () => {
    const first = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    const kg = first.json.trendKg as number
    // one kilo to go on a 0.5 kg pace: the stretch is 2 kg, so half the pace is left
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { targetWeightKg: Math.round((kg - 1) * 10) / 10, checkIn: { kgPerWeek: -0.5 } } } })
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(r.json.pace.reached).toBe(false)
    expect(r.json.pace.fullKgPerWeek).toBe(-0.5)
    expect(r.json.pace.taper).toBeGreaterThan(0.4)
    expect(r.json.pace.taper).toBeLessThan(0.6)
    expect(r.json.pace.kgPerWeek).toBeCloseTo(-0.5 * r.json.pace.taper, 2)
    // a smaller deficit means more to eat than at the full pace
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { checkIn: { kgPerWeek: -0.5, taper: false } } } })
    const off = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(off.json.pace).toEqual({ kgPerWeek: -0.5, reached: false })
    expect(r.json.proposal.raw).toBeGreaterThan(off.json.proposal.raw)
    // far from the goal nothing changes
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { targetWeightKg: Math.round(kg - 10), checkIn: { kgPerWeek: -0.5 } } } })
    const far = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(far.json.pace).toEqual({ kgPerWeek: -0.5, reached: false })
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { targetWeightKg: null, checkIn: {} } } })
  })

  it('puts openGym lifts next to the diet: a slipping bench on a cut, sessions inside the burn', async () => {
    const { opengymLinks } = await import('@/db/schema')
    const bench = (e: number) => [{ id: '0025', key: 'bench', name: null, e1rm: e }]
    await h.db.insert(opengymLinks).values({
      userId: alice.id, baseUrl: 'http://127.0.0.1:9', token: 't',
      workouts: [
        { d: day(25), name: 'Push', minutes: 60, sets: 18, prs: 0, lifts: bench(110) },
        { d: day(18), name: 'Push', minutes: 60, sets: 18, prs: 0, lifts: bench(111) },
        { d: day(9), name: 'Push', minutes: 60, sets: 18, prs: 0, lifts: bench(105) },
        { d: day(2), name: 'Push', minutes: 60, sets: 18, prs: 0, lifts: bench(106) },
      ],
    })
    const r = await call(state, 'GET', `/x?date=${TODAY}`, { cookie: alice.cookie })
    expect(r.json.training.verdict).toBe('slipping')
    expect(r.json.training.trends[0]).toMatchObject({ key: 'bench', before: 111, now: 106 })
    expect(r.json.training.sessions).toBe(3) // the one 25 days ago is outside the 3 weeks
    expect(r.json.training.kcal).toBeGreaterThan(0)
  })
})
