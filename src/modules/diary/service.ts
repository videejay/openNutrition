// Food diary: entries, meal subtotals, day totals, copying, favourites and saved meals.
//
// Every entry stores the snapshot it was logged from and its computed nutrients. Editing the
// amount recomputes from that snapshot, so a catalogue update (or a re-import) never changes
// what a past day shows.

import { z } from 'zod'
import { listMyServings, withMyServings } from '@/modules/foods/servings'
import { VOLUME_UNITS } from '@/lib/nutrients/units'
import type { Db } from '@/db'
import type { diaryEntries, EntrySourceKind, FoodSnapshot, SavedMealItem } from '@/db/schema'
import { repos } from '@/db/store'
import { nutrientsFor, sumNutrients } from '@/lib/nutrients/calc'
import { cleanNutrients, type NutrientMap } from '@/lib/nutrients/registry'
import { HttpError, notFound } from '@/server/http'
import { localName } from '@/i18n/locales'
import type { User } from '@/server/session'
import { foodDto, getFood } from '../foods/service'
import { getOwnRecipe, snapshotFromRecipe } from '../recipes/service'
import { basisFromSnapshot, snapshotFromFood } from './snapshot'

export type DiaryEntry = typeof diaryEntries.$inferSelect

const isoDate = z.iso.date()
const unit = z.string().min(1).max(64) // "serving:u-<uuid>" for a portion of your own

const servingSchema = z.object({ id: z.string().max(40), label: z.string().max(80), quantity: z.number().positive(), unit: z.enum(['g', 'ml', 'serving']) })

/** A snapshot sent by the client, for products that may not be stored (commercial lookups). */
const clientSnapshot = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().max(120).nullish(),
  source: z.string().max(40),
  sourceId: z.string().max(80).nullish(),
  basisUnit: z.enum(['g', 'ml', 'serving']),
  nutrients: z.record(z.string(), z.number().min(0)),
  servings: z.array(servingSchema).max(20).default([]),
  defaultServingId: z.string().max(40).nullish(),
  license: z.string().max(80).nullish(),
  attribution: z.string().max(300).nullish(),
})

export const addEntrySchema = z.object({
  date: isoDate,
  mealSlot: z.string().min(1).max(32),
  amount: z.number().positive().max(100000),
  unit,
  sourceKind: z.enum(['search', 'barcode', 'recent', 'favourite', 'custom', 'recipe', 'ai_photo', 'copy', 'saved_meal', 'drink']).default('search'),
  foodId: z.uuid().nullish(),
  recipeId: z.uuid().nullish(),
  /** Quick entry: name + nutrients for the whole portion, logged as 1 serving. */
  custom: z.object({ name: z.string().trim().min(1).max(200), nutrients: z.record(z.string(), z.number().min(0).max(100000)) }).nullish(),
  snapshot: clientSnapshot.nullish(),
  estimated: z.boolean().default(false),
  note: z.string().max(500).nullish(),
  aiAnalysisId: z.uuid().nullish(),
})
export type AddEntryInput = z.infer<typeof addEntrySchema>

/** Drinks live in their own slot: always there, never one of the meals. */
export const DRINKS_SLOT = 'drinks'

/** How much of an entry is liquid, in ml: from a volume unit, or from the ml a serving stands for. */
export function volumeMl(e: { amount: number; unit: string; equivalentQuantity: number | null; equivalentUnit: string | null }): number {
  const f = (VOLUME_UNITS as Record<string, number>)[e.unit]
  if (f) return e.amount * f
  if (e.equivalentUnit === 'ml' && e.equivalentQuantity) return e.equivalentQuantity
  return 0
}

/** What counts toward the water goal: every drink except alcoholic ones (beer, wine, spirits). */
export function hydrationMl(e: Parameters<typeof volumeMl>[0] & { nutrients: NutrientMap }): number {
  return (e.nutrients.alcohol ?? 0) > 0 ? 0 : volumeMl(e)
}

/** Thicker than this (kcal per ml) is not a drink: oil, cream, syrup, a sauce measured in spoons. */
const DRINK_MAX_KCAL_PER_ML = 1.5

