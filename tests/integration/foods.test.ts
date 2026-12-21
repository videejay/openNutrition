import { readFileSync } from 'node:fs'
import { inArray, sql } from 'drizzle-orm'
import { foods } from '@/db/schema'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { call, freshDb, runMigration, signUp, testDbms } from '../helpers'
import { GET as search, POST as contribute } from '@/app/api/v1/foods/route'
import { GET as getFood } from '@/app/api/v1/foods/[id]/route'
import { GET as barcode } from '@/app/api/v1/barcode/[code]/route'
import { GET as recent } from '@/app/api/v1/foods/recent-searches/route'
import { GET as duplicates } from '@/app/api/v1/foods/[id]/duplicates/route'
import { GET as pending } from '@/app/api/v1/admin/contributions/route'
import { POST as review } from '@/app/api/v1/admin/contributions/[id]/route'
import { clearBarcodeCaches, searchFoods, upsertFoods, type SearchInput } from '@/modules/foods/service'
import { normalizeOffProduct } from '@/modules/sources/off'
import { englishFor, vietnameseTokens } from '@/modules/foods/terms'
import { resetRateLimits } from '@/server/ratelimit'
import type { NormalizedFood } from '@/modules/sources/types'

const nutella = JSON.parse(readFileSync(new URL('../fixtures/off-3017620422003.json', import.meta.url), 'utf8'))
let h: Awaited<ReturnType<typeof freshDb>>
let admin: Awaited<ReturnType<typeof signUp>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>

const base = (o: Partial<NormalizedFood>): NormalizedFood => ({
  source: 'usda', sourceId: '1', name: 'X', brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: {}, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null, ...o,
})

beforeAll(async () => {
  h = await freshDb()
  admin = await signUp('admin')
  alice = await signUp('alice')
  bob = await signUp('bob')
  await upsertFoods(h.db, [
    base({ sourceId: '100', name: 'Oats, rolled', nutrients: { energy: 379, protein: 13.2, carbohydrate: 67.7, fat: 6.5 } }),
    base({ sourceId: '101', name: 'Chicken, breast, skinless, raw', nutrients: { energy: 112, protein: 22.5, fat: 2.6, carbohydrate: 0 } }),
    base({ source: 'swiss', sourceId: 'g1', name: 'Haferflocken', nutrients: { energy: 370 }, license: 'FSVO', attribution: 'FSVO' }),
  ])
})
afterAll(() => h.close())
beforeEach(() => {
  resetRateLimits()
  clearBarcodeCaches()
})
afterEach(() => vi.unstubAllGlobals())

