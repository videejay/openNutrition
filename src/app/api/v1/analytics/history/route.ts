import { repos } from '@/db/store'
import { history, parseHistoryRange } from '@/modules/analytics/service'
import { syncIfStale } from '@/modules/integration/opengym'
import { withUser } from '@/server/api'
import { json, route } from '@/server/http'

export const GET = route(async (req) => {
  const { db, user } = await withUser(req)
  const { from, to } = await parseHistoryRange(db, user.id, new URL(req.url).searchParams)
  // linked openGym weigh-ins (and its weight goal) are refreshed when the charts are opened,
  // at most every few hours; the goal is read back afterwards so the chart shows the synced one
  await syncIfStale(db, user.id)
  const fresh = await repos(db).account.byId(user.id)
  const s = fresh?.settings ?? user.settings
  return json({ ...(await history(db, user, from, to)), weightGoal: s.targetWeightKg ? { kg: s.targetWeightKg, source: s.targetWeightSource ?? 'manual' } : null })
})
