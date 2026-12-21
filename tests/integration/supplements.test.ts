import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { supplements } from '@/db/schema'
import { call, freshDb, runMigration, signUp, testDbms } from '../helpers'
import { GET as search, POST as create } from '@/app/api/v1/supplements/route'
import { DELETE as delSupp, GET as getSupp, PUT as putSupp } from '@/app/api/v1/supplements/[id]/route'
import { GET as byBarcode } from '@/app/api/v1/supplements/barcode/[code]/route'
import { GET as stack, POST as addStack } from '@/app/api/v1/stack/route'
import { PATCH as patchStack } from '@/app/api/v1/stack/[id]/route'
import { GET as intakes, POST as logIntake } from '@/app/api/v1/intakes/route'
import { DELETE as delIntake } from '@/app/api/v1/intakes/[id]/route'
import { GET as ringsRoute } from '@/app/api/v1/analytics/rings/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { normalizeDsldLabel } from '@/modules/sources/dsld'
import { upsertFoods } from '@/modules/foods/service'
import { upsertSupplements } from '@/modules/supplements/service'

const label = (id: string) => normalizeDsldLabel(JSON.parse(readFileSync(new URL(`../../seed/dsld/${id}.json`, import.meta.url), 'utf8')))!

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
let wheyId: string, d3Id: string, mgCatalogId: string

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
  ;[wheyId, d3Id, mgCatalogId] = await upsertSupplements(h.db, [label('258811'), label('62813'), label('204235')])
})
afterAll(() => h.close())

const D = '2026-10-06' // a Tuesday

describe('catalogue', () => {
  it('searches the catalogue and finds by barcode', async () => {
    const r = await call(search, 'GET', '/api/v1/supplements?q=whey', { cookie: alice.cookie })
    expect(r.json.items[0].id).toBe(wheyId)
    expect(r.json.items[0].ingredients.find((i: { name: string }) => i.name === 'Protein').elementalAmount).toBe(20)
    const mg = await call(getSupp, 'GET', '/x', { cookie: alice.cookie, params: { id: mgCatalogId } })
    const b = await call(byBarcode, 'GET', '/x', { cookie: alice.cookie, params: { code: mg.json.supplement.barcode } })
    expect(b.json.supplement.id).toBe(mgCatalogId)
  })
  it('converts vitamin D IU (the one form-independent IU) and marks it calculated', async () => {
    const r = await call(getSupp, 'GET', '/x', { cookie: alice.cookie, params: { id: d3Id } })
    const d = r.json.supplement.ingredients.find((i: { nutrientCode: string }) => i.nutrientCode === 'vitamin_d')
    expect(d.amount).toBe(2000)
    expect(d.unit).toBe('IU')
    expect(d.elementalAmount).toBe(50)
    expect(d.elementalSource).toBe('calculated')
  })
  it('catalogue records are read-only', async () => {
    const r = await call(putSupp, 'PUT', '/x', { cookie: alice.cookie, params: { id: wheyId }, body: { name: 'x', category: 'other', form: 'other', servingQuantity: 1, servingUnit: 'g', ingredients: [] } })
    expect(r.status).toBe(403)
  })
})

