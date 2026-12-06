import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as doses } from '@/app/api/v1/insulin/route'
import { POST as healthDoses } from '@/app/api/v1/insulin/health/route'
import { GET as weights, POST as addWeight } from '@/app/api/v1/body-weights/route'
import { POST as healthWeights } from '@/app/api/v1/body-weights/health/route'

let h: Awaited<ReturnType<typeof freshDb>>
let ana: Awaited<ReturnType<typeof signUp>>
let ben: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  ana = await signUp('ana')
  ben = await signUp('ben')
})
afterAll(() => h.close())

const range = '/x?from=2026-11-01&to=2026-11-30'

describe('weigh-ins from Apple Health / Health Connect', () => {
  it('fill days without a weigh-in, follow Health on its own days, never replace one entered here', async () => {
    await call(addWeight, 'POST', '/x', { cookie: ana.cookie, body: { date: '2026-11-02', weightKg: 80 } })
    const r = await call(healthWeights, 'POST', '/x', {
      cookie: ana.cookie,
      body: { items: [{ date: '2026-11-01', weightKg: 80.4 }, { date: '2026-11-02', weightKg: 79.1 }, { date: '2026-11-03', weightKg: 79.8 }] },
    })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ added: 2, updated: 0 })
    const again = await call(healthWeights, 'POST', '/x', { cookie: ana.cookie, body: { items: [{ date: '2026-11-03', weightKg: 79.6 }, { date: '2026-11-02', weightKg: 78 }] } })
    expect(again.json).toEqual({ added: 0, updated: 1 })
    const l = (await call(weights, 'GET', range, { cookie: ana.cookie })).json.items
    expect(l.map((w: { date: string; weightKg: number; source: string }) => [w.date, w.weightKg, w.source])).toEqual([
      ['2026-11-01', 80.4, 'health'],
      ['2026-11-02', 80, 'manual'],
      ['2026-11-03', 79.6, 'health'],
    ])
  })

  it('takes only sensible values', async () => {
    for (const items of [[{ date: '2026-11-01', weightKg: 5 }], [{ date: 'today', weightKg: 80 }]]) {
      expect((await call(healthWeights, 'POST', '/x', { cookie: ana.cookie, body: { items } })).status).toBe(400)
    }
  })
})

describe('insulin from Apple Health', () => {
  const item = (o: Record<string, unknown> = {}) => ({ externalId: 'HK-1', date: '2026-11-02', takenAt: '2026-11-02T07:30:00.000Z', units: 5.5, kind: 'bolus', ...o })

  it('comes into the log once per sample, marked as from Health', async () => {
    const r = await call(healthDoses, 'POST', '/x', { cookie: ana.cookie, body: { items: [item(), item({ externalId: 'HK-2', takenAt: '2026-11-02T22:00:00.000Z', units: 20, kind: 'basal' })] } })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ added: 2 })
    expect((await call(healthDoses, 'POST', '/x', { cookie: ana.cookie, body: { items: [item(), item({ externalId: 'HK-3', units: 1 })] } })).json).toEqual({ added: 1 })
    const l = (await call(doses, 'GET', range, { cookie: ana.cookie })).json.items
    expect(l).toHaveLength(3)
    expect(l.every((d: { source: string }) => d.source === 'health')).toBe(true)
  })

  it('keeps one person\'s samples apart from another\'s', async () => {
    expect((await call(healthDoses, 'POST', '/x', { cookie: ben.cookie, body: { items: [item()] } })).json).toEqual({ added: 1 })
    expect((await call(doses, 'GET', range, { cookie: ben.cookie })).json.items).toHaveLength(1)
  })

  it('needs a session and sensible values', async () => {
    expect((await call(healthDoses, 'POST', '/x', { body: { items: [item()] } })).status).toBe(401)
    expect((await call(healthDoses, 'POST', '/x', { cookie: ana.cookie, body: { items: [item({ units: 0 })] } })).status).toBe(400)
    expect((await call(healthDoses, 'POST', '/x', { cookie: ana.cookie, body: { items: [item({ kind: 'turbo' })] } })).status).toBe(400)
  })
})