const DRINK_WORDS = /\b(drinks?|beverages?|getranke?|boissons?|bevande|bebidas?|juice|saft|schorle|jus|succo|zumo|sumo|nectar|tea|tee|eistee|iced? tea|infusion|coffee|kaffee|cafe|caffe|espresso|cappuccino|latte( macchiato)?|cola|coke|soda|limonade|lemonade|limo|gazosa|water|wasser|eau|acqua|agua|milk|milch|lait|leche|leite|smoothie|shake|kombucha|energy|monster|red bull|rivella|sprite|fanta|pepsi|isotonic|sports drink)\b/
const VOLUME_LABEL = /\d\s*(ml|cl|dl|l|fl\.?\s*oz)\b/i

/**
 * Is this food a drink although the catalogue measures it in grams? Many scanned products and all
 * of the USDA's drinks are per 100 g. Told by its name ("Ice Tea Peach", "Energy drink") or by a
 * portion that is stated as a volume ("500 ml", "8 fl oz").
 */
export function looksLikeDrink(name: string, servingLabels: string): boolean {
  const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return DRINK_WORDS.test(n) || VOLUME_LABEL.test(servingLabels)
}

type WaterEntry = Parameters<typeof hydrationMl>[0] & { mealSlot: string; name?: string | null; servingLabels?: string | null; snapshot?: { servings?: { label: string }[] } | null }

/**
 * What an entry adds to the water goal, wherever it was logged. In the Drinks section everything
 * without alcohol counts. In a meal, anything logged as a liquid counts the same way (the can of
 * energy drink scanned with lunch, the glass of milk at breakfast), and so does a drink the
 * catalogue only knows by weight (a gram of it taken as a millilitre). What is no drink at all
 * (oil, cream, syrup, milk chocolate) is left out by how much energy it packs.
 */
export function waterMl(e: WaterEntry): number {
  if ((e.nutrients.alcohol ?? 0) > 0) return 0
  let ml = volumeMl(e)
  if (ml <= 0) {
    const grams = e.equivalentUnit === 'g' && e.equivalentQuantity ? e.equivalentQuantity : e.unit === 'g' ? e.amount : e.unit === 'kg' ? e.amount * 1000 : 0
    const labels = e.servingLabels ?? (e.snapshot?.servings ?? []).map((s) => s.label).join(' ')
    if (grams > 0 && looksLikeDrink(e.name ?? '', labels)) ml = grams
  }
  if (ml <= 0) return 0
  if (e.mealSlot === DRINKS_SLOT) return ml
  return (e.nutrients.energy ?? 0) / ml > DRINK_MAX_KCAL_PER_ML ? 0 : ml
}

function assertSlot(user: User, slot: string) {
  if (slot === DRINKS_SLOT) return
  if (!user.settings.mealSlots.some((s) => s.id === slot)) throw new HttpError(400, 'unknown_meal', `Unknown meal "${slot}"`)
}

async function resolveSnapshot(db: Db, user: User, input: AddEntryInput): Promise<FoodSnapshot> {
  if (input.foodId) {
    const food = await getFood(db, user.id, input.foodId)
    const snap = withMyServings(snapshotFromFood(food), await listMyServings(db, user.id, input.foodId))
    // the diary shows the food in the person's language when the source has that name
    const local = localName(food.names, user.locale)
    return local ? { ...snap, name: local } : snap
  }
  if (input.recipeId) {
    const r = await getOwnRecipe(db, user.id, input.recipeId)
    return snapshotFromRecipe(r.recipe, r.ingredients)
  }
  if (input.custom) {
    return {
      foodId: null, recipeId: null, source: 'custom', sourceId: null, name: input.custom.name, brand: null,
      basisUnit: 'serving', nutrients: cleanNutrients(input.custom.nutrients), flags: {}, density: null,
      servings: [{ id: 'entry', label: 'entry', quantity: 1, unit: 'serving' }], defaultServingId: 'entry',
      packageQuantity: null, license: null, attribution: null, capturedFrom: null,
    }
  }
  if (input.snapshot) {
    const s = input.snapshot
    return {
      foodId: null, recipeId: null, source: s.source, sourceId: s.sourceId ?? null, name: s.name, brand: s.brand ?? null,
      basisUnit: s.basisUnit, nutrients: cleanNutrients(s.nutrients), flags: {}, density: null, servings: s.servings,
      defaultServingId: s.defaultServingId ?? null, packageQuantity: null, license: s.license ?? null, attribution: s.attribution ?? null, capturedFrom: null,
    }
  }
  throw new HttpError(400, 'nothing_to_log', 'Provide foodId, recipeId, custom or snapshot')
}

