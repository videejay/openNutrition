import { createPairCode, pairCodeStatus } from '@/modules/integration/service'
import { withUser } from '@/server/api'
import { integrationOrigins, json, route } from '@/server/http'

/** A pairing code for linking openGym (session only: a token cannot mint more tokens). */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  // which openGym web addresses may call back (CORS): Settings warns when there are none (#25)
  return json({ ...(await createPairCode(db, user.id)), origins: [...integrationOrigins()] }, { status: 201 })
})

/** Whether the latest code was redeemed yet, so Settings can say "Linked". */
export const GET = route(async (req) => {
  const { db, user } = await withUser(req)
  return json(await pairCodeStatus(db, user.id))
})