describe("a user's own product: compound weight vs elemental amount", () => {
  let mgId: string
  it('creates a product declared as compound weight and calculates elemental magnesium', async () => {
    const r = await call(create, 'POST', '/x', {
      cookie: alice.cookie,
      body: {
        brand: 'Burgerstein', name: 'Magnesium citrate powder', category: 'mineral', form: 'powder', servingQuantity: 3, servingUnit: 'g',
        ingredients: [
          { name: 'Magnesium citrate', amount: 1000, unit: 'mg', amountBasis: 'compound', compoundId: 'magnesium_citrate' },
          { name: 'Vitamin B6', amount: 1.4, unit: 'mg', amountBasis: 'nutrient', nutrientCode: 'vitamin_b6' },
          { name: 'Mystery herb', amount: 50, unit: 'mg', amountBasis: 'ingredient' },
        ],
      },
    })
    expect(r.status).toBe(201)
    mgId = r.json.supplement.id
    const mg = r.json.supplement.ingredients[0]
    expect(mg.nutrientCode).toBe('magnesium')
    expect(mg.elementalAmount).toBeCloseTo(161.6, 0)
    expect(mg.elementalSource).toBe('calculated')
    expect(mg.form).toMatch(/trimagnesium dicitrate/)
  })
  it('is private', async () => {
    expect((await call(getSupp, 'GET', '/x', { cookie: bob.cookie, params: { id: mgId } })).status).toBe(404)
    expect((await call(delSupp, 'DELETE', '/x', { cookie: bob.cookie, params: { id: mgId } })).status).toBe(404)
    const s = await call(search, 'GET', '/api/v1/supplements?q=magnesium', { cookie: bob.cookie })
    expect(s.json.items.map((i: { id: string }) => i.id)).not.toContain(mgId)
  })
  it('logs an intake whose contribution uses the elemental amount', async () => {
    const r = await call(logIntake, 'POST', '/x', { cookie: alice.cookie, body: { supplementId: mgId, servings: 2, date: D } })
    expect(r.status).toBe(201)
    expect(r.json.intake.nutrients.magnesium).toBeCloseTo(323, 0)
    expect(r.json.intake.nutrientFlags.magnesium).toBe('calculated')
    expect(r.json.intake.nutrients.vitamin_b6).toBeCloseTo(2.8)
    expect(Object.keys(r.json.intake.nutrients)).toHaveLength(2) // the herb contributes nothing
    expect(r.json.intake.snapshot.ingredients).toHaveLength(3)
  })
})

