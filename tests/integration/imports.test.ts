import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, freshDb, signUp } from '../helpers'
import { GET as list, POST as upload } from '@/app/api/v1/imports/route'
import { DELETE as undo } from '@/app/api/v1/imports/[id]/route'
import { GET as day } from '@/app/api/v1/diary/[date]/route'
import { POST as weigh } from '@/app/api/v1/body-weights/route'
import { POST as addEntry } from '@/app/api/v1/diary/entries/route'
import { GET as foodSearch, POST as contribute } from '@/app/api/v1/foods/route'
import { GET as pending } from '@/app/api/v1/admin/contributions/route'
import { GET as me } from '@/app/api/v1/me/route'
import { resetRateLimits } from '@/server/ratelimit'
import { eq } from 'drizzle-orm'
import { diaryEntries } from '@/db/schema'

let h: Awaited<ReturnType<typeof freshDb>>
let alice: Awaited<ReturnType<typeof signUp>>
let bob: Awaited<ReturnType<typeof signUp>>

const CRONO = `Day,Time,Group,Food Name,Amount,Energy (kcal),Carbs (g),Fat (g),Protein (g)
2026-09-03,08:12,Breakfast,"Oats, rolled",80.00 g,303.2,54.1,5.2,10.6
2026-09-03,12:40,Lunch,Chicken breast,200.00 g,330.0,0,7.2,62
2026-09-04,19:00,Dinner,Pizza,2 slices,570,66,22,24
`
const WEIGHT = `Date,Weight (kg)
2026-09-03,82.4
2026-09-04,82.1
`
const FATSECRET = `#-------------------------------------------
# Food Diary Report - Detailed Report,"Tuesday, September 8, 2026","Tuesday, September 8, 2026"
#-------------------------------------------

#-------------------------------------------
# Period Summary
#-------------------------------------------
Daily Average,Cals ( kcal),Fat( g),Carbs( g),Prot( g)
Total,500,6,100,16
Breakfast,0,0,0,0
Lunch,250,3,50,8
Dinner,250,3,50,8
Snacks/Other,0,0,0,0

#-------------------------------------------
# Report Details
#-------------------------------------------
Date,Cals ( kcal),Fat( g),Sat( g),Carbs( g),Fiber( g),Sugar( g),Prot( g),Sod( mg),Chol( mg),Potassium( mg)

"Tuesday, September 8, 2026",500,6,1,100,4,2,16,400,0,200
 Lunch,250,3,0.5,50,2,1,8,200,0,100
  White bread,250,3,0.5,50,2,1,8,200,0,100
   80 g
 Dinner,250,3,0.5,50,2,1,8,200,0,100
  White bread,250,3,0.5,50,2,1,8,200,0,100
   80 g

Total,500,6,1,100,4,2,16,400,0,200
`
const form = (files: [string, string][], preview = false) => {
  const f = new FormData()
  for (const [name, text] of files) f.append('files', new File([text], name, { type: 'text/csv' }))
  if (preview) f.append('preview', '1')
  return f
}

beforeAll(async () => {
  h = await freshDb()
  alice = await signUp('alice')
  bob = await signUp('bob')
  resetRateLimits()
})
afterAll(() => h.close())

