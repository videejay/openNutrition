import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { call, freshDb, signUp } from '../helpers'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as add } from '@/app/api/v1/diary/entries/route'
import { DELETE as del, PATCH as patch } from '@/app/api/v1/diary/entries/[id]/route'
import { POST as dup } from '@/app/api/v1/diary/entries/[id]/duplicate/route'
import { POST as copy } from '@/app/api/v1/diary/copy/route'
import { GET as recent } from '@/app/api/v1/foods/recent/route'
import { GET as favs } from '@/app/api/v1/favourites/route'
import { DELETE as unfav, PUT as fav } from '@/app/api/v1/favourites/[foodId]/route'
import { GET as recipes, POST as createRecipe } from '@/app/api/v1/recipes/route'
import { DELETE as delRecipe, GET as getRecipe, PUT as putRecipe } from '@/app/api/v1/recipes/[id]/route'
import { GET as savedMeals, POST as saveMeal } from '@/app/api/v1/saved-meals/route'
import { POST as logMeal } from '@/app/api/v1/saved-meals/[id]/log/route'
import { DELETE as delMeal } from '@/app/api/v1/saved-meals/[id]/route'
import { PATCH as patchMe } from '@/app/api/v1/me/route'
import { upsertFoods } from '@/modules/foods/service'
import { foods } from '@/db/schema'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>
let oats: string, milk: string, water: string

const food = (o: Partial<NormalizedFood>): NormalizedFood => ({
  source: 'usda', sourceId: '1', name: 'X', brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: {}, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null, ...o,
})

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
  const ids = await upsertFoods(h.db, [
    food({ sourceId: 'oats', name: 'Oats', nutrients: { energy: 379, protein: 13.2, carbohydrate: 67.7, fat: 6.5, fibre: 10.1 }, servings: [{ id: 'cup', label: '1 cup', quantity: 81, unit: 'g' }], defaultServingId: 'cup' }),
    food({ sourceId: 'milk', name: 'Milk', basisUnit: 'ml', density: 1.03, nutrients: { energy: 64, protein: 3.3, carbohydrate: 4.8, fat: 3.5 } }),
    food({ sourceId: 'water', name: 'Water', basisUnit: 'ml', nutrients: { energy: 0 } }),
  ])
  ;[oats, milk, water] = ids.map((i) => i.id)
})
afterAll(() => h.close())

const D = '2026-10-01'

