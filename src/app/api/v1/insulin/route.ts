import { parseRange } from '@/modules/analytics/service'
import { addDose, doseSchema, listDoses } from '@/modules/insulin/service'
import { once } from '@/server/idempotency'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

/** The insulin doses of a range (`from`, `to`), newest first. */
export const GET = route(async (req) => {
  const { db, user } = await withUser(req)
  const { from, to } = parseRange(new URL(req.url).searchParams)
  return json({ items: await listDoses(db, user.id, from, to) })
})

export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  return once(req, db, user.id, async () => json({ item: await addDose(db, user.id, await body(req, doseSchema)) }, { status: 201 }))
})