describe('catalogue search', () => {
  it('finds by name, tolerates typos and filters by source', async () => {
    const r = await call(search, 'GET', '/api/v1/foods?q=oats&remember=1', { cookie: alice.cookie })
    expect(r.status).toBe(200)
    expect(r.json.items[0].name).toBe('Oats, rolled')
    expect(r.json.items[0].searchText).toBeUndefined()
    const typo = await call(search, 'GET', '/api/v1/foods?q=chiken%20brest', { cookie: alice.cookie })
    expect(typo.json.items[0].name).toMatch(/Chicken/)
    const swiss = await call(search, 'GET', '/api/v1/foods?q=hafer&source=swiss', { cookie: alice.cookie })
    expect(swiss.json.items.map((f: { source: string }) => f.source)).toEqual(['swiss'])
  })
  it('a German search finds the English record too', async () => {
    const names = async (q: string) => (await call(search, 'GET', `/api/v1/foods?q=${encodeURIComponent(q)}`, { cookie: alice.cookie })).json.items.map((f: { name: string }) => f.name)
    expect(await names('Hähnchenbrust')).toContain('Chicken, breast, skinless, raw')
    expect(await names('Haehnchenbrust')).toContain('Chicken, breast, skinless, raw')
    const oats = await names('Haferflocken')
    expect(oats).toEqual(expect.arrayContaining(['Haferflocken', 'Oats, rolled']))
    expect(oats[0]).toBe('Haferflocken') // the German record wins
  })
  it('lists the plain food before dried or powdered variants unless asked for', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'egg-d', name: 'Egg, whole, dried' }), base({ sourceId: 'egg-r', name: 'Egg, whole, raw, fresh' })])
    const names = async (q: string) => (await call(search, 'GET', `/api/v1/foods?q=${encodeURIComponent(q)}`, { cookie: alice.cookie })).json.items.map((f: { name: string }) => f.name)
    expect((await names('egg whole'))[0]).toBe('Egg, whole, raw, fresh')
    expect((await names('egg whole dried'))[0]).toBe('Egg, whole, dried')
  })
  it('ranks the everyday form first and learns from what you log (B4)', async () => {
    await upsertFoods(h.db, [
      base({ sourceId: 'b1', name: 'Bananas, overripe, raw' }),
      base({ sourceId: 'b2', name: 'Bananas, ripe and slightly ripe, raw' }),
      base({ sourceId: 'a1', name: 'Apple juice, canned or bottled, unsweetened' }),
      base({ sourceId: 'a2', name: 'Apples, fuji, with skin, raw' }),
      base({ sourceId: 'o1', name: 'Oats, whole grain, steel cut' }),
      base({ sourceId: 'o2', name: 'Oats, whole grain, rolled, old fashioned' }),
      base({ sourceId: 'c1', name: 'Chicken, wing, raw' }),
    ])
    const items = async (q: string, cookie = alice.cookie) => (await call(search, 'GET', `/api/v1/foods?q=${encodeURIComponent(q)}`, { cookie })).json.items as { id: string; name: string }[]
    expect((await items('banana'))[0].name).toBe('Bananas, ripe and slightly ripe, raw')
    expect((await items('apple'))[0].name).toBe('Apples, fuji, with skin, raw')
    expect((await items('apple juice'))[0].name).toBe('Apple juice, canned or bottled, unsweetened')
    expect((await items('oats whole grain'))[0].name).toBe('Oats, whole grain, rolled, old fashioned')
    expect((await items('chicken'))[0].name).toBe('Chicken, breast, skinless, raw')
    // bob eats wings: his own history wins for him, not for alice
    const wing = (await items('chicken wing', bob.cookie))[0]
    const { POST: add } = await import('@/app/api/v1/diary/entries/route')
    const today = new Date().toISOString().slice(0, 10)
    expect((await call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: today, mealSlot: 'lunch', foodId: wing.id, amount: 100, unit: 'g' } })).status).toBe(201)
    expect((await items('chicken', bob.cookie))[0].name).toBe('Chicken, wing, raw')
    expect((await items('chicken'))[0].name).toBe('Chicken, breast, skinless, raw')
  })
  it('matches whole words at the start, prefers the plain form and shows duplicates once (big catalogue)', async () => {
    await upsertFoods(h.db, [
      base({ sourceId: 'w1', name: 'Salmonberries, raw (Alaska Native)' }),
      base({ sourceId: 'w2', name: 'Fish, salmon, Atlantic, farmed, raw' }),
      base({ sourceId: 'w3', name: 'Butterbur, (fuki), raw' }),
      base({ sourceId: 'w4', name: 'Butter, salted' }),
      base({ sourceId: 'w5', name: 'Chicken breast, fried, coated, from raw' }),
      base({ sourceId: 'w6', name: 'Einkorn, grain, dry, raw' }),
      base({ sourceId: 'w7', name: 'Broccoli, raw' }),
      base({ source: 'swiss', sourceId: 'w8', name: 'Broccoli, raw', license: 'FSVO', attribution: 'FSVO' }),
      base({ sourceId: 'w9', name: 'Egg, white, raw, fresh' }),
    ])
    const names = async (q: string) => (await call(search, 'GET', `/api/v1/foods?q=${encodeURIComponent(q)}`, { cookie: alice.cookie })).json.items.map((f: { name: string }) => f.name)
    expect((await names('salmon'))[0]).toBe('Fish, salmon, Atlantic, farmed, raw')
    expect((await names('butter'))[0]).toBe('Butter, salted')
    expect((await names('chicken breast'))[0]).toBe('Chicken, breast, skinless, raw')
    expect((await names('Hähnchenbrust'))[0]).toBe('Chicken, breast, skinless, raw')
    expect((await names('broccoli')).filter((n: string) => n === 'Broccoli, raw')).toHaveLength(1)
  })
  it('paginates', async () => {
    const p1 = await call(search, 'GET', '/api/v1/foods?pageSize=2', { cookie: alice.cookie })
    expect(p1.json.items).toHaveLength(2)
    expect(p1.json.hasMore).toBe(true)
    const p2 = await call(search, 'GET', '/api/v1/foods?pageSize=2&page=2', { cookie: alice.cookie })
    expect(p2.json.items.length).toBeGreaterThan(0)
    expect(p2.json.items[0].id).not.toBe(p1.json.items[0].id)
  })
  it('remembers recent searches per user', async () => {
    expect((await call(recent, 'GET', '/x', { cookie: alice.cookie })).json.items).toContain('oats')
    expect((await call(recent, 'GET', '/x', { cookie: bob.cookie })).json.items).toEqual([])
  })
  it('requires sign-in', async () => {
    expect((await call(search, 'GET', '/api/v1/foods?q=oats')).status).toBe(401)
  })
})

