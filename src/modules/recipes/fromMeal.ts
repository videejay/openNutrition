// "Make a recipe" from a meal (#53): the foods of a meal become a recipe's ingredients, and the
// recipe can take their place in the diary, one portion where the first of them was. All in one
// transaction: the recipe is not saved when the meal changed in the meantime.
import { z } from 'zod'
import type { Db } from '@/db'
import { store } from '@/db/store'
import { HttpError } from '@/server/http'
import type { User } from '@/server/session'
import { addEntry } from '../diary/service'
import { insertRecipe, recipeSchema } from './service'

export const replaceSchema = z.object({
  date: z.iso.date(),
  mealSlot: z.string().min(1).max(32),
  entryIds: z.array(z.uuid()).min(1).max(60),
})

export async function recipeReplacingEntries(db: Db, user: User, input: z.infer<typeof recipeSchema>, replace: z.infer<typeof replaceSchema>) {
  return store(db).tx(async (s) => {
    const ids = [...new Set(replace.entryIds)]
    const old = await s.repos.diary.inMeal(user.id, replace.date, replace.mealSlot, ids)
    if (old.length !== ids.length) throw new HttpError(409, 'meal_changed', 'That meal changed in the meantime')
    const recipe = await insertRecipe(s.db, user.id, input)
    await s.repos.diary.removeMany(user.id, ids)
    const entry = await addEntry(s.db, user, { date: replace.date, mealSlot: replace.mealSlot, recipeId: recipe.id, amount: 1, unit: 'serving', sourceKind: 'recipe', estimated: false })
    await s.repos.diary.update(user.id, entry.id, { position: Math.min(...old.map((o) => o.position)) })
    return { recipe, entryId: entry.id }
  })
}
