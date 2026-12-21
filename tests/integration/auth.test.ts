import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { call, cookieFrom, freshDb, signUp } from '../helpers'
import { POST as register } from '@/app/api/v1/auth/register/route'
import { POST as login } from '@/app/api/v1/auth/login/route'
import { POST as logout } from '@/app/api/v1/auth/logout/route'
import { DELETE as deleteMe, GET as me, PATCH as patchMe } from '@/app/api/v1/me/route'
import { POST as changePassword } from '@/app/api/v1/me/password/route'
import { GET as exportMe } from '@/app/api/v1/me/export/route'
import { GET as getTargets, PUT as putTargets } from '@/app/api/v1/me/targets/route'
import { resetRateLimits } from '@/server/ratelimit'
import { hashPassword, verifyPassword } from '@/server/password'

let h: Awaited<ReturnType<typeof freshDb>>
beforeAll(async () => {
  h = await freshDb()
})
afterAll(() => h.close())
beforeEach(() => resetRateLimits())

describe('password hashing', () => {
  it('verifies the right password only', async () => {
    const hash = await hashPassword('s3cret-password')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(await verifyPassword('s3cret-password', hash)).toBe(true)
    expect(await verifyPassword('wrong-password', hash)).toBe(false)
    expect(await verifyPassword('x', 'garbage')).toBe(false)
  })
})

describe('register, sign in, sign out', () => {
  it('makes the first account admin and later ones users', async () => {
    const a = await call(register, 'POST', '/api/v1/auth/register', { body: { email: 'First@Example.test', password: 'long enough pw', displayName: 'First' } })
    expect(a.status).toBe(201)
    expect(a.json.user.role).toBe('admin')
    expect(a.json.user.email).toBe('first@example.test')
    expect(a.json.user.passwordHash).toBeUndefined()
    expect(a.headers.get('set-cookie')).toMatch(/on_session=.+HttpOnly; SameSite=Lax/)
    const b = await call(register, 'POST', '/api/v1/auth/register', { body: { email: 'second@example.test', password: 'long enough pw', displayName: 'Second' } })
    expect(b.json.user.role).toBe('user')
  })

  it('marks a new account for the setup survey until it is done (B8)', async () => {
    const r = await call(register, 'POST', '/api/v1/auth/register', { body: { email: 'setup@example.test', password: 'long enough pw', displayName: 'Setup' } })
    const set = r.headers.getSetCookie()
    expect(set.some((c) => c.startsWith('on_setup=1;'))).toBe(true)
    const cookie = cookieFrom(r)
    const other = await call(patchMe, 'PATCH', '/api/v1/me', { cookie, body: { displayName: 'Still setting up' } })
    expect(other.headers.getSetCookie().some((c) => c.startsWith('on_setup='))).toBe(false)
    const done = await call(patchMe, 'PATCH', '/api/v1/me', { cookie, body: { settings: { onboarded: true } } })
    expect(done.headers.getSetCookie()).toEqual([expect.stringMatching(/^on_setup=; .*Max-Age=0/)])
  })
  it('rejects duplicates, weak passwords and bad emails', async () => {
    expect((await call(register, 'POST', '/x', { body: { email: 'first@example.test', password: 'long enough pw', displayName: 'X' } })).status).toBe(409)
    expect((await call(register, 'POST', '/x', { body: { email: 'new@example.test', password: 'short', displayName: 'X' } })).status).toBe(400)
    expect((await call(register, 'POST', '/x', { body: { email: 'nope', password: 'long enough pw', displayName: 'X' } })).status).toBe(400)
  })

  it('signs in with the right password and returns a working session', async () => {
    const bad = await call(login, 'POST', '/x', { body: { email: 'first@example.test', password: 'wrong password' } })
    expect(bad.status).toBe(401)
    const ok = await call(login, 'POST', '/x', { body: { email: 'FIRST@example.test', password: 'long enough pw' } })
    expect(ok.status).toBe(200)
    const cookie = cookieFrom(ok)
    const who = await call(me, 'GET', '/api/v1/me', { cookie })
    expect(who.json.user.displayName).toBe('First')
    await call(logout, 'POST', '/x', { cookie })
    expect((await call(me, 'GET', '/api/v1/me', { cookie })).status).toBe(401)
  })

  it('rate-limits repeated failed sign-ins', async () => {
    let last = 0
    for (let i = 0; i < 12; i++) last = (await call(login, 'POST', '/x', { body: { email: 'first@example.test', password: 'nope nope' } })).status
    expect(last).toBe(429)
  })

  it('rejects cross-origin writes', async () => {
    const r = await call(login, 'POST', '/x', {
      body: { email: 'first@example.test', password: 'long enough pw' },
      headers: { origin: 'https://evil.example', host: 'localhost' },
    })
    expect(r.status).toBe(403)
  })

  it('requires a session for /me', async () => {
    expect((await call(me, 'GET', '/api/v1/me')).status).toBe(401)
    expect((await call(me, 'GET', '/api/v1/me', { cookie: 'on_session=forged' })).status).toBe(401)
  })
})