describe('known zeros (B6)', () => {
  it('stores a derived 0 g carbohydrate for plain USDA meat, nothing else', async () => {
    await upsertFoods(h.db, [
      base({ sourceId: 'm1', name: 'Chicken, thigh, raw', category: 'Poultry Products', nutrients: { energy: 120, protein: 19, fat: 4.5 } }),
      base({ sourceId: 'm2', name: 'Sausage, pork', category: 'Sausages and Luncheon Meats', nutrients: { energy: 300, protein: 12 } }),
      base({ source: 'off', sourceId: 'm3', name: 'Chicken nuggets', category: 'Poultry Products', nutrients: { energy: 250, protein: 14 } }),
    ])
    const rows = await h.db.select().from(foods).where(inArray(foods.sourceId, ['m1', 'm2', 'm3']))
    const by = Object.fromEntries(rows.map((r) => [r.sourceId, r]))
    expect(by.m1.nutrients.carbohydrate).toBe(0)
    expect(by.m1.nutrientFlags.carbohydrate).toBe('derived')
    expect(by.m2.nutrients.carbohydrate).toBeUndefined()
    expect(by.m3.nutrients.carbohydrate).toBeUndefined()
  })
  // a drizzle migration: PostgreSQL only
  it.skipIf(testDbms === 'mariadb')('migration 0008 fills the same zeros into rows imported before, and only adds', async () => {
    // a row as an older import stored it: straight into the table, past the import rule
    await h.db.insert(foods).values({ source: 'usda', sourceId: 'old1', name: 'Beef, round, raw', category: 'Beef Products', basisUnit: 'g', nutrients: { energy: 140, protein: 22 }, license: 'CC0-1.0', attribution: 'USDA', searchText: 'beef round raw' })
    await h.db.insert(foods).values({ source: 'usda', sourceId: 'old2', name: 'Beef jerky', category: 'Beef Products', basisUnit: 'g', nutrients: { energy: 410, protein: 33, carbohydrate: 11 }, license: 'CC0-1.0', attribution: 'USDA', searchText: 'beef jerky' })
    const migration = readFileSync(new URL('../../db/legacy-drizzle/0008_meat_carbs.sql', import.meta.url), 'utf8')
    await h.db.execute(sql.raw(migration))
    const rows = await h.db.select().from(foods).where(inArray(foods.sourceId, ['old1', 'old2']))
    const by = Object.fromEntries(rows.map((r) => [r.sourceId, r]))
    expect(by.old1.nutrients).toEqual({ energy: 140, protein: 22, carbohydrate: 0 })
    expect(by.old2.nutrients).toEqual({ energy: 410, protein: 33, carbohydrate: 11 })
    expect(by.old2.nutrientFlags.carbohydrate).toBeUndefined()
  })
})

