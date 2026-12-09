// Recipes: nutrition calculated from ingredients, never typed in.

import { z } from 'zod'
import type { Db } from '@/db'
import type { FoodSnapshot, recipeIngredients, recipes } from '@/db/schema'
import { repos, store } from '@/db/store'
import { computeRecipe, nutrientsFor, type RecipeResult } from '@/lib/nutrients/calc'
import { HttpError, notFound } from '@/server/http'
import { fetchPublicText } from '@/server/publicFetch'
import { recipeFromHtml } from '@/lib/import/recipe'
import { getFood } from '../foods/service'
import { matchLine } from '../foods/match'
import { basisFromSnapshot, snapshotFromFood } from '../diary/snapshot'

export type Recipe = typeof recipes.$inferSelect
export type RecipeIngredient = typeof recipeIngredients.$inferSelect

export const recipeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  servings: z.number().positive().max(100),
  cookedWeightG: z.number().positive().max(100000).nullish(),
  notes: z.string().max(4000).nullish(),
  ingredients: z
    .array(z.object({ foodId: z.uuid(), amount: z.number().positive().max(100000), unit: z.string().min(1).max(40) }))
    .min(1)
    .max(60),
})

async function buildIngredients(db: Db, userId: string, recipeId: string, list: z.infer<typeof recipeSchema>['ingredients']) {
  const rows = []
  for (const [i, ing] of list.entries()) {
    const food = await getFood(db, userId, ing.foodId)
    const snapshot = snapshotFromFood(food)
    // validates the unit against this food (throws ConversionError -> 422)
    nutrientsFor(basisFromSnapshot(snapshot), { amount: ing.amount, unit: ing.unit })
    rows.push({ recipeId, position: i, foodId: food.id, amount: ing.amount, unit: ing.unit, snapshot })
  }
  return rows
}

export function recipeNutrition(r: Recipe, ings: RecipeIngredient[]): RecipeResult {
  return computeRecipe(
    ings.map((i) => ({ food: basisFromSnapshot(i.snapshot), quantity: { amount: i.amount, unit: i.unit } })),
    { servings: r.servings, cookedWeightG: r.cookedWeightG },
  )
}

const fields = (input: z.infer<typeof recipeSchema>) => ({ name: input.name, servings: input.servings, cookedWeightG: input.cookedWeightG ?? null, notes: input.notes ?? null })

export async function createRecipe(db: Db, userId: string, input: z.infer<typeof recipeSchema>) {
  return store(db).tx((s) => insertRecipe(s.db, userId, input))
}

/** The recipe and its ingredients, inside a transaction the caller holds. */
export async function insertRecipe(tx: Db, userId: string, input: z.infer<typeof recipeSchema>) {
  const s = store(tx)
  const r = await s.repos.recipes.create(userId, fields(input))
  await s.repos.recipes.setIngredients(r.id, await buildIngredients(tx, userId, r.id, input.ingredients))
  return r
}

export async function updateRecipe(db: Db, userId: string, id: string, input: z.infer<typeof recipeSchema>) {
  await getOwnRecipe(db, userId, id)
  return store(db).tx(async (s) => {
    const r = await s.repos.recipes.update(userId, id, fields(input))
    await s.repos.recipes.setIngredients(id, await buildIngredients(s.db, userId, id, input.ingredients))
    return r
  })
}

export async function getOwnRecipe(db: Db, userId: string, id: string): Promise<{ recipe: Recipe; ingredients: RecipeIngredient[] }> {
  if (!z.uuid().safeParse(id).success) throw notFound('recipe')
  const recipe = await repos(db).recipes.own(userId, id)
  if (!recipe) throw notFound('recipe')
  const ingredients = await repos(db).recipes.ingredientsOf(id)
  return { recipe, ingredients }
}

export async function listRecipes(db: Db, userId: string) {
  const rs = await repos(db).recipes.ofUser(userId)
  if (!rs.length) return []
  const ings = await repos(db).recipes.ingredientsOfMany(rs.map((r) => r.id))
  return rs.map((r) => {
    const own = ings.filter((i) => i.recipeId === r.id).sort((a, b) => a.position - b.position)
    return recipeDto(r, own)
  })
}

export async function deleteRecipe(db: Db, userId: string, id: string) {
  await getOwnRecipe(db, userId, id)
  await repos(db).recipes.remove(userId, id)
}

export function recipeDto(r: Recipe, ings: RecipeIngredient[]) {
  const n = recipeNutrition(r, ings)
  return {
    ...r,
    ingredients: ings.map((i) => ({ id: i.id, foodId: i.foodId, amount: i.amount, unit: i.unit, name: i.snapshot.name, brand: i.snapshot.brand, snapshot: i.snapshot })),
    nutrition: { total: n.total, perServing: n.perServing, flags: n.flags, missing: n.missing, rawWeightG: n.rawWeightG, weightG: n.weightG },
  }
}

/** A recipe frozen as a loggable snapshot (per 100 g if its weight is known, else per portion). */
export function snapshotFromRecipe(r: Recipe, ings: RecipeIngredient[]): FoodSnapshot {
  const n = recipeNutrition(r, ings)
  return {
    foodId: null,
    recipeId: r.id,
    source: 'recipe',
    sourceId: r.id,
    name: r.name,
    brand: null,
    basisUnit: n.basis.basisUnit,
    nutrients: n.basis.nutrients,
    flags: n.basis.flags ?? {},
    density: null,
    servings: n.basis.servings ?? [],
    defaultServingId: n.basis.defaultServingId ?? null,
    packageQuantity: null,
    license: null,
    attribution: 'Recipe calculated from its ingredients',
    capturedFrom: r.updatedAt.toISOString(),
  }
}

// ------------------------------------------------------------- import --

/**
 * A recipe page turned into a draft: each ingredient line matched to a food from the catalogue with
 * an amount the food understands. Lines we cannot place stay in the list for the person to pick.
 * Nothing is saved here; the editor shows the draft and saves it like any recipe.
 */
export async function importRecipeFromUrl(db: Db, userId: string, url: string, locale?: string) {
  const page = await fetchPublicText(url)
  const draft = recipeFromHtml(page.text, page.url)
  if (!draft) throw new HttpError(422, 'no_recipe', 'No recipe found on that page')
  const ingredients = []
  for (const line of draft.ingredients) ingredients.push(await matchLine(db, userId, line, { locale }))
  return { name: draft.name, servings: draft.servings, url: draft.url, ingredients }
}

/** Lines out of a pasted list: bullets, numbering and headings like "For the sauce:" dropped. */
export function pastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-–•*·▢□☐]|\d+[.)、．）])\s*/, '').trim())
    // A single Han character is a whole ingredient (盐, 油, 糖); headings with either colon are not.
    .filter((l) => (l.length > 1 || /^[㐀-鿿豈-﫿]$/.test(l)) && l.length <= 200 && !/[：:]$/.test(l))
    .slice(0, 60)
}

/** A pasted ingredient list in, the same draft as from a link (no name, no servings). */
export async function importRecipeFromText(db: Db, userId: string, text: string, locale?: string) {
  const lines = pastedLines(text)
  if (!lines.length) throw new HttpError(422, 'no_recipe', 'No ingredients in that text')
  const ingredients = []
  for (const line of lines) ingredients.push(await matchLine(db, userId, line, { locale }))
  return { name: '', servings: null, url: null, ingredients }
}
