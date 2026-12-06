import { getDb } from '@/db'
import { repos } from '@/db/store'
import { redeemDeviceCode, redeemDeviceSchema } from '@/modules/account/deviceCode'
import { HttpError, body, clientIp, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'
import { createSession, publicUser, sessionCookie } from '@/server/session'

/** The other device trades the code for a session, like a sign-in (and rate limited like one). */
export const POST = route(async (req) => {
  limit('deviceRedeem', clientIp(req), LIMITS.deviceRedeem)
  const input = await body(req, redeemDeviceSchema)
  const db = await getDb()
  const userId = await redeemDeviceCode(db, input.code)
  const user = await repos(db).account.byId(userId)
  if (!user) throw new HttpError(401, 'invalid_code', 'This code is wrong, used or expired')
  const s = await createSession(db, user.id, req.headers.get('user-agent'))
  return json({ user: publicUser(user) }, { headers: { 'set-cookie': sessionCookie(s.token, s.expiresAt) } })
})
