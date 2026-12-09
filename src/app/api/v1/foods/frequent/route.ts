import { z } from 'zod'
import { frequentFoods } from '@/modules/diary/service'
import { withUser } from '@/server/api'
import { HttpError, json, route } from '@/server/http'

/** The foods you log most often (?meal= for one meal), counted up to the client's own ?today=. */
export const GET = route(async (req) => {
  const { db, user } = await withUser(req)
  const q = new URL(req.url).searchParams
  const today = q.get('today') ?? new Date().toISOString().slice(0, 10)
  if (!z.iso.date().safeParse(today).success) throw new HttpError(400, 'invalid_date', 'Use YYYY-MM-DD')
  const meal = q.get('meal') || undefined
  if (meal && !/^[a-z0-9_-]{1,32}$/.test(meal)) throw new HttpError(400, 'invalid_meal', 'Unknown meal')
  return json({ items: await frequentFoods(db, user.id, { today, meal }) })
})