describe('stack, schedule and intake history', () => {
  let stackId: string
  it('schedules a supplement and tracks which doses are taken', async () => {
    const a = await call(addStack, 'POST', '/x', { cookie: alice.cookie, body: { supplementId: d3Id, schedule: { times: ['08:00', '20:00'], days: [], servings: 1 }, favourite: true } })
    expect(a.status).toBe(201)
    stackId = a.json.item.id
    await call(logIntake, 'POST', '/x', { cookie: alice.cookie, body: { supplementId: d3Id, servings: 1, date: D, scheduledTime: '08:00' } })
    const s = await call(stack, 'GET', `/api/v1/stack?date=${D}`, { cookie: alice.cookie })
    const item = s.json.items.find((i: { id: string }) => i.id === stackId)
    expect(item.today.doses).toEqual([{ time: '08:00', servings: 1, taken: true }, { time: '20:00', servings: 1, taken: false }])
    const again = await call(logIntake, 'POST', '/x', { cookie: alice.cookie, body: { supplementId: d3Id, servings: 1, date: D, scheduledTime: '08:00' } })
    expect(again.status).toBe(409)
  })
  it('respects weekdays', async () => {
    await call(patchStack, 'PATCH', '/x', { cookie: alice.cookie, params: { id: stackId }, body: { schedule: { times: ['08:00'], days: [1], servings: 1 } } })
    const tue = await call(stack, 'GET', `/api/v1/stack?date=${D}`, { cookie: alice.cookie })
    expect(tue.json.items.find((i: { id: string }) => i.id === stackId).today.doses).toEqual([])
    const mon = await call(stack, 'GET', '/api/v1/stack?date=2026-10-05', { cookie: alice.cookie })
    expect(mon.json.items.find((i: { id: string }) => i.id === stackId).today.doses).toHaveLength(1)
  })
  it('lists history and isolates users', async () => {
    const r = await call(intakes, 'GET', `/api/v1/intakes?from=${D}&to=${D}`, { cookie: alice.cookie })
    expect(r.json.items.length).toBe(2)
    expect((await call(intakes, 'GET', `/api/v1/intakes?from=${D}&to=${D}`, { cookie: bob.cookie })).json.items).toEqual([])
    expect((await call(delIntake, 'DELETE', '/x', { cookie: bob.cookie, params: { id: r.json.items[0].id } })).status).toBe(404)
    expect((await call(patchStack, 'PATCH', '/x', { cookie: bob.cookie, params: { id: stackId }, body: { active: false } })).status).toBe(404)
  })
  it('repeating a past intake logs the same dose on a new day at the top of history', async () => {
    const prevDate = '2026-10-08'
    const newDate = '2026-10-09'
    const first = await call(logIntake, 'POST', '/x', {
      cookie: alice.cookie,
      body: { supplementId: wheyId, servings: 1.5, date: prevDate, takenAt: '2026-10-08T18:20:00Z', countsTowardTotals: false },
    })
    expect(first.status).toBe(201)
    const repeated = await call(logIntake, 'POST', '/x', {
      cookie: alice.cookie,
      body: {
        supplementId: first.json.intake.supplementId,
        servings: first.json.intake.servings,
        date: newDate,
        scheduledTime: null,
        countsTowardTotals: first.json.intake.countsTowardTotals,
      },
    })
    expect(repeated.status).toBe(201)
    const hist = await call(intakes, 'GET', `/api/v1/intakes?from=${prevDate}&to=${newDate}`, { cookie: alice.cookie })
    expect(hist.json.items).toHaveLength(2)
    expect(hist.json.items[0].id).toBe(repeated.json.intake.id)
    expect(hist.json.items[0].date).toBe(newDate)
    expect(hist.json.items[0].servings).toBe(1.5)
    expect(hist.json.items[0].countsTowardTotals).toBe(false)
    expect(new Date(hist.json.items[0].takenAt).getTime()).toBeGreaterThan(new Date(first.json.intake.takenAt).getTime())
  })
  it('feeds the supplements ring: doses taken against doses due, from the day it joined the stack', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    await call(addStack, 'POST', '/x', { cookie: bob.cookie, body: { supplementId: d3Id, schedule: { times: ['08:00', '20:00'], days: [], servings: 1 } } })
    await call(logIntake, 'POST', '/x', { cookie: bob.cookie, body: { supplementId: d3Id, servings: 1, date: today, scheduledTime: '08:00' } })
    const r = await call(ringsRoute, 'GET', `/api/v1/analytics/rings?from=${yesterday}&to=${today}`, { cookie: bob.cookie })
    const [y, t] = r.json.days
    expect(y.targets.supplements).toBeUndefined()
    expect(t).toMatchObject({ values: { supplements: 1 }, targets: { supplements: 2 } })
  })
})

describe('supplements in daily totals', () => {
  it('adds supplement nutrients to the combined total, not to food totals', async () => {
    await call(logIntake, 'POST', '/x', { cookie: bob.cookie, body: { supplementId: wheyId, servings: 1, date: D } })
    const d = await call(day, 'GET', '/x', { cookie: bob.cookie, params: { date: D } })
    expect(d.json.totals.food.totals.protein).toBeUndefined()
    expect(d.json.totals.supplements.totals.protein).toBe(20)
    expect(d.json.totals.combined.totals.protein).toBe(20)
    expect(d.json.totals.combined.totals.energy).toBe(90)
  })
  it('an intake marked as not counting stays out of the totals', async () => {
    await call(logIntake, 'POST', '/x', { cookie: bob.cookie, body: { supplementId: wheyId, servings: 1, date: '2026-10-07', countsTowardTotals: false } })
    const d = await call(day, 'GET', '/x', { cookie: bob.cookie, params: { date: '2026-10-07' } })
    expect(d.json.totals.combined.totals.protein).toBeUndefined()
    expect(d.json.supplementIntakes).toHaveLength(1)
  })
  it('warns when the same product is logged as food and as a supplement', async () => {
    const whey = await call(getSupp, 'GET', '/x', { cookie: bob.cookie, params: { id: wheyId } })
    const barcode = whey.json.supplement.barcode
    const [f] = await upsertFoods(h.db, [{
      source: 'off', sourceId: barcode, name: 'Whey isolate', brand: 'Biochem', category: null, barcode, barcodeAliases: [barcode], basisUnit: 'g',
      nutrients: { energy: 340, protein: 76 }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
      ingredientsText: null, imageUrl: null, imageLicense: null, license: 'ODbL-1.0', attribution: 'OFF', sourceUrl: null, language: null, qualityFlags: [], sourceUpdatedAt: null,
    }])
    await call(addEntry, 'POST', '/x', { cookie: bob.cookie, body: { date: D, mealSlot: 'snacks', foodId: f.id, amount: 26, unit: 'g' } })
    const d = await call(day, 'GET', '/x', { cookie: bob.cookie, params: { date: D } })
    expect(d.json.possibleDoubleCount).toHaveLength(1)
  })
})