export function computeEntry(snapshot: FoodSnapshot, amount: number, unitStr: string) {
  const r = nutrientsFor(basisFromSnapshot(snapshot), { amount, unit: unitStr })
  return { nutrients: r.nutrients, nutrientFlags: r.flags, equivalentQuantity: r.equivalent?.quantity ?? null, equivalentUnit: r.equivalent?.unit ?? null }
}

export async function nextPosition(db: Db, userId: string, date: string, slot: string) {
  return repos(db).diary.nextPosition(userId, date, slot)
}

export async function addEntry(db: Db, user: User, input: AddEntryInput): Promise<DiaryEntry> {
  assertSlot(user, input.mealSlot)
  const snapshot = await resolveSnapshot(db, user, input)
  const computed = computeEntry(snapshot, input.amount, input.unit)
  return repos(db).diary.add({
    userId: user.id,
    date: input.date,
    mealSlot: input.mealSlot,
    position: await nextPosition(db, user.id, input.date, input.mealSlot),
    foodId: snapshot.foodId,
    recipeId: snapshot.recipeId ?? null,
    sourceKind: input.sourceKind as EntrySourceKind,
    name: snapshot.name,
    brand: snapshot.brand,
    amount: input.amount,
    unit: input.unit,
    ...computed,
    snapshot,
    estimated: input.estimated || input.sourceKind === 'ai_photo',
    aiAnalysisId: input.aiAnalysisId ?? null,
    note: input.note ?? null,
  })
}

async function ownEntry(db: Db, userId: string, id: string): Promise<DiaryEntry> {
  if (!z.uuid().safeParse(id).success) throw notFound('entry')
  const e = await repos(db).diary.own(userId, id)
  if (!e) throw notFound('entry')
  return e
}

export const updateEntrySchema = z.object({
  amount: z.number().positive().max(100000).optional(),
  unit: unit.optional(),
  mealSlot: z.string().min(1).max(32).optional(),
  date: isoDate.optional(),
  note: z.string().max(500).nullish(),
  estimated: z.boolean().optional(),
})

export async function updateEntry(db: Db, user: User, id: string, input: z.infer<typeof updateEntrySchema>): Promise<DiaryEntry> {
  const e = await ownEntry(db, user.id, id)
  if (input.mealSlot) assertSlot(user, input.mealSlot)
  const amount = input.amount ?? e.amount
  const u = input.unit ?? e.unit
  const computed = input.amount !== undefined || input.unit !== undefined ? computeEntry(e.snapshot, amount, u) : {}
  return repos(db).diary.update(user.id, id, {
    amount,
    unit: u,
    ...computed,
    mealSlot: input.mealSlot ?? e.mealSlot,
    date: input.date ?? e.date,
    note: input.note === undefined ? e.note : input.note,
    estimated: input.estimated ?? e.estimated,
    updatedAt: new Date(),
  })
}

export async function deleteEntry(db: Db, userId: string, id: string) {
  await ownEntry(db, userId, id)
  await repos(db).diary.remove(userId, id)
}

function cloneValues(e: DiaryEntry, date: string, slot: string, position: number, kind: EntrySourceKind) {
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = e
  return { ...rest, date, mealSlot: slot, position, sourceKind: kind }
}

export async function duplicateEntry(db: Db, user: User, id: string, target: { date?: string; mealSlot?: string }) {
  const e = await ownEntry(db, user.id, id)
  const date = target.date ?? e.date
  const slot = target.mealSlot ?? e.mealSlot
  assertSlot(user, slot)
  return repos(db).diary.add(cloneValues(e, date, slot, await nextPosition(db, user.id, date, slot), 'copy'))
}

export const copySchema = z.object({
  fromDate: isoDate,
  toDate: isoDate,
  /** omit to copy the whole day */
  fromMeal: z.string().max(32).optional(),
  toMeal: z.string().max(32).optional(),
})

