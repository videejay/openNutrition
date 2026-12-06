// Sign in on another device with a one-time code (#7), like openGym's device links. Passkeys do not
// work in the phone apps for a self-hosted server (a WebView only gets passkeys for its own
// associated domains), so a signed-in device shows a code and the app trades it for a session.
//
// The codes live in pair_codes with the scope 'device:login' (no new table): 12 characters from the
// pairing alphabet (60 bits), typed as XXXX-XXXX-XXXX, stored only as a SHA-256, ten minutes, single
// use, one per person (a new code replaces the one before). Pairing codes for openGym are 8
// characters and can never be redeemed here, nor a device code there (integration/service.ts).
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { Db } from '@/db'
import { repos } from '@/db/store'
import { DEVICE_SCOPE } from '@/repos/integration'
import { HttpError } from '@/server/http'
import { sha256 } from '@/server/session'

export { DEVICE_SCOPE }
export const DEVICE_CODE_TTL_MS = 10 * 60_000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const LENGTH = 12

const clean = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
const hashOf = (code: string) => sha256('device:' + clean(code))

export const redeemDeviceSchema = z.object({ code: z.string().trim().min(1).max(40) })

/** A fresh code for this person; any earlier device code of theirs stops working. */
export async function createDeviceCode(db: Db, userId: string, now = new Date()) {
  const r = repos(db).integration
  await r.dropDeviceCodes(userId, now)
  for (let attempt = 0; ; attempt++) {
    const raw = Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    const code = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`
    const expiresAt = new Date(now.getTime() + DEVICE_CODE_TTL_MS)
    if (await r.addPairCode({ userId, codeHash: hashOf(raw), scopes: [DEVICE_SCOPE], expiresAt })) return { code, expiresAt: expiresAt.toISOString() }
    if (attempt > 4) throw new HttpError(503, 'busy', 'Try again')
  }
}

/**
 * Trade a code for the user id it belongs to. Wrong, used or expired codes answer 401; the code
 * is marked used in the same statement that checks it, so two devices cannot both win.
 */
export async function redeemDeviceCode(db: Db, raw: string, now = new Date()): Promise<string> {
  const code = clean(raw)
  const bad = () => new HttpError(401, 'invalid_code', 'This code is wrong, used or expired')
  if (code.length !== LENGTH) throw bad()
  const userId = await repos(db).integration.claimDeviceCode(hashOf(code), now)
  if (!userId) throw bad()
  return userId
}