describe('dose reminders', () => {
  it('the reminder pass finds opted-in users and their open doses without a device to send to', async () => {
    const { PATCH: patchMe } = await import('@/app/api/v1/me/route')
    const { supplementTick } = await import('@/modules/push/service')
    const carol = await signUp('carol')
    await call(patchMe, 'PATCH', '/x', { cookie: carol.cookie, body: { settings: { supplementReminders: true, timezone: 'UTC' } } })
    await call(addStack, 'POST', '/x', { cookie: carol.cookie, body: { supplementId: d3Id, schedule: { times: ['08:00'], days: [], servings: 1 } } })
    // 08:03 UTC: the 08:00 dose is due, but carol has no device, so nothing goes out
    expect(await supplementTick(h.db, new Date('2026-05-04T08:03:00Z'))).toBe(0)
    // the reminder is claimed in the database, so a restart cannot send it a second time
    const { idempotencyKeys } = await import('@/db/schema')
    const claims = await h.db.select().from(idempotencyKeys)
    expect(claims.filter((c) => c.key === 'push:supp:2026-05-04:08:00')).toHaveLength(1)
    await supplementTick(h.db, new Date('2026-05-04T08:05:00Z'))
    expect((await h.db.select().from(idempotencyKeys)).filter((c) => c.key.startsWith('push:supp:'))).toHaveLength(1)
  })
})

describe('search keys of supplements stored before the đ fold', () => {
  // the repair changeset is PostgreSQL only (db/changelog/0002-search-text-fold-d)
  it.skipIf(testDbms === 'mariadb')('migration 0018 repairs them, so "dau ca" finds "Dầu cá"', async () => {
    await h.db.update(supplements).set({ name: 'Dầu cá Omega 3', searchText: 'au ca omega 3' }).where(eq(supplements.id, wheyId))
    await runMigration(h.db, '0002-search-text-fold-d/search_text_fold_d.postgresql.sql')
    const r = await call(search, 'GET', '/api/v1/supplements?q=dau%20ca', { cookie: alice.cookie })
    expect(r.json.items.map((x: { id: string }) => x.id)).toContain(wheyId)
  })
})

describe('search keys of supplements stored before Han characters were kept', () => {
  it.skipIf(testDbms === 'mariadb')('migration 0019 repairs them, folding the Latin part the same way', async () => {
    await h.db.update(supplements).set({ name: '鱼油 Omega 3 Müsli', searchText: 'omega 3' }).where(eq(supplements.id, wheyId))
    await runMigration(h.db, '0005-search-text-han/search_text_han.postgresql.sql')
    const r = await call(search, 'GET', `/api/v1/supplements?q=${encodeURIComponent('鱼油')}`, { cookie: alice.cookie })
    expect(r.json.items.map((x: { id: string }) => x.id)).toContain(wheyId)
    const [row] = await h.db.select({ s: supplements.searchText }).from(supplements).where(eq(supplements.id, wheyId))
    expect(row.s).toBe('鱼油 omega 3 musli biochem')
  })
})