describe('logging and totals', () => {
  let entryId: string
  it('logs a serving and scales nutrients', async () => {
    const r = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'breakfast', foodId: oats, amount: 1, unit: 'serving' } })
    expect(r.status).toBe(201)
    expect(r.json.entry.nutrients.energy).toBeCloseTo(379 * 0.81)
    expect(r.json.entry.equivalentQuantity).toBe(81)
    expect(r.json.entry.snapshot.license).toBe('CC0-1.0')
    entryId = r.json.entry.id
  })
  it('logs ml, custom quick entries and shows meal subtotals and day totals', async () => {
    await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'breakfast', foodId: milk, amount: 200, unit: 'ml' } })
    await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'lunch', custom: { name: 'Canteen pasta', nutrients: { energy: 650, protein: 25 } }, amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true } })
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    expect(d.status).toBe(200)
    const breakfast = d.json.meals.find((m: { id: string }) => m.id === 'breakfast')
    expect(breakfast.entries).toHaveLength(2)
    expect(breakfast.subtotal.totals.energy).toBeCloseTo(379 * 0.81 + 128)
    const t = d.json.totals.food
    expect(t.totals.energy).toBeCloseTo(379 * 0.81 + 128 + 650)
    // the custom entry knows no fat: fat is a lower bound with one missing entry
    expect(t.flags.fat).toBe('partial')
    expect(t.missing.fat).toBe(1)
    expect(t.totals.fibre).toBeCloseTo(10.1 * 0.81)
    expect(t.missing.fibre).toBe(2)
  })
  it('recomputes when the amount changes and keeps the original snapshot', async () => {
    // the catalogue record changes after logging (e.g. a re-import)
    await h.db.update(foods).set({ nutrients: { energy: 999 } }).where(eq(foods.id, oats))
    const r = await call(patch, 'PATCH', '/x', { cookie: alice.cookie, params: { id: entryId }, body: { amount: 2 } })
    expect(r.json.entry.nutrients.energy).toBeCloseTo(379 * 0.81 * 2)
    expect(r.json.entry.snapshot.nutrients.energy).toBe(379)
    // a new entry uses the current catalogue values
    const fresh = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'snacks', foodId: oats, amount: 100, unit: 'g' } })
    expect(fresh.json.entry.nutrients.energy).toBe(999)
    await call(del, 'DELETE', '/x', { cookie: alice.cookie, params: { id: fresh.json.entry.id } })
  })
  it('rejects impossible units and unknown meals', async () => {
    const r = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'breakfast', foodId: oats, amount: 100, unit: 'ml' } })
    expect(r.status).toBe(422)
    expect(r.json.error.code).toBe('needs_density')
    expect((await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: D, mealSlot: 'brunch', foodId: oats, amount: 1, unit: 'g' } })).status).toBe(400)
  })
  it('keeps a measured zero distinct from unknown', async () => {
    const r = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: '2026-10-05', mealSlot: 'snacks', foodId: water, amount: 500, unit: 'ml' } })
    expect(r.json.entry.nutrients).toEqual({ energy: 0 })
    await call(del, 'DELETE', '/x', { cookie: alice.cookie, params: { id: r.json.entry.id } })
  })
  it('duplicates, copies a meal and repeats a day', async () => {
    const d1 = await call(dup, 'POST', '/x', { cookie: alice.cookie, params: { id: entryId }, body: { mealSlot: 'snacks' } })
    expect(d1.json.entry.mealSlot).toBe('snacks')
    expect(d1.json.entry.sourceKind).toBe('copy')
    const meal = await call(copy, 'POST', '/x', { cookie: alice.cookie, body: { fromDate: D, fromMeal: 'breakfast', toDate: '2026-10-02', toMeal: 'breakfast' } })
    expect(meal.json.entries).toHaveLength(2)
    const whole = await call(copy, 'POST', '/x', { cookie: alice.cookie, body: { fromDate: D, toDate: '2026-10-03' } })
    expect(whole.json.entries).toHaveLength(4)
    const d3 = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-10-03' } })
    const d0 = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    expect(d3.json.totals.food.totals.energy).toBeCloseTo(d0.json.totals.food.totals.energy)
  })
  it('lists recent foods and favourites', async () => {
    const r = await call(recent, 'GET', '/x', { cookie: alice.cookie })
    expect(r.json.items.map((f: { id: string }) => f.id)).toEqual(expect.arrayContaining([oats, milk]))
    // each comes with the portion logged last, to repeat it in one tap
    const last = r.json.items.find((f: { id: string }) => f.id === oats).last
    expect(last).toMatchObject({ amount: expect.any(Number), unit: expect.any(String), mealSlot: expect.any(String) })
    await call(fav, 'PUT', '/x', { cookie: alice.cookie, params: { foodId: milk } })
    expect((await call(favs, 'GET', '/x', { cookie: alice.cookie })).json.items[0].id).toBe(milk)
    await call(unfav, 'DELETE', '/x', { cookie: alice.cookie, params: { foodId: milk } })
    expect((await call(favs, 'GET', '/x', { cookie: alice.cookie })).json.items).toEqual([])
  })
})

