import { z } from 'zod'
import { offCountryTag } from '@/lib/off-countries'
import { foodDto, searchExternal } from '@/modules/foods/service'
import { withUser } from '@/server/api'
import { body, HttpError, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/** Search a live provider on explicit request (a button, never per keystroke). */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  const input = await body(req, z.object({ provider: z.enum(['off', 'usda']), q: z.string().trim().min(2).max(120), inMyCountry: z.boolean().optional() }))
  // the country is the one saved in the account, not one the request names
  const country = input.inMyCountry ? offCountryTag(user.settings.offCountry) : null
  if (input.inMyCountry && !country) throw new HttpError(400, 'no_country', 'Choose a country in Settings, Open Food Facts first')
  limit('external-search', user.id, LIMITS.externalSearch)
  const items = await searchExternal(db, user.id, input.provider, input.q, country ?? undefined)
  return json({ items: items.map(foodDto) })
})
