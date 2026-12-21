// openGym reads openNutrition (docs/integration-opengym.md, openGym docs/dev/SISTER_APPS.md):
// pairing codes, CORS for the openGym web app, protein meals per day and the fasting timer in
// summary.v1. The requests here are the ones openGym's lib/sister-nutrition.js sends.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { call, freshDb, signUp } from '../helpers'
import { GET as pairStatus, POST as pair } from '@/app/api/v1/integration/pair/route'
import { OPTIONS as redeemPreflight, POST as redeem } from '@/app/api/v1/integration/pair/redeem/route'
import { GET as summary, OPTIONS as summaryPreflight } from '@/app/api/v1/integration/summary/route'
import { GET as listTokens, POST as createToken } from '@/app/api/v1/me/tokens/route'
import { GET as share } from '@/app/api/v1/share/route'
import { DELETE as revoke } from '@/app/api/v1/me/tokens/[id]/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { POST as addWeight } from '@/app/api/v1/body-weights/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { PUT as putTargets } from '@/app/api/v1/me/targets/route'
import { pairCodes } from '@/db/schema'
import { resetConfig } from '@/server/config'
import { resetRateLimits } from '@/server/ratelimit'
import { fastingSummary, redeemPairCode } from '@/modules/integration/service'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
const GYM = 'https://gym.example.com'
// exactly what openGym sends (sister-nutrition.js link())
const redeemBody = (code: string) => ({ code, app: 'opengym', scopes: ['summary:read'] })
const fromGym = { origin: GYM }

beforeAll(async () => {
  process.env.OPENGYM_URL = GYM + '/'
  delete process.env.INTEGRATION_ORIGINS
  resetConfig()
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
})
afterAll(async () => {
  delete process.env.OPENGYM_URL
  delete process.env.INTEGRATION_ORIGINS
  resetConfig()
  await h.close()
})
beforeEach(() => resetRateLimits())