/** Copy a meal or repeat a whole day. Copies keep the original snapshots. */
export async function copyEntries(db: Db, user: User, input: z.infer<typeof copySchema>): Promise<DiaryEntry[]> {
  const diary = repos(db).diary
  const src = await diary.entriesOf(user.id, input.fromDate, input.fromMeal)
  if (input.toMeal) assertSlot(user, input.toMeal)
  const out: DiaryEntry[] = []
  for (const e of src) {
    const slot = input.toMeal ?? e.mealSlot
    if (slot !== DRINKS_SLOT && !user.settings.mealSlots.some((s) => s.id === slot)) continue
    out.push(await diary.add(cloneValues(e, input.toDate, slot, await nextPosition(db, user.id, input.toDate, slot), 'copy')))
  }
  return out
}

export function entryDto(e: DiaryEntry) {
  const { userId: _u, ...rest } = e
  return rest
}

/** One day: entries per meal with subtotals, food totals, supplement contributions and the combined total. */
export async function getDay(db: Db, user: User, date: string) {
  const diary = repos(db).diary
  const entries = await diary.dayEntries(user.id, date)
  const intakes = await diary.dayIntakes(user.id, date)
  const note = await diary.note(user.id, date)

  const slots = [...user.settings.mealSlots]
  // entries in a slot that was since removed from settings still show up
  for (const e of entries) if (e.mealSlot !== DRINKS_SLOT && !slots.some((s) => s.id === e.mealSlot)) slots.push({ id: e.mealSlot, name: e.mealSlot })
  const drinkList = entries.filter((e) => e.mealSlot === DRINKS_SLOT)
  const meals = slots.map((s) => {
    const list = entries.filter((e) => e.mealSlot === s.id)
    return { id: s.id, name: s.name, entries: list.map(entryDto), subtotal: sumNutrients(list.map((e) => ({ nutrients: e.nutrients, flags: e.nutrientFlags }))) }
  })
  const counted = intakes.filter((i) => i.countsTowardTotals)
  const food = sumNutrients(entries.map((e) => ({ nutrients: e.nutrients, flags: e.nutrientFlags })))
  const supplements = sumNutrients(counted.map((i) => ({ nutrients: i.nutrients, flags: i.nutrientFlags })))
  // The combined total adds supplement nutrients on top of food; it does not mark food totals
  // as partial just because a supplement lacks, say, carbohydrate.
  const combined = { ...food, totals: { ...food.totals } }
  for (const [code, v] of Object.entries(supplements.totals)) {
    const k = code as keyof typeof combined.totals
    combined.totals[k] = (combined.totals[k] ?? 0) + (v as number)
  }

  // the same product logged as food and as a supplement on one day is probably double-counted
  const foodBarcodes = new Set(await diary.barcodesOf(entries.map((e) => e.foodId).filter(Boolean) as string[]))
  const possibleDoubleCount = intakes.filter((i) => i.countsTowardTotals && i.snapshot.barcode && foodBarcodes.has(i.snapshot.barcode)).map((i) => i.id)

  return {
    date,
    meals,
    drinks: {
      entries: drinkList.map((e) => ({ ...entryDto(e), ml: Math.round(volumeMl(e)) })),
      // toward the water goal: everything here, and what was drunk with a meal (`mealMl` of it)
      ml: Math.round(entries.reduce((a, e) => a + waterMl(e), 0)),
      mealMl: Math.round(entries.filter((e) => e.mealSlot !== DRINKS_SLOT).reduce((a, e) => a + waterMl(e), 0)),
      subtotal: sumNutrients(drinkList.map((e) => ({ nutrients: e.nutrients, flags: e.nutrientFlags }))),
    },
    supplementIntakes: intakes.map(({ userId: _u, ...i }) => i),
    totals: { food, supplements, combined },
    possibleDoubleCount,
    note,
  }
}

// --------------------------------------------------- recents and favourites --

/** Foods eaten lately, newest first, each with the portion last logged so it can be repeated in one tap. */
export async function recentFoods(db: Db, userId: string, limit = 20) {
  const recent = await repos(db).diary.lastPortions(userId, limit)
  const rows = await repos(db).foods.byIds(recent.map((r) => r.food_id))
  const byId = new Map(rows.map((f) => [f.id, f]))
  return recent.flatMap((r) => {
    const f = byId.get(r.food_id)
    return f ? [{ ...foodDto(f), last: { amount: Number(r.amount), unit: r.unit, mealSlot: r.meal_slot } }] : []
  })
}
/** How far back "Most often" counts. */
export const FREQUENT_DAYS = 90

/**
 * The foods logged most often in the last 90 days up to `today` (days planned ahead do not count
 * yet), at least twice, with how many times and the amount used last. With a meal, that meal only
 * (#61, idea by @Borgna02).
 */