describe('recipes', () => {
  let recipeId: string
  it('calculates nutrition from ingredients', async () => {
    const r = await call(createRecipe, 'POST', '/x', {
      cookie: alice.cookie,
      body: { name: 'Overnight oats', servings: 2, ingredients: [{ foodId: oats, amount: 80, unit: 'g' }, { foodId: milk, amount: 300, unit: 'ml' }] },
    })
    expect(r.status).toBe(201)
    recipeId = r.json.recipe.id
    const n = r.json.recipe.nutrition
    // oats changed to 999 kcal/100 g in the catalogue above; the recipe snapshots what it sees now
    expect(n.total.energy).toBeCloseTo(999 * 0.8 + 64 * 3)
    expect(n.perServing.energy).toBeCloseTo(n.total.energy / 2)
    expect(n.rawWeightG).toBeCloseTo(80 + 309)
  })
  it('logs a recipe portion like a food', async () => {
    const e = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { date: '2026-10-04', mealSlot: 'breakfast', recipeId, amount: 1, unit: 'serving', sourceKind: 'recipe' } })
    expect(e.status).toBe(201)
    const r = await call(getRecipe, 'GET', '/x', { cookie: alice.cookie, params: { id: recipeId } })
    expect(e.json.entry.nutrients.energy).toBeCloseTo(r.json.recipe.nutrition.perServing.energy)
  })
  it('updates ingredients, lists and deletes', async () => {
    const u = await call(putRecipe, 'PUT', '/x', { cookie: alice.cookie, params: { id: recipeId }, body: { name: 'Oats bowl', servings: 1, cookedWeightG: 500, ingredients: [{ foodId: milk, amount: 250, unit: 'ml' }] } })
    expect(u.json.recipe.nutrition.total.energy).toBeCloseTo(160)
    expect(u.json.recipe.nutrition.weightG).toBe(500)
    expect((await call(recipes, 'GET', '/x', { cookie: alice.cookie })).json.items).toHaveLength(1)
    expect((await call(putRecipe, 'PUT', '/x', { cookie: alice.cookie, params: { id: recipeId }, body: { name: 'Bad', servings: 1, ingredients: [{ foodId: oats, amount: 1, unit: 'cup' }] } })).status).toBe(422)
  })
  it('is private to its owner', async () => {
    expect((await call(getRecipe, 'GET', '/x', { cookie: bob.cookie, params: { id: recipeId } })).status).toBe(404)
    expect((await call(delRecipe, 'DELETE', '/x', { cookie: bob.cookie, params: { id: recipeId } })).status).toBe(404)
    expect((await call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: D, mealSlot: 'lunch', recipeId, amount: 1, unit: 'serving' } })).status).toBe(404)
    expect((await call(delRecipe, 'DELETE', '/x', { cookie: alice.cookie, params: { id: recipeId } })).status).toBe(200)
  })
})

describe('saved meals', () => {
  it('saves a meal from entries and logs it again', async () => {
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    const ids = d.json.meals.find((m: { id: string }) => m.id === 'breakfast').entries.map((e: { id: string }) => e.id)
    const s = await call(saveMeal, 'POST', '/x', { cookie: alice.cookie, body: { name: 'Usual breakfast', entryIds: ids } })
    expect(s.status).toBe(201)
    const list = await call(savedMeals, 'GET', '/x', { cookie: alice.cookie })
    expect(list.json.items[0].totals.totals.energy).toBeGreaterThan(0)
    const l = await call(logMeal, 'POST', '/x', { cookie: alice.cookie, params: { id: s.json.meal.id }, body: { date: '2026-10-09', mealSlot: 'breakfast' } })
    expect(l.json.entries).toHaveLength(ids.length)
    expect((await call(logMeal, 'POST', '/x', { cookie: bob.cookie, params: { id: s.json.meal.id }, body: { date: '2026-10-09', mealSlot: 'breakfast' } })).status).toBe(404)
    expect((await call(saveMeal, 'POST', '/x', { cookie: bob.cookie, body: { name: 'Steal', entryIds: ids } })).status).toBe(404)
    expect((await call(delMeal, 'DELETE', '/x', { cookie: alice.cookie, params: { id: s.json.meal.id } })).status).toBe(200)
  })
})