describe('pairing code', () => {
  it('Settings makes an 8-character code; openGym redeems it once for a summary:read token', async () => {
    const c = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    expect(c.status).toBe(201)
    expect(c.json.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/)
    expect(Date.parse(c.json.expiresAt) - Date.now()).toBeGreaterThan(9 * 60_000)
    // stored hashed
    const rows = await h.db.select().from(pairCodes).where(eq(pairCodes.userId, alice.id))
    expect(JSON.stringify(rows)).not.toContain(c.json.code)
    expect((await call(pairStatus, 'GET', '/x', { cookie: alice.cookie })).json.state).toBe('waiting')

    // openGym strips spaces and dashes and upper-cases; we accept the same forms
    const typed = c.json.code.slice(0, 4).toLowerCase() + '-' + c.json.code.slice(4)
    const r = await call(redeem, 'POST', '/api/v1/integration/pair/redeem', { body: redeemBody(typed), headers: fromGym })
    expect(r.status).toBe(200)
    expect(r.json.token).toMatch(/^on_[A-Za-z0-9_-]{16,}$/) // the form openGym accepts
    expect(r.json.scopes).toEqual(['summary:read'])
    expect((await call(pairStatus, 'GET', '/x', { cookie: alice.cookie })).json.state).toBe('used')

    // the token is listed as "openGym", revocable like any other
    const list = await call(listTokens, 'GET', '/x', { cookie: alice.cookie })
    const og = list.json.items.find((t: { name: string }) => t.name === 'openGym')
    expect(og.scopes).toEqual(['summary:read'])

    const auth = { authorization: `Bearer ${r.json.token}` }
    expect((await call(summary, 'GET', '/api/v1/integration/summary?from=2026-10-01&to=2026-10-14', { headers: auth })).status).toBe(200)

    // single use
    const again = await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code), headers: fromGym })
    expect(again.status).toBe(401)

    await call(revoke, 'DELETE', '/x', { cookie: alice.cookie, params: { id: og.id } })
    expect((await call(summary, 'GET', '/api/v1/integration/summary?from=2026-10-01&to=2026-10-14', { headers: auth })).status).toBe(401)
  })

  it('wrong, expired and malformed codes answer 401; more scopes than the code allows 400', async () => {
    expect((await call(redeem, 'POST', '/x', { body: redeemBody('ABCDEFGH') })).status).toBe(401)
    expect((await call(redeem, 'POST', '/x', { body: redeemBody('!!') })).status).toBe(401)
    expect((await call(redeem, 'POST', '/x', { body: { app: 'opengym' } })).status).toBe(400)
    expect((await call(redeem, 'POST', '/x', { body: 'nonsense' })).status).toBe(400)

    const c = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    expect((await call(redeem, 'POST', '/x', { body: { code: c.json.code, app: 'opengym', scopes: ['summary:read', 'coach:read'] } })).status).toBe(400)
    // a refused scope request does not burn the code
    expect((await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code) })).status).toBe(200)

    const late = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    await expect(redeemPairCode(h.db, redeemBody(late.json.code), new Date(Date.now() + 11 * 60_000))).rejects.toMatchObject({ status: 401 })
  })

  it('a new code replaces the unused one; codes are per person', async () => {
    const a1 = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    const a2 = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    const b1 = await call(pair, 'POST', '/x', { cookie: bob.cookie })
    expect((await call(redeem, 'POST', '/x', { body: redeemBody(a1.json.code) })).status).toBe(401)
    const r = await call(redeem, 'POST', '/x', { body: redeemBody(a2.json.code) })
    expect(r.status).toBe(200)
    // Bob's code still works and links Bob, not Alice
    const rb = await call(redeem, 'POST', '/x', { body: redeemBody(b1.json.code) })
    const s = await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', { headers: { authorization: `Bearer ${rb.json.token}` } })
    expect(s.json.subject.id).toBe(bob.id)
  })

  it('only a signed-in session can make a code', async () => {
    expect((await call(pair, 'POST', '/x')).status).toBe(401)
    const c = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    const r = await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code) })
    expect((await call(pair, 'POST', '/x', { headers: { authorization: `Bearer ${r.json.token}` } })).status).toBe(403)
  })

  it('is rate limited per address like a sign-in', async () => {
    const codes = Array.from({ length: 10 }, (_, i) => 'ZZZZZZZ' + 'ABCDEFGHJK'[i])
    for (const code of codes) expect((await call(redeem, 'POST', '/x', { body: redeemBody(code) })).status).toBe(401)
    const r = await call(redeem, 'POST', '/x', { body: redeemBody('ZZZZZZZZ') })
    expect(r.status).toBe(429)
  })
})