describe('profile, targets, export and deletion', () => {
  it('updates settings and validates meal slots', async () => {
    const u = await signUp('settings')
    const r = await call(patchMe, 'PATCH', '/api/v1/me', {
      cookie: u.cookie,
      body: { energyUnit: 'kj', settings: { mealSlots: [{ id: 'breakfast', name: 'Breakfast' }, { id: 'post_workout', name: 'Post-workout' }] } },
    })
    expect(r.status).toBe(200)
    expect(r.json.user.energyUnit).toBe('kj')
    expect(r.json.user.settings.mealSlots).toHaveLength(2)
    expect(r.json.user.settings.photoRetentionDays).toBe(0)
    const dup = await call(patchMe, 'PATCH', '/api/v1/me', { cookie: u.cookie, body: { settings: { mealSlots: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] } } })
    expect(dup.status).toBe(400)
  })

  it('localises untouched default meal names with the language', async () => {
    const u = await signUp('lang')
    const de = await call(patchMe, 'PATCH', '/api/v1/me', { cookie: u.cookie, body: { locale: 'de' } })
    expect(de.json.user.settings.mealSlots[0].name).toBe('Frühstück')
    await call(patchMe, 'PATCH', '/api/v1/me', { cookie: u.cookie, body: { settings: { mealSlots: [{ id: 'breakfast', name: 'Zmorge' }] } } })
    const en = await call(patchMe, 'PATCH', '/api/v1/me', { cookie: u.cookie, body: { locale: 'en' } })
    expect(en.json.user.settings.mealSlots[0].name).toBe('Zmorge')
  })

  it('localises default meal names into Simplified Chinese', async () => {
    const u = await signUp('lang-zh')
    const zh = await call(patchMe, 'PATCH', '/api/v1/me', { cookie: u.cookie, body: { locale: 'zh-Hans' } })
    expect(zh.json.user.settings.mealSlots.map((s: { name: string }) => s.name)).toEqual(['早餐', '午餐', '晚餐', '加餐'])
  })

  it('versions targets by date', async () => {
    const u = await signUp('targets')
    await call(putTargets, 'PUT', '/x', { cookie: u.cookie, body: { effectiveFrom: '2026-01-01', targets: { energy: 2500, protein: 160 } } })
    await call(putTargets, 'PUT', '/x', { cookie: u.cookie, body: { effectiveFrom: '2026-03-01', targets: { energy: 2300, protein: 170 } } })
    const feb = await call(getTargets, 'GET', '/api/v1/me/targets?date=2026-02-10', { cookie: u.cookie })
    expect(feb.json.current).toEqual({ energy: 2500, protein: 160 })
    const apr = await call(getTargets, 'GET', '/api/v1/me/targets?date=2026-04-10', { cookie: u.cookie })
    expect(apr.json.current.energy).toBe(2300)
    // before the first targets, the first ones apply (so earlier logs have something to compare to)
    const before = await call(getTargets, 'GET', '/api/v1/me/targets?date=2025-12-31', { cookie: u.cookie })
    expect(before.json.current).toEqual({ energy: 2500, protein: 160 })
    const none = await call(getTargets, 'GET', '/api/v1/me/targets?date=2025-12-31', { cookie: (await signUp('no-targets')).cookie })
    expect(none.json.current).toBeNull()
  })

  it('targets from a past date cover every day up to today, planned later ones stay (#94)', async () => {
    const u = await signUp('backdate')
    const put = (body: object) => call(putTargets, 'PUT', '/x', { cookie: u.cookie, body })
    await put({ effectiveFrom: '2026-12-06', targets: { energy: 2900 } })
    await put({ effectiveFrom: '2026-12-09', targets: { energy: 2900 } })
    await put({ effectiveFrom: '2026-12-20', targets: { energy: 3000 } }) // planned ahead
    // without replaceUntil (older clients, the check-in) nothing else changes
    await put({ effectiveFrom: '2026-11-20', targets: { energy: 2700 } })
    expect((await call(getTargets, 'GET', '/api/v1/me/targets?date=2026-12-07', { cookie: u.cookie })).json.current.energy).toBe(2900)
    await put({ effectiveFrom: '2026-12-01', targets: { energy: 2500 }, replaceUntil: '2026-12-10' })
    for (const d of ['2026-12-01', '2026-12-07', '2026-12-10', '2026-12-19'])
      expect((await call(getTargets, 'GET', `/api/v1/me/targets?date=${d}`, { cookie: u.cookie })).json.current.energy, d).toBe(2500)
    expect((await call(getTargets, 'GET', '/api/v1/me/targets?date=2026-12-21', { cookie: u.cookie })).json.current.energy).toBe(3000)
    expect((await call(getTargets, 'GET', '/api/v1/me/targets?date=2026-11-25', { cookie: u.cookie })).json.current.energy).toBe(2700)
  })

  it('changes the password and signs out other sessions', async () => {
    const u = await signUp('pw')
    const other = cookieFrom(await call(login, 'POST', '/x', { body: { email: u.email, password: 'correct horse battery' } }))
    const r = await call(changePassword, 'POST', '/x', { cookie: u.cookie, body: { current: 'correct horse battery', next: 'an even better password' } })
    expect(r.status).toBe(200)
    expect((await call(me, 'GET', '/x', { cookie: u.cookie })).status).toBe(200)
    expect((await call(me, 'GET', '/x', { cookie: other })).status).toBe(401)
  })

  it('exports without secrets and deletes the account', async () => {
    const u = await signUp('bye')
    const ex = await call(exportMe, 'GET', '/x', { cookie: u.cookie })
    expect(ex.status).toBe(200)
    expect(ex.json.format).toBe('opennutrition-export')
    expect(JSON.stringify(ex.json)).not.toContain('scrypt$')
    expect((await call(deleteMe, 'DELETE', '/x', { cookie: u.cookie, body: { password: 'wrong' } })).status).toBe(401)
    expect((await call(deleteMe, 'DELETE', '/x', { cookie: u.cookie, body: { password: 'correct horse battery' } })).status).toBe(200)
    expect((await call(me, 'GET', '/x', { cookie: u.cookie })).status).toBe(401)
  })
})