describe('import idempotency', () => {
  it('rerunning an import updates instead of duplicating', async () => {
    const f = base({ sourceId: '500', name: 'Lentils', nutrients: { energy: 352 } })
    const [a] = await upsertFoods(h.db, [f])
    const [b] = await upsertFoods(h.db, [{ ...f, nutrients: { energy: 353 } }, { ...f, nutrients: { energy: 354 } }])
    expect(b.id).toBe(a.id)
    const r = await call(getFood, 'GET', '/x', { cookie: alice.cookie, params: { id: a.id } })
    expect(r.json.food.nutrients.energy).toBe(354)
  })
  it('a re-import without energy keeps the numbers a record already has (#89), other fields still update', async () => {
    const f = base({ source: 'off', sourceId: '8410297012150', name: 'Leche semidesnatada', nutrients: { energy: 46, protein: 3.1, calcium: 120 } })
    const [a] = await upsertFoods(h.db, [f])
    await upsertFoods(h.db, [{ ...f, name: 'Leche semidesnatada Asturiana', nutrients: { calcium: 120 }, qualityFlags: ['x'] }])
    const r = await call(getFood, 'GET', '/x', { cookie: alice.cookie, params: { id: a.id } })
    expect(r.json.food.nutrients).toMatchObject({ energy: 46, protein: 3.1 })
    expect(r.json.food.name).toBe('Leche semidesnatada Asturiana')
    await upsertFoods(h.db, [{ ...f, nutrients: { energy: 47 } }])
    const r2 = await call(getFood, 'GET', '/x', { cookie: alice.cookie, params: { id: a.id } })
    expect(r2.json.food.nutrients).toEqual({ energy: 47 }) // with energy, the new record wins whole
  })
  it('drops NUL characters instead of stopping the import (#83)', async () => {
    const f = base({ source: 'off', sourceId: 'nul-1', name: 'Pan\u0000 integral', ingredientsText: 'harina\u0000', names: { es: 'Pan\u0000' }, nutrients: { energy: 250 } })
    const [a] = await upsertFoods(h.db, [f])
    const r = await call(getFood, 'GET', '/x', { cookie: alice.cookie, params: { id: a.id } })
    expect(r.json.food.name).toBe('Pan integral')
  })
})

describe('barcode lookup', () => {
  it('rejects invalid codes', async () => {
    const r = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '1234567890123' } })
    expect(r.status).toBe(400)
  })

  it('falls back to Open Food Facts, stores the product, then answers locally', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(nutella), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const r = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '3017620422003' } })
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({ status: 'found', origin: 'provider', provider: 'Open Food Facts' })
    expect(r.json.food.name).toBe('Nutella')
    expect(r.json.food.license).toBe('ODbL-1.0')
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/v2/product/3017620422003.json')
    const again = await call(barcode, 'GET', '/x', { cookie: bob.cookie, params: { code: '3017620422003' } })
    expect(again.json.origin).toBe('local')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('caches a clean miss so repeated scans do not hit the API', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 0, status_verbose: 'product not found' }), { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const a = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '4006381333931' } })
    expect(a.status).toBe(404)
    expect(a.json.status).toBe('not_found')
    await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '4006381333931' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not cache provider failures and reports them', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const a = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '96385074' } })
    expect(a.status).toBe(404)
    expect(a.json.providerErrors[0]).toMatch(/unreachable/)
    const ok = vi.fn(async () => new Response(JSON.stringify({ status: 1, product: { ...nutella.product, code: '96385074', product_name: 'Mini' } })))
    vi.stubGlobal('fetch', ok)
    const b = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '96385074' } })
    expect(b.json.status).toBe('found')
  })

  it('reports timeouts', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))))
    process.env.OFF_TIMEOUT_MS = '600'
    const { resetConfig } = await import('@/server/config')
    resetConfig()
    const r = await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '0036000291452' } })
    expect(r.json.providerErrors[0]).toMatch(/did not answer in time/)
    delete process.env.OFF_TIMEOUT_MS
    resetConfig()
  })

  it('shares one request between duplicate concurrent scans', async () => {
    let resolve!: (r: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (resolve = r)))
    vi.stubGlobal('fetch', fetchMock)
    const p1 = call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '5449000000996' } })
    const p2 = call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '5449000000996' } })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    resolve(new Response(readFileSync(new URL('../fixtures/off-5449000000996.json', import.meta.url))))
    const [a, b] = await Promise.all([p1, p2])
    expect(a.json.status).toBe('found')
    expect(b.json.status).toBe('found')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('contributions and moderation', () => {
  it('a contribution is visible to its author only until approved', async () => {
    const r = await call(contribute, 'POST', '/x', {
      cookie: alice.cookie,
      body: { name: 'Hüttenkäse Nature', brand: 'Alpenhof', barcode: '7610000000004', basisUnit: 'g', nutrients: { energy: 98, protein: 12, fat: 4.3 }, servings: [{ label: '1 cup', quantity: 200, unit: 'g' }] },
    })
    expect(r.status).toBe(201)
    expect(r.json.food.status).toBe('pending')
    const id = r.json.food.id
    expect((await call(getFood, 'GET', '/x', { cookie: alice.cookie, params: { id } })).status).toBe(200)
    expect((await call(getFood, 'GET', '/x', { cookie: bob.cookie, params: { id } })).status).toBe(404)
    // Alice can log it by barcode right away; Bob cannot see it yet
    expect((await call(barcode, 'GET', '/x', { cookie: alice.cookie, params: { code: '7610000000004' } })).json.origin).toBe('local')

    expect((await call(pending, 'GET', '/x', { cookie: alice.cookie })).status).toBe(403)
    const list = await call(pending, 'GET', '/x', { cookie: admin.cookie })
    expect(list.json.items.map((f: { id: string }) => f.id)).toContain(id)
    await call(review, 'POST', '/x', { cookie: admin.cookie, params: { id }, body: { decision: 'approve' } })
    expect((await call(getFood, 'GET', '/x', { cookie: bob.cookie, params: { id } })).status).toBe(200)
  })
  it('refuses a duplicate barcode, a bad barcode and missing energy', async () => {
    const dup = await call(contribute, 'POST', '/x', { cookie: bob.cookie, body: { name: 'Copy', barcode: '3017620422003', basisUnit: 'g', nutrients: { energy: 1 } } })
    expect(dup.status).toBe(409)
    expect(dup.json.error.details.foodId).toBeTruthy()
    expect((await call(contribute, 'POST', '/x', { cookie: bob.cookie, body: { name: 'Bad', barcode: '123', basisUnit: 'g', nutrients: { energy: 1 } } })).status).toBe(400)
    expect((await call(contribute, 'POST', '/x', { cookie: bob.cookie, body: { name: 'No kcal', basisUnit: 'g', nutrients: { protein: 1 } } })).status).toBe(400)
  })
})

