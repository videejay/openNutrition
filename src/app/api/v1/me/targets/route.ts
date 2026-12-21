import { dayTargetsResolver } from '@/modules/account/dayTargets'
import { setTargets, targetHistory, targetsOn, targetsSchema } from '@/modules/account/service'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

export const GET = route(async (req) => {
  const { db, user } = await withUser(req)
  const history = await targetHistory(db, user.id)
  const today = new URL(req.url).searchParams.get('date') ?? new Date().toISOString().slice(0, 10)
  const day = (await dayTargetsResolver(db, user))(targetsOn(history, today), today)
  // `current` is the target for that day (training or rest day included); `base` the one you set
  return json({ current: day.targets, base: targetsOn(history, today), day: { training: day.training, delta: day.delta, swapped: day.swapped }, history })
})

export const PUT = route(async (req) => {
  const { db, user } = await withUser(req)
  return json({ target: await setTargets(db, user.id, await body(req, targetsSchema)) })
})