describe('meal plan', () => {
  it('links entries to their saved meal, keeps the plan tidy and drops a deleted meal from it', async () => {
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    const ids = d.json.meals.find((m: { id: string }) => m.id === 'breakfast').entries.map((e: { id: string }) => e.id)
    const s = await call(saveMeal, 'POST', '/x', { cookie: alice.cookie, body: { name: 'Plan breakfast', entryIds: ids } })
    const mealId = s.json.meal.id
    // the entries it was made from count as that meal, so planned on their day it shows as eaten
    const again = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    expect(again.json.meals.find((m: { id: string }) => m.id === 'breakfast').entries.every((e: { savedMealId: string }) => e.savedMealId === mealId)).toBe(true)
    // ticked on another day: the logged entries carry the meal too
    const l = await call(logMeal, 'POST', '/x', { cookie: alice.cookie, params: { id: mealId }, body: { date: '2026-10-12', mealSlot: 'breakfast' } })
    expect(l.json.entries.every((e: { savedMealId: string }) => e.savedMealId === mealId)).toBe(true)

    // repeats merge, weekdays come once each and sorted, a line without days goes
    const p = await call(patchMe, 'PATCH', '/x', {
      cookie: alice.cookie,
      body: { settings: { mealPlan: [
        { id: 'a1', mealId, slot: 'breakfast', days: [5, 1, 1] },
        { id: 'a2', mealId, slot: 'breakfast', days: [3] },
        { id: 'a3', mealId, slot: 'lunch', days: [] },
      ] } },
    })
    expect(p.status).toBe(200)
    expect(p.json.user.settings.mealPlan).toEqual([{ id: 'a1', mealId, slot: 'breakfast', days: [1, 3, 5] }])
    expect((await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { mealPlan: [{ id: 'a1', mealId, slot: 'breakfast', days: [7] }] } } })).status).toBe(400)
    expect((await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: { settings: { mealPlan: [{ id: 'a1', mealId: 'nope', slot: 'breakfast', days: [1] }] } } })).status).toBe(400)

    // the saved meal deleted: it leaves the plan, the entries stay and just lose the link
    expect((await call(delMeal, 'DELETE', '/x', { cookie: alice.cookie, params: { id: mealId } })).status).toBe(200)
    const me = await call(patchMe, 'PATCH', '/x', { cookie: alice.cookie, body: {} })
    expect(me.json.user.settings.mealPlan).toEqual([])
    const after = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-10-12' } })
    const b = after.json.meals.find((m: { id: string }) => m.id === 'breakfast').entries
    expect(b.length).toBe(ids.length)
    expect(b.every((e: { savedMealId: string | null }) => e.savedMealId === null)).toBe(true)
  })
})

describe('data isolation', () => {
  it("another user cannot read, edit, copy or delete someone's diary", async () => {
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })
    const id = d.json.meals[0].entries[0].id
    expect((await call(day, 'GET', '/x', { cookie: bob.cookie, params: { date: D } })).json.meals.every((m: { entries: unknown[] }) => m.entries.length === 0)).toBe(true)
    expect((await call(patch, 'PATCH', '/x', { cookie: bob.cookie, params: { id }, body: { amount: 5 } })).status).toBe(404)
    expect((await call(del, 'DELETE', '/x', { cookie: bob.cookie, params: { id } })).status).toBe(404)
    expect((await call(dup, 'POST', '/x', { cookie: bob.cookie, params: { id }, body: {} })).status).toBe(404)
    const c = await call(copy, 'POST', '/x', { cookie: bob.cookie, body: { fromDate: D, toDate: '2026-10-08' } })
    expect(c.json.entries).toHaveLength(0)
    expect((await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: D } })).json.meals[0].entries[0].amount).toBe(2)
  })
})

