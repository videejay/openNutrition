// #7: sign in on another device with a one-time code. Single use, ten minutes, per person, and
// never usable as an openGym pairing code (or the other way round).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { call, cookieFrom, freshDb, signUp } from '../helpers'
import { POST as makeCode } from '@/app/api/v1/auth/device-code/route'
import { POST as redeemCode } from '@/app/api/v1/auth/device-code/redeem/route'
import { POST as pair } from '@/app/api/v1/integration/pair/route'
import { POST as pairRedeem } from '@/app/api/v1/integration/pair/redeem/route'
import { GET as me } from '@/app/api/v1/me/route'
import { redeemDeviceCode } from '@/modules/account/deviceCode'
import { resetRateLimits } from '@/server/ratelimit'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
})
afterAll(async () => h.close())
beforeEach(() => resetRateLimits())

describe('device sign-in codes', () => {
  it('a code signs the other device in once', async () => {
    const r = await call(makeCode, 'POST', '/api/v1/auth/device-code', { cookie: alice.cookie })
    expect(r.status).toBe(200)
    const { code } = r.json
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    // typed loosely: lower case, spaces instead of dashes
    const ok = await call(redeemCode, 'POST', '/api/v1/auth/device-code/redeem', { body: { code: code.toLowerCase().replace(/-/g, ' ') } })
    expect(ok.status).toBe(200)
    const session = cookieFrom(ok)
    const who = await call(me, 'GET', '/api/v1/me', { cookie: session })
    expect(who.json.user.id).toBe(alice.id)
    const again = await call(redeemCode, 'POST', '/api/v1/auth/device-code/redeem', { body: { code } })
    expect(again.status).toBe(401)
  })

  it('a new code replaces the old one, and an expired code is dead', async () => {
    const first = (await call(makeCode, 'POST', '/api/v1/auth/device-code', { cookie: alice.cookie })).json.code
    const second = (await call(makeCode, 'POST', '/api/v1/auth/device-code', { cookie: alice.cookie })).json.code
    expect((await call(redeemCode, 'POST', '/api/v1/auth/device-code/redeem', { body: { code: first } })).status).toBe(401)
    await expect(redeemDeviceCode(h.db, second, new Date(Date.now() + 11 * 60_000))).rejects.toMatchObject({ status: 401 })
  })

  it('needs a signed-in person to make one', async () => {
    expect((await call(makeCode, 'POST', '/api/v1/auth/device-code')).status).toBe(401)
  })

  it('a device code is no openGym token, and a pairing code signs nobody in', async () => {
    const device = (await call(makeCode, 'POST', '/api/v1/auth/device-code', { cookie: alice.cookie })).json.code
    expect((await call(pairRedeem, 'POST', '/api/v1/integration/pair/redeem', { body: { code: device, app: 'opengym' } })).status).toBe(401)
    const pairing = (await call(pair, 'POST', '/api/v1/integration/pair', { cookie: alice.cookie })).json.code
    expect((await call(redeemCode, 'POST', '/api/v1/auth/device-code/redeem', { body: { code: pairing } })).status).toBe(401)
    // making a pairing code did not throw the device code away
    expect((await call(redeemCode, 'POST', '/api/v1/auth/device-code/redeem', { body: { code: device } })).status).toBe(200)
  })
})
