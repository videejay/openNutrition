import { daySwapSchema, swapDay } from '@/modules/account/dayTargets'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

/** Swap one day to training or rest over the schedule (#91); kind null puts it back. */
export const PUT = route(async (req) => {
  const { db, user } = await withUser(req)
  return json(await swapDay(db, user, await body(req, daySwapSchema)))
})
