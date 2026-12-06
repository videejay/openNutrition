import { createDeviceCode } from '@/modules/account/deviceCode'
import { withUser } from '@/server/api'
import { json, route } from '@/server/http'

/** A signed-in device asks for a one-time code to sign in another device (#7). */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  return json(await createDeviceCode(db, user.id))
})