export async function frequentFoods(db: Db, userId: string, opts: { today: string; meal?: string; limit?: number }) {
  const from = new Date(Date.parse(opts.today + 'T12:00:00Z') - FREQUENT_DAYS * 86_400_000).toISOString().slice(0, 10)
  const top = await repos(db).diary.frequentFoods(userId, from, opts.today, opts.meal, opts.limit ?? 20)
  if (!top.length) return []
  const byId = new Map((await repos(db).foods.byIds(top.map((r) => r.food_id))).map((f) => [f.id, f]))
  return top.flatMap((r) => {
    const f = byId.get(r.food_id)
    return f ? [{ ...foodDto(f), times: Number(r.times), last: { amount: Number(r.amount), unit: r.unit, mealSlot: r.meal_slot } }] : []
  })
}

export async function setFavourite(db: Db, userId: string, foodId: string, on: boolean) {
  await getFood(db, userId, foodId)
  if (on) await repos(db).diary.favour(userId, foodId)
  else await repos(db).diary.unfavour(userId, foodId)
}

export async function listFavourites(db: Db, userId: string) {
  return (await repos(db).diary.favourites(userId)).map(foodDto)
}

// ---------------------------------------------------------------- saved meals --

export const savedMealSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Build from existing diary entries (e.g. "save this breakfast"). */
  entryIds: z.array(z.uuid()).min(1).max(40),
})

export async function createSavedMeal(db: Db, userId: string, input: z.infer<typeof savedMealSchema>) {
  const entries = await repos(db).diary.entriesById(userId, input.entryIds)
  if (entries.length !== new Set(input.entryIds).size) throw notFound('entry')
  const items: SavedMealItem[] = entries.map((e) => ({ foodId: e.foodId, recipeId: e.recipeId, name: e.name, amount: e.amount, unit: e.unit, snapshot: e.snapshot }))
  const row = await repos(db).diary.addSavedMeal({ userId, name: input.name, items })
  // the entries it was made from are that meal: planned on their own day, it shows as eaten
  await repos(db).diary.markSavedMeal(userId, input.entryIds, row.id)
  return row
}

export async function listSavedMeals(db: Db, userId: string) {
  const rows = await repos(db).diary.savedMeals(userId)
  return rows.map((m) => ({
    ...m,
    totals: sumNutrients(m.items.map((i) => ({ nutrients: nutrientsFor(basisFromSnapshot(i.snapshot), { amount: i.amount, unit: i.unit }).nutrients }))),
  }))
}

export async function deleteSavedMeal(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound('saved meal')
  if (!(await repos(db).diary.removeSavedMeal(userId, id))) throw notFound('saved meal')
  // a deleted meal leaves the meal plan too
  const u = await repos(db).account.byId(userId)
  const plan = u?.settings.mealPlan
  if (u && plan?.some((p) => p.mealId === id)) await repos(db).account.updateUser(userId, { settings: { ...u.settings, mealPlan: plan.filter((p) => p.mealId !== id) } })
}

export async function logSavedMeal(db: Db, user: User, id: string, date: string, slot: string) {
  assertSlot(user, slot)
  if (!z.uuid().safeParse(id).success) throw notFound('saved meal')
  const m = await repos(db).diary.savedMeal(user.id, id)
  if (!m) throw notFound('saved meal')
  const out: DiaryEntry[] = []
  for (const i of m.items) {
    const computed = computeEntry(i.snapshot, i.amount, i.unit)
    out.push(
      await repos(db).diary.add({
        userId: user.id, date, mealSlot: slot, position: await nextPosition(db, user.id, date, slot),
        foodId: i.foodId, recipeId: i.recipeId, savedMealId: m.id, sourceKind: 'saved_meal', name: i.name, brand: i.snapshot.brand,
        amount: i.amount, unit: i.unit, ...computed, snapshot: i.snapshot,
      }),
    )
  }
  return out
}

export const noteSchema = z.object({ text: z.string().trim().max(1000) })

/** One note per day; an empty one removes it. */
export async function setNote(db: Db, userId: string, date: string, text: string) {
  if (!text) {
    await repos(db).diary.removeNote(userId, date)
    return null
  }
  await repos(db).diary.setNote(userId, date, text)
  return text
}
