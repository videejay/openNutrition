import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as list, POST as add } from '@/app/api/v1/insulin/route'
import { DELETE as del, PATCH as patch } from '@/app/api/v1/insulin/[id]/route'
import { GET as exportAll } from '@/app/api/v1/me/export/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'

let h: Awaited<ReturnType<typeof freshDb>>
let ida: Awaited<ReturnType<typeof signUp>>
let olu: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  ida = await signUp('ida')
  olu = await signUp('olu')
})
afterAll(() => h.close())

const range = '/x?from=2026-11-01&to=2026-11-30'
const dose = (o: Record<string, unknown> = {}) => ({ date: '2026-11-02', takenAt: '2026-11-02T07:30:00.000Z', units: 6, kind: 'bolus', ...o })

describe('insulin log', () => {
  it('is off until switched on, and the switch is a setting like any other', async () => {
    const me = await call(patchMe, 'PATCH', '/x', { cookie: ida.cookie, body: { settings: { insulin: { enabled: true, defaultKind: 'basal', defaultInsulin: 'Lantus' } } } })
    expect(me.status).toBe(200)
    expect(me.json.user.settings.insulin).toEqual({ enabled: true, defaultKind: 'basal', defaultInsulin: 'Lantus' })
    expect((await call(patchMe, 'PATCH', '/x', { cookie: ida.cookie, body: { settings: { insulin: { enabled: true, defaultKind: 'turbo' } } } })).status).toBe(400)
  })
  it('logs doses with optional product, glucose and note', async () => {
    const r = await call(add, 'POST', '/x', { cookie: ida.cookie, body: dose({ units: 6.25, insulin: ' Humalog ', glucose: 142, note: 'FrÃ¼hstÃ¼ck' }) })
    expect(r.status).toBe(201)
    expect(r.json.item).toMatchObject({ date: '2026-11-02', units: 6.25, kind: 'bolus', insulin: 'Humalog', glucose: 142, note: 'FrÃ¼hstÃ¼ck' })
    await call(add, 'POST', '/x', { cookie: ida.cookie, body: dose({ takenAt: '2026-11-02T21:00:00.000Z', units: 18, kind: 'basal' }) })
    await call(add, 'POST', '/x', { cookie: ida.cookie, body: dose({ date: '2026-11-03', takenAt: '2026-11-03T12:00:00.000Z', units: 2, kind: 'correction', insulin: '' }) })
    const l = await call(list, 'GET', range, { cookie: ida.cookie })
    expect(l.json.items.map((d: { units: number }) => d.units)).toEqual([2, 18, 6.25])
    expect(l.json.items[0].insulin).toBeNull()
  })
  it('rejects nonsense', async () => {
    for (const bad of [dose({ units: 0 }), dose({ units: -2 }), dose({ units: 900 }), dose({ kind: 'turbo' }), dose({ glucose: 5000 }), dose({ takenAt: 'yesterday' }), dose({ date: '02.11.2026' })]) {
      expect((await call(add, 'POST', '/x', { cookie: ida.cookie, body: bad })).status).toBe(400)
    }
    expect((await call(list, 'GET', '/x?from=2026-11-30&to=2026-11-01', { cookie: ida.cookie })).status).toBe(400)
  })
  it('edits a dose', async () => {
    const [d] = (await call(list, 'GET', range, { cookie: ida.cookie })).json.items
    const r = await call(patch, 'PATCH', '/x', { cookie: ida.cookie, params: { id: d.id }, body: { units: 3, note: 'nach dem Sport' } })
    expect(r.status).toBe(200)
    expect(r.json.item).toMatchObject({ units: 3, kind: 'correction', note: 'nach dem Sport' })
    expect((await call(patch, 'PATCH', '/x', { cookie: ida.cookie, params: { id: d.id }, body: {} })).status).toBe(400)
  })
  it('is private', async () => {
    const [d] = (await call(list, 'GET', range, { cookie: ida.cookie })).json.items
    expect((await call(list, 'GET', range, { cookie: olu.cookie })).json.items).toEqual([])
    expect((await call(patch, 'PATCH', '/x', { cookie: olu.cookie, params: { id: d.id }, body: { units: 99 } })).status).toBe(404)
    expect((await call(del, 'DELETE', '/x', { cookie: olu.cookie, params: { id: d.id } })).status).toBe(404)
    expect((await call(del, 'DELETE', '/x', { cookie: olu.cookie, params: { id: 'not-a-uuid' } })).status).toBe(404)
  })
  it('exports as CSV and in the full export', async () => {
    const csv = await call(exportAll, 'GET', '/x?format=csv&kind=insulin', { cookie: ida.cookie })
    expect(csv.status).toBe(200)
    const lines = String(csv.json).replace(/^ï»¿/, '').trim().split('\r\n')
    expect(lines[0]).toBe('date,taken_at,units,kind,insulin,glucose_mg_dl,note')
    expect(lines).toHaveLength(4)
    expect(lines[1]).toBe('2026-11-02,2026-11-02T07:30:00.000Z,6.25,bolus,Humalog,142,FrÃ¼hstÃ¼ck')
    const full = await call(exportAll, 'GET', '/x', { cookie: ida.cookie })
    expect(full.json.insulinDoses ?? full.json.data?.insulinDoses).toHaveLength(3)
    const other = await call(exportAll, 'GET', '/x?format=csv&kind=insulin', { cookie: olu.cookie })
    expect(String(other.json).replace(/^ï»¿/, '').trim().split('\r\n')).toHaveLength(1)
  })
  it('deletes a dose', async () => {
    const [d] = (await call(list, 'GET', range, { cookie: ida.cookie })).json.items
    expect((await call(del, 'DELETE', '/x', { cookie: ida.cookie, params: { id: d.id } })).status).toBe(200)
    expect((await call(list, 'GET', range, { cookie: ida.cookie })).json.items).toHaveLength(2)
  })
})
