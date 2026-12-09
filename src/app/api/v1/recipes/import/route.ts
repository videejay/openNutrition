import { z } from 'zod'
import { importRecipeFromText, importRecipeFromUrl } from '@/modules/recipes/service'
import { withUser } from '@/server/api'
import { body, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/** A recipe link or a pasted ingredient list in, a draft out (nothing saved): ingredients matched to foods where we can. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  limit('recipe-import', user.id, LIMITS.externalSearch)
  const input = await body(req, z.union([z.object({ url: z.string().trim().min(8).max(2000) }), z.object({ text: z.string().trim().min(2).max(20000) })]))
  return json('url' in input ? await importRecipeFromUrl(db, user.id, input.url, user.locale) : await importRecipeFromText(db, user.id, input.text, user.locale))
})