describe('drinks', () => {
  const drink = (name: string, per100: Record<string, number>) => ({
    name,
    source: 'drink',
    basisUnit: 'ml',
    nutrients: per100,
    servings: [{ id: 'glass', label: 'glass', quantity: 250, unit: 'ml' }],
    defaultServingId: 'glass',
  })
  it('keeps drinks apart from meals, sums their volume and counts what they contain', async () => {
    const u = await signUp('drinker')
    const D = '2026-10-09'
    expect((await call(add, 'POST', '/x', { cookie: u.cookie, body: { date: D, mealSlot: 'drinks', amount: 1, unit: 'serving:glass', sourceKind: 'drink', snapshot: drink('Water', { energy: 0, protein: 0, carbohydrate: 0, fat: 0, sugars: 0, fibre: 0, alcohol: 0 }) } })).status).toBe(201)
    await call(add, 'POST', '/x', { cookie: u.cookie, body: { date: D, mealSlot: 'drinks', amount: 330, unit: 'ml', sourceKind: 'drink', estimated: true, snapshot: drink('Cola', { energy: 42, carbohydrate: 10.6, sugars: 10.6 }) } })
    await call(add, 'POST', '/x', { cookie: u.cookie, body: { date: D, mealSlot: 'drinks', amount: 0.5, unit: 'l', sourceKind: 'drink', estimated: true, snapshot: drink('Beer', { energy: 43, alcohol: 3.9, carbohydrate: 3.6 }) } })
    const r = await call(day, 'GET', '/x', { cookie: u.cookie, params: { date: D } })
    expect(r.json.meals.map((m: { id: string }) => m.id)).not.toContain('drinks')
    expect(r.json.drinks.ml).toBe(580) // the beer does not count toward the water goal
    expect(r.json.drinks.entries).toHaveLength(3)
    expect(r.json.totals.food.totals.sugars).toBeCloseTo(34.98, 1)
    expect(r.json.totals.food.totals.alcohol).toBeCloseTo(19.5, 1)
    expect(Math.round(r.json.totals.food.totals.energy)).toBe(354) // 138.6 + 215
  })

  it('a drink logged with a meal counts toward the water goal too, but oil by the spoon does not', async () => {
    const ids = await upsertFoods(h.db, [
      food({ sourceId: 'energy', name: 'Energy drink', basisUnit: 'ml', nutrients: { energy: 47, carbohydrate: 11 } }),
      food({ sourceId: 'oil', name: 'Olive oil', basisUnit: 'ml', nutrients: { energy: 824, fat: 91.6 } }),
      food({ sourceId: 'wine', name: 'Red wine', basisUnit: 'ml', nutrients: { energy: 85, alcohol: 10.6 } }),
    ])
    const D = '2026-10-21'
    const log = (mealSlot: string, foodId: string, amount: number, unit = 'ml') => call(add, 'POST', '/x', { cookie: bob.cookie, body: { date: D, mealSlot, foodId, amount, unit } })
    expect((await log('lunch', ids[0].id, 500)).status).toBe(201)
    await log('lunch', ids[1].id, 15)
    await log('dinner', ids[2].id, 200)
    await log('lunch', oats, 80, 'g')
    await log('drinks', water, 250)
    // a scanned bottle and a USDA drink: the catalogue has both per 100 g, a portion or the name says what they are
    const byWeight = await upsertFoods(h.db, [
      food({ sourceId: 'icetea', name: 'Ice Tea Peach', nutrients: { energy: 1 }, servings: [{ id: 'serving', label: '500 ml', quantity: 500, unit: 'g' }] }),
      food({ sourceId: 'bottle', name: 'Pfirsich Zero', nutrients: { energy: 1 }, servings: [{ id: 'serving', label: '330 ml', quantity: 330, unit: 'g' }] }),
      food({ sourceId: 'monster', name: 'Energy drink (Monster)', nutrients: { energy: 47 } }),
      food({ sourceId: 'choc', name: 'Milk chocolate', nutrients: { energy: 535 } }),
    ])
    await log('lunch', byWeight[0].id, 1, 'serving:serving')
    await log('snacks', byWeight[1].id, 1, 'serving:serving')
    await log('snacks', byWeight[2].id, 500, 'g')
    await log('snacks', byWeight[3].id, 100, 'g')
    const r = await call(day, 'GET', `/x/${D}`, { cookie: bob.cookie, params: { date: D } })
    expect(r.json.drinks).toMatchObject({ ml: 2080, mealMl: 1830 })
    // the Drinks section still lists only what was logged there
    expect(r.json.drinks.entries).toHaveLength(1)
  })
  it('plain water never makes the day look incomplete', async () => {
    const u = await signUp('water-only')
    const D = '2026-10-09'
    await call(add, 'POST', '/x', { cookie: u.cookie, body: { date: D, mealSlot: 'lunch', custom: { name: 'Meal', nutrients: { energy: 600, protein: 40, carbohydrate: 60, fat: 20 } }, amount: 1, unit: 'serving', sourceKind: 'custom' } })
    await call(add, 'POST', '/x', { cookie: u.cookie, body: { date: D, mealSlot: 'drinks', amount: 500, unit: 'ml', sourceKind: 'drink', snapshot: drink('Water', { energy: 0, protein: 0, carbohydrate: 0, fat: 0, sugars: 0, fibre: 0, alcohol: 0 }) } })
    const r = await call(day, 'GET', '/x', { cookie: u.cookie, params: { date: D } })
    expect(r.json.totals.food.flags.energy).not.toBe('partial')
    expect(r.json.totals.food.flags.protein).not.toBe('partial')
    expect(r.json.totals.food.totals.energy).toBe(600)
  })
})

