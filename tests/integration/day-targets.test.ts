import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as getTargets, PUT as putTargets } from '@/app/api/v1/me/targets/route'
import { GET as history } from '@/app/api/v1/analytics/history/route'
import { GET as getMe, PATCH as patchMe } from '@/app/api/v1/me/route'
import { PUT as swap } from '@/app/api/v1/me/targets/swap/route'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  await call(putTargets, 'PUT', '/x', { cookie: alice.cookie, body: { effectiveFrom: '2026-10-01', targets: { energy: 2500, protein: 170, carbohydrate: 280, fat: 80 } } })
  await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { dayTargets: { enabled: true, source: 'weekdays', weekdays: [1, 3, 5], extraKcal: 200 } } } })
})
afterAll(() => h.close())

describe('training-day targets through the API', () => {
  it('a Monday is a training day, a Sunday a rest day; the base stays what was set', async () => {
    const mon = await call(getTargets, 'GET', '/x?date=2026-10-19', { cookie: alice.cookie })
    expect(mon.json.current).toMatchObject({ energy: 2700, carbohydrate: 330, protein: 170 })
    expect(mon.json.base).toMatchObject({ energy: 2500 })
    expect(mon.json.day).toEqual({ training: true, delta: 200, swapped: false })
    const sun = await call(getTargets, 'GET', '/x?date=2026-10-18', { cookie: alice.cookie })
    expect(sun.json.day).toEqual({ training: false, delta: -150, swapped: false })
  })
  it('history judges each day by its own target', async () => {
    const r = await call(history, 'GET', '/x?from=2026-10-12&to=2026-10-18', { cookie: alice.cookie })
    const energy = r.json.days.map((d: { targets: { energy: number } }) => d.targets.energy)
    expect(energy).toEqual([2700, 2350, 2700, 2350, 2700, 2350, 2350])
    expect(energy.reduce((a: number, b: number) => a + b, 0)).toBe(7 * 2500)
  })
  it('a custom week: each weekday its own amount, and a week that does not have seven days is refused', async () => {
    const perDay = [0, -100, -100, -100, -100, -100, 500]
    const ok = await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { dayTargets: { enabled: true, source: 'custom', weekdays: [], extraKcal: 200, perDay } } } })
    expect(ok.status).toBe(200)
    const sat = await call(getTargets, 'GET', '/x?date=2026-10-24', { cookie: alice.cookie })
    expect(sat.json.current).toMatchObject({ energy: 3000, carbohydrate: 405, protein: 170 })
    expect(sat.json.day).toEqual({ training: null, delta: 500, swapped: false })
    const r = await call(history, 'GET', '/x?from=2026-10-12&to=2026-10-18', { cookie: alice.cookie })
    const energy = r.json.days.map((d: { targets: { energy: number } }) => d.targets.energy)
    expect(energy).toEqual([2400, 2400, 2400, 2400, 2400, 3000, 2500])
    expect(energy.reduce((a: number, b: number) => a + b, 0)).toBe(7 * 2500)
    const bad = await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { dayTargets: { enabled: true, source: 'custom', weekdays: [], extraKcal: 200, perDay: [0, 100] } } } })
    expect(bad.status).toBe(400)
  })
})

describe('swapping a single day (#91)', () => {
  let bob: Awaited<ReturnType<typeof signUp>>
  const day = async (date: string) => (await call(getTargets, 'GET', `/x?date=${date}`, { cookie: bob.cookie })).json
  beforeAll(async () => {
    bob = await signUp('bob')
    await call(putTargets, 'PUT', '/x', { cookie: bob.cookie, body: { effectiveFrom: '2026-10-01', targets: { energy: 2500, protein: 170, carbohydrate: 280, fat: 80 } } })
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { dayTargets: { enabled: true, source: 'weekdays', weekdays: [1, 3, 5], extraKcal: 200 } } } })
  })

  it('fixed days: a rest day becomes a training day and back, the other days stay put', async () => {
    const r = await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-18', kind: 'train' } })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ training: true, swapped: true })
    expect((await day('2026-10-18')).day).toEqual({ training: true, delta: 200, swapped: true })
    expect((await day('2026-10-18')).current).toMatchObject({ energy: 2700, carbohydrate: 330 })
    // the weekly balance is not redone: Monday keeps its target, Saturday its rest-day minus
    expect((await day('2026-10-19')).day).toEqual({ training: true, delta: 200, swapped: false })
    expect((await day('2026-10-17')).day).toEqual({ training: false, delta: -150, swapped: false })
    const h1 = await call(history, 'GET', '/x?from=2026-10-12&to=2026-10-18', { cookie: bob.cookie })
    expect(h1.json.days.map((d: { targets: { energy: number } }) => d.targets.energy)).toEqual([2700, 2350, 2700, 2350, 2700, 2350, 2700])
    const back = await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-18', kind: null } })
    expect(back.json).toEqual({ training: false, swapped: false })
    expect((await day('2026-10-18')).day).toEqual({ training: false, delta: -150, swapped: false })
  })

  it('asking for what the schedule says stores nothing; a training day can rest', async () => {
    await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-19', kind: 'train' } })
    const me = await call(getMe, 'GET', '/x', { cookie: bob.cookie })
    expect(me.json.user.settings.daySwaps ?? {}).toEqual({})
    await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-19', kind: 'rest' } })
    expect((await day('2026-10-19')).day).toEqual({ training: false, delta: -150, swapped: true })
  })

  it('openGym: a swap wins over a done workout and over the plan', async () => {
    const { opengymLinks } = await import('@/db/schema')
    await h.db.insert(opengymLinks).values({
      userId: bob.id, baseUrl: 'http://127.0.0.1:9', token: 't',
      workouts: [{ d: '2026-10-20', name: 'Push', minutes: 60, sets: 16, prs: 0, lifts: [] }],
      plan: { '2026-10-21': 'rest', '2026-10-22': 'Legs' },
    })
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { dayTargets: { enabled: true, source: 'opengym', weekdays: [], extraKcal: 200 } } } })
    expect((await day('2026-10-20')).day.training).toBe(true)
    await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-20', kind: 'rest' } })
    expect((await day('2026-10-20')).day).toMatchObject({ training: false, swapped: true })
    await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-21', kind: 'train' } })
    expect((await day('2026-10-21')).day).toMatchObject({ training: true, delta: 200, swapped: true })
    expect((await day('2026-10-22')).day).toMatchObject({ training: true, swapped: false })
    await h.db.delete(opengymLinks)
  })

  it('there is nothing to swap with my own week or with training days off', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { dayTargets: { enabled: true, source: 'custom', weekdays: [], extraKcal: 200, perDay: [0, 0, 0, 0, 0, 0, 0] } } } })
    expect((await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-23', kind: 'train' } })).status).toBe(409)
    // the swaps stored earlier are ignored, not applied, while the week is your own
    expect((await day('2026-10-19')).day).toEqual({ training: null, delta: 0, swapped: false })
    await call(patchMe, 'PATCH', '/x', { cookie: bob.cookie, body: { settings: { dayTargets: { enabled: false, source: 'weekdays', weekdays: [1], extraKcal: 200 } } } })
    expect((await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: '2026-10-23', kind: 'train' } })).status).toBe(409)
    expect((await call(swap, 'PUT', '/x', { cookie: bob.cookie, body: { date: 'tomorrow', kind: 'train' } })).status).toBe(400)
  })
})
