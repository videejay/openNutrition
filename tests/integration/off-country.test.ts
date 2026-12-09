import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as external } from '@/app/api/v1/foods/external-search/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { countryCodes, offCountryTag } from '@/lib/offCountry'
import { resetRateLimits } from '@/server/ratelimit'

const nutella = JSON.parse(readFileSync(new URL('../fixtures/off-3017620422003.json', import.meta.url), 'utf8'))
let h: Awaited<ReturnType<typeof freshDb>>
let ola: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  ola = await signUp('ola')
})
afterEach(() => {
  vi.unstubAllGlobals()
  resetRateLimits()
})
afterAll(() => h.close())

const offSearch = () => {
  const f = vi.fn(async (_url: string) => new Response(JSON.stringify({ count: 1, products: [nutella.product] }), { status: 200 }))
  vi.stubGlobal('fetch', f)
  return f
}

describe('Open Food Facts country (#59)', () => {
  it('names countries the way Open Food Facts files them', () => {
    expect(offCountryTag('CH')).toBe('en:switzerland')
    expect(offCountryTag('GB')).toBe('en:united-kingdom')
    expect(offCountryTag('US')).toBe('en:united-states')
    expect(offCountryTag('CZ')).toBe('en:czech-republic')
    expect(offCountryTag('BA')).toBe('en:bosnia-and-herzegovina')
    expect(offCountryTag('LC')).toBe('en:saint-lucia')
    expect(offCountryTag('ch')).toBeNull()
    expect(offCountryTag('EU')).toBeNull()
    expect(countryCodes()).toContain('IT')
    expect(countryCodes()).not.toContain('EU')
  })

  it('searches in the chosen country only when asked, and everywhere otherwise', async () => {
    expect((await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: { settings: { offCountry: 'IT' } } })).json.user.settings.offCountry).toBe('IT')
    let f = offSearch()
    expect((await call(external, 'POST', '/x', { cookie: ola.cookie, body: { provider: 'off', q: 'nutella', inCountry: true } })).status).toBe(200)
    const url = new URL(String(f.mock.calls[0][0]))
    expect(url.searchParams.get('tagtype_0')).toBe('countries')
    expect(url.searchParams.get('tag_0')).toBe('en:italy')
    f = offSearch()
    await call(external, 'POST', '/x', { cookie: ola.cookie, body: { provider: 'off', q: 'nutella' } })
    expect(new URL(String(f.mock.calls[0][0])).searchParams.get('tag_0')).toBeNull()
  })

  it('takes no country without one set, and refuses a made-up one', async () => {
    await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: { settings: { offCountry: null } } })
    const f = offSearch()
    await call(external, 'POST', '/x', { cookie: ola.cookie, body: { provider: 'off', q: 'nutella', inCountry: true } })
    expect(new URL(String(f.mock.calls[0][0])).searchParams.get('tag_0')).toBeNull()
    expect((await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: { settings: { offCountry: 'QQ' } } })).status).toBe(400)
    expect((await call(patchMe, 'PATCH', '/x', { cookie: ola.cookie, body: { settings: { offCountry: 'switzerland' } } })).status).toBe(400)
  })
})
