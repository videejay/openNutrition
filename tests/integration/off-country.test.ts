// The Open Food Facts search can be limited to the person's preferred country.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { POST as external } from '@/app/api/v1/foods/external-search/route'
import { PATCH as updateMe } from '@/app/api/v1/me/route'
import { OFF_COUNTRIES, countryName, offCountryTag } from '@/lib/off-countries'
import { resetRateLimits } from '@/server/ratelimit'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
const urls: URL[] = []

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  resetRateLimits()
})
afterAll(() => h.close())
afterEach(() => vi.unstubAllGlobals())

const search = (body: Record<string, unknown>) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(new URL(url))
    return new Response(JSON.stringify({ products: [] }))
  }))
  return call(external, 'POST', '/x', { cookie: alice.cookie, body: { provider: 'off', q: 'cruschelle', ...body } })
}
const setCountry = (offCountry: string | null) => call(updateMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { offCountry } } })

describe('searching Open Food Facts in my country', () => {
  it('maps country codes to the tags Open Food Facts uses', () => {
    expect(offCountryTag('IT')).toBe('italy')
    expect(offCountryTag('GB')).toBe('united-kingdom')
    expect(offCountryTag('TR')).toBe('turkey')
    expect(offCountryTag('XX')).toBeNull()
    expect(offCountryTag(null)).toBeNull()
    expect(OFF_COUNTRIES.length).toBeGreaterThan(200)
    expect(countryName('IT', 'it')).toBe('Italia')
  })

  it('searches everywhere unless asked, and refuses "in my country" while none is chosen', async () => {
    urls.length = 0
    expect((await search({})).status).toBe(200)
    expect(urls[0].searchParams.has('tag_0')).toBe(false)
    const r = await search({ inMyCountry: true })
    expect(r.status).toBe(400)
    expect(r.json.error.code).toBe('no_country')
    expect(urls).toHaveLength(1)
  })

  it('adds the saved country to the search when asked, and only then', async () => {
    expect((await setCountry('IT')).status).toBe(200)
    urls.length = 0
    expect((await search({ inMyCountry: true })).status).toBe(200)
    expect(Object.fromEntries(urls[0].searchParams)).toMatchObject({ search_terms: 'cruschelle', tagtype_0: 'countries', tag_contains_0: 'contains', tag_0: 'italy' })
    await search({})
    expect(urls[1].searchParams.has('tag_0')).toBe(false)
  })

  it('keeps only real countries in the account, and can be cleared', async () => {
    expect((await setCountry('italy')).status).toBe(400)
    expect((await setCountry(null)).status).toBe(200)
    expect((await search({ inMyCountry: true })).status).toBe(400)
  })
})
