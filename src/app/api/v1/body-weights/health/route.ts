import { addHealthWeights, healthWeightsSchema } from '@/modules/analytics/service'
import { once } from '@/server/idempotency'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

/** Weigh-ins the phone read from Apple Health / Health Connect, one per day: `{ items }` → `{ added, updated }`. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  return once(req, db, user.id, async () => json(await addHealthWeights(db, user.id, await body(req, healthWeightsSchema))))
})