describe('CORS for the openGym web app', () => {
  it('preflight from the allowed origin, not from a foreign one, never "*"', async () => {
    for (const pre of [redeemPreflight, summaryPreflight]) {
      const ok = await call(pre, 'OPTIONS', '/x', { headers: { origin: GYM, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' } })
      expect(ok.status).toBe(204)
      expect(ok.headers.get('access-control-allow-origin')).toBe(GYM)
      expect(ok.headers.get('access-control-allow-headers')).toMatch(/Authorization/)
      expect(ok.headers.get('access-control-allow-headers')).toMatch(/Content-Type/)
      expect(ok.headers.get('access-control-allow-methods')).toBe('GET, POST, OPTIONS')
      expect(ok.headers.get('access-control-allow-credentials')).toBeNull()
      expect(ok.headers.get('vary')).toMatch(/Origin/)
      const evil = await call(pre, 'OPTIONS', '/x', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } })
      expect(evil.headers.get('access-control-allow-origin')).toBeNull()
    }
  })

  it('the summary and the redeem answer carry the header, errors too', async () => {
    const c = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    const r = await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code), headers: fromGym })
    expect(r.status).toBe(200) // a cross-origin POST without a cookie is not refused as CSRF
    expect(r.headers.get('access-control-allow-origin')).toBe(GYM)
    const s = await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', { headers: { ...fromGym, authorization: `Bearer ${r.json.token}` } })
    expect(s.headers.get('access-control-allow-origin')).toBe(GYM)
    const bad = await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', { headers: { ...fromGym, authorization: 'Bearer on_nope' } })
    expect(bad.status).toBe(401)
    expect(bad.headers.get('access-control-allow-origin')).toBe(GYM) // so openGym can tell "revoked" from "unreachable"
    const plain = await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', { headers: { authorization: `Bearer ${r.json.token}` } })
    expect(plain.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('without any allow-list, every web origin may link (#70); "null" and junk may not', async () => {
    delete process.env.OPENGYM_URL
    resetConfig()
    try {
      const o = (origin: string) => call(redeemPreflight, 'OPTIONS', '/x', { headers: { origin } }).then((r) => r.headers.get('access-control-allow-origin'))
      expect(await o('https://opengym.example.com')).toBe('https://opengym.example.com')
      expect(await o('http://192.168.1.20:3000')).toBe('http://192.168.1.20:3000')
      expect(await o('null')).toBeNull()
      expect(await o('file://')).toBeNull()
      const pre = await call(redeemPreflight, 'OPTIONS', '/x', { headers: { origin: 'https://opengym.example.com' } })
      expect(pre.headers.get('access-control-allow-credentials')).toBeNull()
    } finally {
      process.env.OPENGYM_URL = GYM + '/'
      resetConfig()
    }
  })

  it('INTEGRATION_ORIGINS replaces the default; "*" and junk are ignored', async () => {
    process.env.INTEGRATION_ORIGINS = ' https://a.example , *, javascript:alert(1), b.example:8443 '
    resetConfig()
    try {
      const o = (origin: string) => call(summaryPreflight, 'OPTIONS', '/x', { headers: { origin } }).then((r) => r.headers.get('access-control-allow-origin'))
      expect(await o('https://a.example')).toBe('https://a.example')
      expect(await o('https://b.example:8443')).toBe('https://b.example:8443')
      expect(await o(GYM)).toBeNull()
      expect(await o('*')).toBeNull()
      expect(await o('null')).toBeNull()
    } finally {
      delete process.env.INTEGRATION_ORIGINS
      resetConfig()
    }
  })
})

describe('summary.v1 extras', () => {
  let token: string
  const D1 = '2026-10-05', D2 = '2026-10-06', D3 = '2026-10-07'
  const meal = (date: string, mealSlot: string, protein: number) =>
    call(add, 'POST', '/x', { cookie: alice.cookie, body: { date, mealSlot, custom: { name: 'Meal', nutrients: { energy: protein * 8, protein } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })

  beforeAll(async () => {
    const c = await call(pair, 'POST', '/x', { cookie: alice.cookie })
    token = (await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code) })).json.token
    await call(addWeight, 'POST', '/x', { cookie: alice.cookie, body: { date: '2026-09-20', weightKg: 80 } }) // threshold 32 g
    // D1: breakfast 35 + 10 (two entries, one meal: 45), lunch 31 (below), dinner 40, a protein shake in drinks never counts
    await meal(D1, 'breakfast', 35)
    await meal(D1, 'breakfast', 10)
    await meal(D1, 'lunch', 31)
    await meal(D1, 'dinner', 40)
    await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D1, mealSlot: 'drinks', custom: { name: 'Shake', nutrients: { energy: 120, protein: 50 } }, amount: 1, unit: 'serving', sourceKind: 'drink' } })
    await meal(D2, 'snacks', 5)
    await call(addWeight, 'POST', '/x', { cookie: alice.cookie, body: { date: D3, weightKg: 100 } }) // threshold 40 g from D3 on
    await meal(D3, 'lunch', 39)
  })

  const read = (from: string, to: string) => call(summary, 'GET', `/x?from=${from}&to=${to}`, { headers: { authorization: `Bearer ${token}` } })

  it('days[].proteinMeals counts meals at the threshold of that day\'s weight, drinks left out', async () => {
    const s = await read(D1, D3)
    const by = Object.fromEntries(s.json.days.map((d: { date: string; proteinMeals?: number }) => [d.date, d.proteinMeals]))
    expect(by).toEqual({ [D1]: 2, [D2]: 0, [D3]: 0 })
    for (const d of s.json.days) expect(Number.isInteger(d.proteinMeals)).toBe(true)
  })

  it('without a weight and a protein target there is no count, never a null', async () => {
    const c = await call(pair, 'POST', '/x', { cookie: bob.cookie })
    const bt = (await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code) })).json.token
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: D1, mealSlot: 'lunch', custom: { name: 'M', nutrients: { energy: 500, protein: 40 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
    let s = await call(summary, 'GET', `/x?from=${D1}&to=${D1}`, { headers: { authorization: `Bearer ${bt}` } })
    expect('proteinMeals' in s.json.days[0]).toBe(false)
    // with a target of 120 g the threshold is a quarter: 30 g
    await call(putTargets, 'PUT', '/x', { cookie: bob.cookie, body: { effectiveFrom: '2026-09-01', targets: { energy: 2200, protein: 120 } } })
    s = await call(summary, 'GET', `/x?from=${D1}&to=${D1}`, { headers: { authorization: `Bearer ${bt}` } })
    expect(s.json.days[0].proteinMeals).toBe(1)
  })

  it('fasting is left out while the timer is off, and sent as openGym reads it when on', async () => {
    expect('fasting' in (await read(D1, D3)).json).toBe(false)
    const past = [{ start: '2026-11-02T20:00:00.000Z', end: '2026-11-03T12:00:00.000Z' }]
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { fasting: { enabled: true, goalHours: 16, startedAt: '2026-11-03T20:00:00.000Z', past } } } })
    let f = (await read(D1, D3)).json.fasting
    expect(f).toEqual({ enabled: true, goalHours: 16, startedAt: '2026-11-03T20:00:00.000Z', last: past[0] })
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { fasting: { enabled: true, goalHours: 16, startedAt: null, past } } } })
    f = (await read(D1, D3)).json.fasting
    expect(f.startedAt).toBeNull()
    expect(f.window).toEqual({ opensAt: '2026-11-03T12:00:00.000Z', closesAt: '2026-11-03T20:00:00.000Z' })
    await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { fasting: { enabled: false, goalHours: 16, startedAt: null, past } } } })
    expect('fasting' in (await read(D1, D3)).json).toBe(false)
  })

  it('fastingSummary: no window for a fast of a day or longer, none without a last fast', () => {
    expect(fastingSummary({ enabled: true, goalHours: 36, startedAt: null, past: [{ start: '2026-11-01T00:00:00.000Z', end: '2026-11-02T12:00:00.000Z' }] })).not.toHaveProperty('window')
    expect(fastingSummary({ enabled: true, goalHours: 16, startedAt: null, past: [] })).toEqual({ enabled: true, goalHours: 16, startedAt: null, last: null })
    expect(fastingSummary(undefined)).toBeUndefined()
  })

  it('days[].fibre and targets.fibre: totals per day, the target only when one is set', async () => {
    const D4 = '2026-10-08'
    const c = await call(pair, 'POST', '/x', { cookie: bob.cookie })
    const bt = (await call(redeem, 'POST', '/x', { body: redeemBody(c.json.code) })).json.token
    const get = () => call(summary, 'GET', `/x?from=${D4}&to=${D4}`, { headers: { authorization: `Bearer ${bt}` } }).then((r) => r.json.days[0])
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: D4, mealSlot: 'lunch', custom: { name: 'Oats', nutrients: { energy: 400, protein: 14, fibre: 8.5 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
    await call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: D4, mealSlot: 'dinner', custom: { name: 'Beans', nutrients: { energy: 300, protein: 20, fibre: 12 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
    let d = await get()
    expect(d.fibre).toBeCloseTo(20.5)
    // bob's targets from the earlier test have energy and protein, no fibre
    expect(d.targets).toEqual({ energy: 2200, protein: 120, fibre: null })
    await call(putTargets, 'PUT', '/x', { cookie: bob.cookie, body: { effectiveFrom: '2026-09-01', targets: { energy: 2200, protein: 120, fibre: 35 } } })
    d = await get()
    expect(d.targets).toEqual({ energy: 2200, protein: 120, fibre: 35 })
    // the existing fields are still there, unchanged
    for (const k of ['date', 'energy', 'protein', 'carbohydrate', 'fat', 'complete', 'estimatedShare']) expect(d).toHaveProperty(k)
  })

  it('a day without any fibre data says null, not zero', async () => {
    const d = (await read(D1, D1)).json.days[0]
    expect(d.fibre).toBeNull()
    expect(d.targets).toBeNull()
  })

  it('the summary never names a food', async () => {
    const s = await read(D1, D3)
    expect(JSON.stringify(s.json)).not.toMatch(/"Meal"|Shake/)
  })
})

describe('personal tokens: scopes picked in Settings', () => {
  const mk = (scopes: unknown) => call(createToken, 'POST', '/x', { cookie: alice.cookie, body: { name: 'Test', scopes } })

  it('summary:read, coach:read or both; each token reaches only its own scopes', async () => {
    const s = await mk(['summary:read'])
    expect(s.status).toBe(201)
    expect(s.json.record.scopes).toEqual(['summary:read'])
    const c = await mk(['coach:read'])
    expect(c.json.record.scopes).toEqual(['coach:read'])
    const both = await mk(['coach:read', 'summary:read', 'coach:read'])
    expect(both.json.record.scopes).toEqual(['summary:read', 'coach:read'])
    const as = (tok: string) => ({ headers: { authorization: `Bearer ${tok}` } })
    expect((await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(s.json.token))).status).toBe(200)
    expect((await call(share, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(s.json.token))).status).toBe(403)
    expect((await call(share, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(c.json.token))).status).toBe(200)
    expect((await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(c.json.token))).status).toBe(403)
    expect((await call(share, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(both.json.token))).status).toBe(200)
    expect((await call(summary, 'GET', '/x?from=2026-10-01&to=2026-10-02', as(both.json.token))).status).toBe(200)
    // the list shows each token's scopes
    const l = await call(listTokens, 'GET', '/x', { cookie: alice.cookie })
    const byId = Object.fromEntries(l.json.items.map((t: { id: string; scopes: string[] }) => [t.id, t.scopes]))
    expect(byId[c.json.record.id]).toEqual(['coach:read'])
    expect(byId[both.json.record.id]).toEqual(['summary:read', 'coach:read'])
  })

  it('anything outside the allow-list answers 400 and creates nothing', async () => {
    const before = (await call(listTokens, 'GET', '/x', { cookie: alice.cookie })).json.items.length
    for (const scopes of [[], ['device:login'], ['summary:write'], ['*'], ['summary:read', 'admin'], 'summary:read', undefined])
      expect((await mk(scopes)).status).toBe(400)
    expect((await call(listTokens, 'GET', '/x', { cookie: alice.cookie })).json.items.length).toBe(before)
  })

  it('a token cannot create tokens, not even with the same scope', async () => {
    const s = await mk(['summary:read'])
    const r = await call(createToken, 'POST', '/x', { headers: { authorization: `Bearer ${s.json.token}` }, body: { name: 'Again', scopes: ['summary:read'] } })
    expect([401, 403]).toContain(r.status)
  })
})