describe('offline retries (Idempotency-Key)', () => {
  it('a repeated write with the same key logs once and answers the same; keys are per user', async () => {
    const body = { date: '2026-03-03', mealSlot: 'breakfast', foodId: oats, amount: 40, unit: 'g', sourceKind: 'search' }
    const headers = { 'idempotency-key': 'k-1' }
    const a = await call(add, 'POST', '/x', { cookie: alice.cookie, body, headers })
    const b = await call(add, 'POST', '/x', { cookie: alice.cookie, body, headers })
    expect(a.status).toBe(201)
    expect(b.status).toBe(201)
    expect(b.json.entry.id).toBe(a.json.entry.id)
    expect(b.headers.get('idempotent-replay')).toBe('true')
    const d = await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-03-03' } })
    expect(d.json.meals.find((m: { id: string }) => m.id === 'breakfast').entries).toHaveLength(1)
    // the same key from someone else is a different write
    const c = await call(add, 'POST', '/x', { cookie: bob.cookie, body, headers })
    expect(c.json.entry.id).not.toBe(a.json.entry.id)
    // a failed attempt is not remembered, so the retry can succeed
    const bad = await call(add, 'POST', '/x', { cookie: alice.cookie, body: { ...body, foodId: crypto.randomUUID() }, headers: { 'idempotency-key': 'k-2' } })
    expect(bad.status).toBe(404)
    expect((await call(add, 'POST', '/x', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'k-2' } })).status).toBe(201)
  })
})

describe('idempotency: one key, one route', () => {
  it('the same key on another write is a new write, and a push claim never answers for a client', async () => {
    const { POST: addWeight } = await import('@/app/api/v1/body-weights/route')
    const { idempotencyKeys } = await import('@/db/schema')
    const body = { date: '2026-03-05', mealSlot: 'breakfast', foodId: oats, amount: 40, unit: 'g', sourceKind: 'search' }
    const w = await call(addWeight, 'POST', '/api/v1/body-weights', { cookie: alice.cookie, body: { date: '2026-03-05', weightKg: 71 }, headers: { 'idempotency-key': 'same-1' } })
    expect(w.status).toBe(201)
    const e = await call(add, 'POST', '/api/v1/diary/entries', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'same-1' } })
    expect(e.status).toBe(201)
    expect(e.headers.get('idempotent-replay')).toBeNull()
    expect(e.json.entry?.id).toBeTruthy()
    // the reminders claim keys like push:log:<date> with an empty answer in the same table
    await h.db.insert(idempotencyKeys).values({ userId: alice.id, key: 'push:log:2026-03-05', status: 200, response: null })
    const p = await call(add, 'POST', '/api/v1/diary/entries', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'push:log:2026-03-05' } })
    expect(p.status).toBe(201)
    expect(p.json.entry?.id).toBeTruthy()
    // an answer stored under the bare key before keys were scoped is still replayed once
    await h.db.insert(idempotencyKeys).values({ userId: alice.id, key: 'old-1', status: 201, response: { entry: { id: 'from-before' } } })
    const o = await call(add, 'POST', '/api/v1/diary/entries', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'old-1' } })
    expect(o.json.entry.id).toBe('from-before')
  })
})

describe('idempotency: concurrency and accounts', () => {
  it('a key that is being worked on answers "in progress"; a write from another account is refused', async () => {
    const { idempotencyKeys } = await import('@/db/schema')
    const body = { date: '2026-03-04', mealSlot: 'breakfast', foodId: oats, amount: 40, unit: 'g', sourceKind: 'search' }
    await h.db.insert(idempotencyKeys).values({ userId: alice.id, key: 'POST /x busy-1', status: 0, response: null })
    const r = await call(add, 'POST', '/x', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'busy-1' } })
    expect(r.status).toBe(409)
    expect(r.json.error.code).toBe('in_progress')
    const w = await call(add, 'POST', '/x', { cookie: alice.cookie, body, headers: { 'idempotency-key': 'k-9', 'x-outbox-user': bob.id } })
    expect(w.status).toBe(409)
    expect(w.json.error.code).toBe('wrong_account')
  })
})