describe('importing another app', () => {
  it('previews without writing anything', async () => {
    const p = await call(upload, 'POST', '/x', { cookie: alice.cookie, body: form([['servings.csv', CRONO], ['weights.csv', WEIGHT], ['notes.csv', 'Date,Note\n2026-09-03,hi']], true) })
    expect(p.status).toBe(200)
    expect(p.json).toMatchObject({ app: 'cronometer', entries: 3, weights: 2, days: 2, from: '2026-09-03', to: '2026-09-04', unreadable: ['notes.csv'] })
    expect(p.json.sample[0]).toMatchObject({ meal: 'breakfast', name: 'Oats, rolled' })
    expect((await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-09-03' } })).json.meals.flatMap((m: { entries: unknown[] }) => m.entries)).toHaveLength(0)
  })

  it('imports entries into the right meals, skips weigh-ins you already have and re-imports nothing twice', async () => {
    await call(weigh, 'POST', '/x', { cookie: alice.cookie, body: { date: '2026-09-04', weightKg: 81.8 } })
    const r = await call(upload, 'POST', '/x', { cookie: alice.cookie, body: form([['servings.csv', CRONO], ['weights.csv', WEIGHT]]) })
    expect(r.status).toBe(201)
    expect(r.json.import.stats).toMatchObject({ entries: 3, weights: 1, duplicates: 1 })
    const d = (await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-09-03' } })).json
    const lunch = d.meals.find((m: { id: string }) => m.id === 'lunch')
    expect(lunch.entries[0]).toMatchObject({ name: 'Chicken breast', nutrients: { energy: 330, protein: 62 } })
    expect(d.totals.food.totals.energy).toBeCloseTo(633.2)
    const again = await call(upload, 'POST', '/x', { cookie: alice.cookie, body: form([['servings.csv', CRONO]]) })
    expect(again.json.import.stats).toMatchObject({ entries: 0, duplicates: 3 })
  })

  it('undo removes exactly what that import added, for its owner only', async () => {
    const runs = (await call(list, 'GET', '/x', { cookie: alice.cookie })).json.items
    const first = runs.find((r: { stats: { entries: number } }) => r.stats.entries === 3)
    expect((await call(undo, 'DELETE', '/x', { cookie: bob.cookie, params: { id: first.id } })).status).toBe(404)
    const u = await call(undo, 'DELETE', '/x', { cookie: alice.cookie, params: { id: first.id } })
    // the two foods with a weight in their amount (oats 80 g, chicken 200 g) were made for the rows and go with them
    expect(u.json).toEqual({ entries: 3, weights: 1, foods: 2 })
    const d = (await call(day, 'GET', '/x', { cookie: alice.cookie, params: { date: '2026-09-04' } })).json
    expect(d.meals.flatMap((m: { entries: unknown[] }) => m.entries)).toHaveLength(0)
    // the manual weigh-in of that day was never part of the import and stays
    expect((await call(undo, 'DELETE', '/x', { cookie: alice.cookie, params: { id: first.id } })).json).toEqual({ entries: 0, weights: 0, foods: 0 })
  })

  it('keeps the same food eaten in two meals of one day, and still imports nothing twice', async () => {
    const r = await call(upload, 'POST', '/x', { cookie: bob.cookie, body: form([['FoodDiary_Sep.csv', FATSECRET]]) })
    expect(r.status).toBe(201)
    expect(r.json.import).toMatchObject({ app: 'fatsecret', stats: { entries: 2, duplicates: 0 } })
    const d = (await call(day, 'GET', '/x', { cookie: bob.cookie, params: { date: '2026-09-08' } })).json
    const meal = (id: string) => d.meals.find((m: { id: string }) => m.id === id).entries
    expect(meal('lunch')[0]).toMatchObject({ name: 'White bread', nutrients: { energy: 250, protein: 8 } })
    expect(meal('dinner')).toHaveLength(1)
    expect(d.totals.food.totals.energy).toBe(500)
    const again = await call(upload, 'POST', '/x', { cookie: bob.cookie, body: form([['FoodDiary_Sep.csv', FATSECRET]]) })
    expect(again.json.import.stats).toMatchObject({ entries: 0, duplicates: 2 })
  })

  it('refuses files it cannot read and requires a file', async () => {
    expect((await call(upload, 'POST', '/x', { cookie: alice.cookie, body: form([['x.csv', 'a,b\n1,2']]) })).status).toBe(400)
    expect((await call(upload, 'POST', '/x', { cookie: alice.cookie, body: new FormData() })).status).toBe(400)
  })
})

// a made-up Lifesum export: no real person's data
const LS_FOOD = `date,meal_type,title,brand,serving_name,amount,amount_in_grams,calories,carbs,carbs_fiber,carbs_sugar,cholesterol,fat,fat_saturated,fat_unsaturated,potassium,protein,sodium
2026-05-04,breakfast,Joghurt mit Beeren,,meal serving,1,,240,30,4,22,0.01,6,3.5,2.1,0.35,14,0.08
2026-05-04,dinner,Ofengemüse mit Feta,,meal serving,1,,520,38,11,14,0.04,30,12,16,1.1,22,1.2
2026-05-05,snack,Apfel,,Whole,1,180,95,25,4,19,0,0.3,0,0.1,0.19,0.5,0
2026-05-05,lunch,Apfel,,Whole,1,180,95,25,4,19,0,0.3,0,0.1,0.19,0.5,0
`
const LS_WEIGH = `date,weight_kg,height_cm,goal_weight_kg
2026-05-04,77.2,172,70
2026-05-04,77.2,172,70
2026-05-05,76.9,172,70
`
const LS_CUSTOM = `foodid,title,brand,calories,fat,protein,carbs,categoryid,verified,created,lastupdated
1,Dinkelbrötchen,Beispielbäcker,260,2,9,50,7,0,2026-01-01 10:00:00,2026-01-01 10:00:00
2,Dinkelbrötchen,Beispielbäcker,260,2,9,50,7,0,2026-01-02 10:00:00,2026-01-02 10:00:00
3,Kräuterquark,,120,6,10,4,9,0,2026-01-03 10:00:00,2026-01-03 10:00:00
`
const LS_RECIPES = `title,description,servings,created,calories,carbs,carbs_fiber,carbs_sugar,cholesterol,fat,fat_saturated,fat_unsaturated,potassium,protein,sodium,ingredient_title,ingredient_brand,ingredient_serving_name,ingredient_amount
Kichererbsen-Bowl,,2,2026-02-01 10:00:00 +0000 UTC,610,70,15,9,0,24,4,18,1.2,28,0.9,Kichererbsen-Bowl,,serving,0.5
`
const LS_ALL: [string, string][] = [['food.csv', LS_FOOD], ['weighins.csv', LS_WEIGH], ['custom_foods.csv', LS_CUSTOM], ['recipes.csv', LS_RECIPES], ['exercise.csv', 'date,title,duration_min,calories_burned,source\n2026-05-04,Walking,30,120,healthkit']]

describe('importing a Lifesum export', () => {
  let carol: Awaited<ReturnType<typeof signUp>>
  beforeAll(async () => {
    carol = await signUp('carol')
  })

  it('previews diary, weigh-ins, own foods and the goal weight', async () => {
    const p = await call(upload, 'POST', '/x', { cookie: carol.cookie, body: form(LS_ALL, true) })
    expect(p.status).toBe(200)
    expect(p.json).toMatchObject({ app: 'lifesum', appName: 'Lifesum', entries: 4, weights: 2, foods: 4, goalKg: 70, days: 2, unreadable: ['exercise.csv'] })
  })

  it('imports them: entries in their meals, own foods private and out of the review queue, the goal weight set', async () => {
    const r = await call(upload, 'POST', '/x', { cookie: carol.cookie, body: form(LS_ALL) })
    expect(r.status).toBe(201)
    // three own foods from the export and one more for the apples, which state 180 g
    expect(r.json.import.stats).toMatchObject({ entries: 4, weights: 2, foods: 4, linked: 2, goalKg: 70 })
    const d = (await call(day, 'GET', '/x', { cookie: carol.cookie, params: { date: '2026-05-04' } })).json
    expect(d.meals.find((m: { id: string }) => m.id === 'dinner').entries[0]).toMatchObject({ name: 'Ofengemüse mit Feta', nutrients: { energy: 520, sodium: 1200 } })
    const mine = (await call(foodSearch, 'GET', '/x?mine=true&q=dinkel', { cookie: carol.cookie })).json.items
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ name: 'Dinkelbrötchen', brand: 'Beispielbäcker', basisUnit: 'g' })
    expect((await call(foodSearch, 'GET', '/x?q=dinkel', { cookie: bob.cookie })).json.items).toHaveLength(0)
    const queue = (await call(pending, 'GET', '/x', { cookie: alice.cookie })).json.items
    expect(queue.some((f: { name: string }) => f.name === 'Dinkelbrötchen')).toBe(false)
    expect((await call(me, 'GET', '/x', { cookie: carol.cookie })).json.user.settings.targetWeightKg).toBe(70)
    // again: nothing new
    const again = await call(upload, 'POST', '/x', { cookie: carol.cookie, body: form(LS_ALL) })
    expect(again.json.import.stats).toMatchObject({ entries: 0, weights: 0, foods: 0, goalKg: null, duplicates: 4 + 3 + 4 })
  })

  it('undo takes the own foods out too', async () => {
    const runs = (await call(list, 'GET', '/x', { cookie: carol.cookie })).json.items
    const first = runs.find((r: { stats: { foods?: number } }) => r.stats.foods === 4)
    const u = await call(undo, 'DELETE', '/x', { cookie: carol.cookie, params: { id: first.id } })
    expect(u.json).toEqual({ entries: 4, weights: 2, foods: 4 })
    expect((await call(foodSearch, 'GET', '/x?mine=true&q=dinkel', { cookie: carol.cookie })).json.items).toHaveLength(0)
  })
})

describe('foods behind the imported rows', () => {
  let dave: Awaited<ReturnType<typeof signUp>>
  beforeAll(async () => {
    dave = await signUp('dave')
  })
  const NEXT_DAY = FATSECRET.replace(/Tuesday, September 8/g, 'Wednesday, September 9')
  const foodIds = async () => (await h.db.select({ id: diaryEntries.foodId }).from(diaryEntries).where(eq(diaryEntries.userId, dave.id))).map((r) => r.id)

  it('makes a food from the rows that state a weight and links them to it', async () => {
    const r = await call(upload, 'POST', '/x', { cookie: dave.cookie, body: form([['a.csv', FATSECRET]]) })
    expect(r.json.import.stats).toMatchObject({ entries: 2, foods: 1, linked: 2 })
    const mine = (await call(foodSearch, 'GET', '/x?mine=true&q=white', { cookie: dave.cookie })).json.items
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ name: 'White bread', basisUnit: 'g' })
    expect(mine[0].nutrients.energy).toBeCloseTo(312.5)
    expect(await foodIds()).toEqual([mine[0].id, mine[0].id])
    // a linked row is an amount of the food, like any entry (80 g), so putting back one that was deleted works
    const rows = await h.db.select({ amount: diaryEntries.amount, unit: diaryEntries.unit, snap: diaryEntries.snapshot }).from(diaryEntries).where(eq(diaryEntries.userId, dave.id))
    expect(rows.map((x) => [x.amount, x.unit])).toEqual([[80, 'g'], [80, 'g']])
    expect(rows[0].snap.foodId).toBe(mine[0].id)
    const back = await call(addEntry, 'POST', '/x', { cookie: dave.cookie, body: { date: '2026-09-08', mealSlot: 'lunch', foodId: mine[0].id, amount: 80, unit: 'g' } })
    expect(back.status).toBe(201)
    await h.db.delete(diaryEntries).where(eq(diaryEntries.id, back.json.entry?.id ?? back.json.id))
    // the entries keep the numbers of the export: linking changes nothing in the day
    expect((await call(day, 'GET', '/x', { cookie: dave.cookie, params: { date: '2026-09-08' } })).json.totals.food.totals.energy).toBe(500)
  })

  it('reuses that food on the next import, and undo keeps a food that other rows still use', async () => {
    const b = await call(upload, 'POST', '/x', { cookie: dave.cookie, body: form([['b.csv', NEXT_DAY]]) })
    expect(b.json.import.stats).toMatchObject({ entries: 2, foods: 0, linked: 2 })
    const ids = await foodIds()
    expect(new Set(ids).size).toBe(1)
    const runs = (await call(list, 'GET', '/x', { cookie: dave.cookie })).json.items
    const first = runs.find((x: { stats: { foods?: number } }) => x.stats.foods === 1)
    expect((await call(undo, 'DELETE', '/x', { cookie: dave.cookie, params: { id: first.id } })).json).toEqual({ entries: 2, weights: 0, foods: 0 })
    expect(await foodIds()).toEqual([ids[0], ids[0]])
    expect((await call(foodSearch, 'GET', '/x?mine=true&q=white', { cookie: dave.cookie })).json.items).toHaveLength(1)
    // and when the last import that used it is undone too, the food goes with it
    const second = runs.find((x: { id: string }) => x.id !== first.id)
    expect((await call(undo, 'DELETE', '/x', { cookie: dave.cookie, params: { id: second.id } })).json).toEqual({ entries: 2, weights: 0, foods: 1 })
    expect((await call(foodSearch, 'GET', '/x?mine=true&q=white', { cookie: dave.cookie })).json.items).toHaveLength(0)
  })

  it('links to an own food of the same name whatever its brand, and not to a longer name', async () => {
    const made = await call(contribute, 'POST', '/x', { cookie: dave.cookie, body: { name: 'White bread', brand: 'Acme', basisUnit: 'g', nutrients: { energy: 300 } } })
    expect(made.status).toBe(201)
    const r = await call(upload, 'POST', '/x', { cookie: dave.cookie, body: form([['c.csv', FATSECRET.replace(/Tuesday, September 8/g, 'Thursday, September 10')]]) })
    expect(r.json.import.stats).toMatchObject({ entries: 2, foods: 0, linked: 2 })
    const longer = FATSECRET.replace(/Tuesday, September 8/g, 'Friday, September 11').replace(/White bread/g, 'White bread Acme')
    expect((await call(upload, 'POST', '/x', { cookie: dave.cookie, body: form([['d.csv', longer]]) })).json.import.stats).toMatchObject({ foods: 1, linked: 2 })
  })
})
