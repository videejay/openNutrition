import { addHealthDoses, healthDosesSchema } from '@/modules/insulin/service'
import { once } from '@/server/idempotency'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

/** Doses the phone read from Apple Health (each sample once): `{ items }` → `{ added }`. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  return once(req, db, user.id, async () => json(await addHealthDoses(db, user.id, await body(req, healthDosesSchema))))
})