describe('duplicate detection', () => {
  it('matches the same barcode across sources but not merely similar names', async () => {
    const off = normalizeOffProduct({ ...nutella.product, code: '8000500310427', product_name: 'Nutella B-ready' })!
    const [a] = await upsertFoods(h.db, [off])
    const [b] = await upsertFoods(h.db, [base({ source: 'usda', sourceId: '9001', name: 'Hazelnut spread', barcode: '8000500310427', barcodeAliases: ['8000500310427'] })])
    await upsertFoods(h.db, [base({ source: 'usda', sourceId: '9002', name: 'Nutella B-ready snack', nutrients: { energy: 100 } })])
    const r = await call(duplicates, 'GET', '/x', { cookie: alice.cookie, params: { id: a.id } })
    const ids = r.json.candidates.map((c: { id: string }) => c.id)
    expect(ids).toContain(b.id)
    expect(ids).toHaveLength(1)
  })
})

describe('searching in other languages', () => {
  const searchNames = async (q: string, locale = 'zh-Hans', pageSize = 10) =>
    (await searchFoods(h.db, alice.id, { q, page: 1, pageSize, complete: false } as SearchInput, locale)).items.map((f) => f.name)
  it('French, Italian, Spanish and Portuguese words find the English record', async () => {
    const names = async (q: string) => (await call(search, 'GET', `/api/v1/foods?q=${encodeURIComponent(q)}`, { cookie: alice.cookie })).json.items.map((f: { name: string }) => f.name)
    for (const q of ['poulet', 'petto di pollo', 'pechuga de pollo', 'peito de frango']) expect(await names(q), q).toContain('Chicken, breast, skinless, raw')
    for (const q of ['flocons d’avoine', 'fiocchi di avena', 'copos de avena', 'flocos de aveia']) expect(await names(q), q).toContain('Oats, rolled')
  })
  it('Vietnamese words find the English record, but only in a Vietnamese search', async () => {
    expect(await searchNames('ức gà', 'vi')).toContain('Chicken, breast, skinless, raw')
    expect(await searchNames('uc ga', 'vi')).toContain('Chicken, breast, skinless, raw')
    // the Vietnamese words only apply to Vietnamese searches: an English "bun" stays a bun
    expect(englishFor('bun', 'vi')).toContain('rice noodles')
    expect(englishFor('bun', 'en')).toEqual([])
    expect(englishFor('bun')).toEqual([])
  })
  it('"thịt gà" finds chicken without asking for the word meat, and "thịt" alone still searches', async () => {
    expect(await searchNames('thịt gà', 'vi')).toContain('Chicken, breast, skinless, raw')
    expect(vietnameseTokens(['thit'])).toEqual(['thit'])
    expect(vietnameseTokens(['thit', 'ga'])).toEqual(['ga'])
  })
  it('folds đ to d, so "đậu" and "dau" find the same record', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'vi-dau', name: 'Đậu phụ chiên', nutrients: { energy: 270 } })])
    expect(await searchNames('đậu phụ', 'vi', 5)).toContain('Đậu phụ chiên')
    expect(await searchNames('dau phu', 'vi', 5)).toContain('Đậu phụ chiên')
  })
  it.skipIf(testDbms === 'mariadb')('migration 0018 (changeset 0002, PostgreSQL) repairs a record stored with the old key, without reimporting it', async () => {
    const find = async (q: string) => (await searchFoods(h.db, alice.id, { q, page: 1, pageSize: 5, complete: false } as SearchInput, 'vi')).items.map((f) => f.name)
    // stored before the fold: the old key dropped đ ("đậu" -> " au"), and the name is decomposed (NFD)
    await upsertFoods(h.db, [base({ sourceId: 'vi-legacy', name: 'Đậu hũ non Đồng Nai'.normalize('NFD'), nutrients: { energy: 60 } })])
    await h.db.update(foods).set({ searchText: 'au hu non ong nai' }).where(inArray(foods.sourceId, ['vi-legacy']))
    await runMigration(h.db, '0002-search-text-fold-d/search_text_fold_d.postgresql.sql')
    expect(await find('dau hu non')).toContain('Đậu hũ non Đồng Nai'.normalize('NFD'))
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['vi-legacy']))
    expect(row.s.startsWith('dau hu non dong nai ')).toBe(true) // folded first, so the 2,000 cap trims the old key
  })
  it('Chinese words find the Chinese record and the English one', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-jixiong', name: '鸡胸肉', nutrients: { energy: 133 } })])
    expect(await searchNames('鸡胸肉')).toContain('鸡胸肉')
    expect(await searchNames('鸡胸')).toContain('鸡胸肉')
    // the Chinese words also reach the English catalogue, the way the other languages do
    expect(await searchNames('鸡肉')).toContain('Chicken, breast, skinless, raw')
  })
  it('Chinese extension B+ characters are searchable', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-ext-b', name: '𠮷野家', nutrients: { energy: 200 } })])
    expect(await searchNames('𠮷野家')).toContain('𠮷野家')
    expect(await searchNames('𠮷')).toContain('𠮷野家')
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 repairs a Chinese record stored with the old empty key, without reimporting it', async () => {
    const names = async (q: string) => (await searchFoods(h.db, alice.id, { q, page: 1, pageSize: 5, complete: false } as SearchInput, 'zh-Hans')).items.map((f) => f.name)
    // stored before the fix: every Han character was punctuation to the key, so the row had no key at all
    await upsertFoods(h.db, [base({ sourceId: 'zh-legacy', name: '糙米饭', nutrients: { energy: 110 } })])
    await h.db.update(foods).set({ searchText: '' }).where(inArray(foods.sourceId, ['zh-legacy']))
    expect(await names('糙米')).not.toContain('糙米饭')
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    expect(await names('糙米')).toContain('糙米饭')
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-legacy']))
    expect(row.s.startsWith('糙米饭')).toBe(true) // in front, so the 2,000 cap trims the old key
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 folds the Latin part like searchKey, accents and all', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-umlaut', name: 'Müsli 燕麦', nutrients: { energy: 380 } })])
    await h.db.update(foods).set({ searchText: '' }).where(inArray(foods.sourceId, ['zh-umlaut']))
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-umlaut']))
    expect(row.s.startsWith('musli 燕麦')).toBe(true)
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 leaves a row that already carries Han in its key alone', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-new', name: '燕麦片', nutrients: { energy: 380 } })])
    const [before] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-new']))
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    const [after] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-new']))
    expect(after.s).toBe(before.s)
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 does not duplicate a key that is already inside the new one', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-dup', name: 'Green Tea', names: { 'zh-Hans': '绿茶' }, nutrients: { energy: 0 } })])
    await h.db.update(foods).set({ searchText: 'green tea' }).where(inArray(foods.sourceId, ['zh-dup']))
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-dup']))
    expect(row.s).toBe('green tea 绿茶')
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 keeps an old alias the new key does not contain', async () => {
    await upsertFoods(h.db, [base({ sourceId: 'zh-extra', name: 'Pork floss', names: { 'zh-Hans': '猪肉松' }, nutrients: { energy: 400 } })])
    await h.db.update(foods).set({ searchText: 'pork floss extra' }).where(inArray(foods.sourceId, ['zh-extra']))
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['zh-extra']))
    expect(row.s).toBe('pork floss 猪肉松 pork floss extra')
  })
  it('Traditional Chinese (Taiwan) words find the English record and a Chinese label name', async () => {
    const names = async (q: string) => (await searchFoods(h.db, alice.id, { q, page: 1, pageSize: 10, complete: false } as SearchInput, 'zh-Hant')).items.map((f) => f.name)
    await upsertFoods(h.db, [base({ source: 'off', sourceId: '4710000000001', name: 'Oat flakes', names: { 'zh-Hans': '即食燕麥片', 'zh-Hant': '即食燕麥片' }, nutrients: { energy: 380 }, license: 'ODbL-1.0', attribution: 'OFF' })])
    expect(await names('雞胸肉')).toContain('Chicken, breast, skinless, raw')
    expect(await names('燕麥')).toEqual(expect.arrayContaining(['Oat flakes', 'Oats, rolled']))
    expect(await names('即食燕麥')).toContain('Oat flakes')
    // the same label name under both Chinese languages is in the key once
    const [row] = await h.db.select({ s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['4710000000001']))
    expect(row.s).toBe('oat flakes 即食燕麥片')
  })
  it.skipIf(testDbms === 'mariadb')('migration 0019 repairs records named in Traditional characters, and leaves a key without Han alone', async () => {
    const find = async (q: string) => (await searchFoods(h.db, alice.id, { q, page: 1, pageSize: 5, complete: false } as SearchInput, 'zh-Hant')).items.map((f) => f.sourceId)
    await upsertFoods(h.db, [base({ sourceId: 'tw-names', name: 'Pork floss', names: { 'zh-Hant': '豬肉鬆' }, nutrients: { energy: 400 } })])
    await upsertFoods(h.db, [base({ sourceId: 'tw-only', name: '鹹酥雞', nutrients: { energy: 300 } })])
    await upsertFoods(h.db, [base({ sourceId: 'tw-latin', name: 'Đậu phụ', nutrients: { energy: 80 } })])
    await h.db.update(foods).set({ searchText: 'pork floss' }).where(inArray(foods.sourceId, ['tw-names']))
    await h.db.update(foods).set({ searchText: '' }).where(inArray(foods.sourceId, ['tw-only']))
    await h.db.update(foods).set({ searchText: 'dau phu' }).where(inArray(foods.sourceId, ['tw-latin']))
    expect(await find('鹹酥雞')).not.toContain('tw-only')
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    expect(await find('肉鬆')).toContain('tw-names')
    expect(await find('鹹酥雞')).toContain('tw-only')
    const rows = await h.db.select({ id: foods.sourceId, s: foods.searchText }).from(foods).where(inArray(foods.sourceId, ['tw-names', 'tw-only', 'tw-latin']))
    const by = Object.fromEntries(rows.map((r) => [r.id, r.s]))
    expect(by['tw-names']).toBe('pork floss 豬肉鬆')
    expect(by['tw-only']).toBe('鹹酥雞')
    expect(by['tw-latin']).toBe('dau phu')
  })
})
