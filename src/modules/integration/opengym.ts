// Body weight from openGym. The link uses openGym's own pairing: the user creates a pairing
// code in openGym (Settings, Account, "Pair the mobile app"), enters it here, and this server
// redeems it for the session token a paired phone would get. With it, sync reads the openGym
// state and copies the weigh-ins into body_weights as source 'opengym'. Rules: a weight you
// entered here yourself is never overwritten; imported rows follow openGym (changed values are
// updated, weigh-ins removed there are removed here). openGym is never written to.

import { PLAN_DAYS } from '@/lib/dayTargets'
import { LIFTS, e1rm, type LiftBest } from '@/lib/training'
import { z } from 'zod'
import type { Db } from '@/db'
import type { OpenGymWorkout } from '@/db/schema'
import { repos } from '@/db/store'
import { config } from '@/server/config'
import { HttpError } from '@/server/http'

const TIMEOUT = 6000
const STALE_MS = 3 * 60 * 60 * 1000

export const connectSchema = z.object({
  baseUrl: z.string().trim().max(300),
  code: z.string().trim().min(6).max(16),
})

export function normalizeBase(raw: string): string {
  let s = raw.trim()
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new HttpError(400, 'invalid_url', 'That does not look like a web address')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'invalid_url', 'Use an http(s) address')
  // in production only https (an openGym server is public or behind TLS anyway), so the
  // server cannot be pointed at plain-http services on its own network
  if (u.protocol !== 'https:' && process.env.NODE_ENV === 'production' && u.origin !== safeConfigured()) throw new HttpError(400, 'invalid_url', 'Use an https address')
  return u.origin
}

async function get(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' })
  } catch {
    throw new HttpError(502, 'opengym_unreachable', 'openGym did not answer')
  }
}

/** True when the server at `base` answers like an openGym API (public health + config shape). */
function safeConfigured(): string | null {
  try {
    return config().OPENGYM_URL ? new URL(config().OPENGYM_URL!.includes('://') ? config().OPENGYM_URL! : 'https://' + config().OPENGYM_URL).origin : null
  } catch {
    return null
  }
}

export async function isOpenGym(base: string): Promise<boolean> {
  try {
    const [h, c] = await Promise.all([get(base + '/api/health'), get(base + '/api/config')])
    if (!h.ok || !c.ok) return false
    const health = (await h.json()) as Record<string, unknown>
    const cfg = (await c.json()) as Record<string, unknown>
    return health.ok === true && typeof health.users === 'number' && 'writable' in health && typeof cfg.invite_only === 'boolean'
  } catch {
    return false
  }
}

/** Where openGym probably lives: OPENGYM_URL, then gym./opengym. next to this server's own domain. */
export function candidates(appUrl = config().APP_URL, configured = config().OPENGYM_URL): string[] {
  const out: string[] = []
  if (configured) out.push(configured)
  try {
    const host = new URL(appUrl).hostname
    // an IP address has no domain to put gym. in front of (192.168.1.20 gave https://gym.168.1.20, #28)
    const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')
    const parts = host.split('.')
    const domain = parts.length > 2 ? parts.slice(1).join('.') : host
    if (!isIp && domain.includes('.')) out.push(`https://gym.${domain}`, `https://opengym.${domain}`, `https://app.opengym.ch`)
  } catch {}
  // a guess that is no valid address is left out, never an error for the whole request
  const ok: string[] = []
  for (const u of out) {
    try {
      ok.push(normalizeBase(u))
    } catch {}
  }
  return [...new Set(ok)]
}

export async function discover(): Promise<string | null> {
  for (const base of candidates()) if (await isOpenGym(base)) return base
  return null
}

export async function status(db: Db, userId: string) {
  const link = await repos(db).integration.link(userId)
  if (!link) return { linked: false as const, suggestion: candidates()[0] ?? null }
  return { linked: true as const, baseUrl: link.baseUrl, remoteName: link.remoteName, lastSyncAt: link.lastSyncAt, lastError: link.lastError, imported: link.imported }
}

export async function connect(db: Db, userId: string, input: z.infer<typeof connectSchema>) {
  const base = normalizeBase(input.baseUrl)
  if (!(await isOpenGym(base))) throw new HttpError(400, 'not_opengym', 'No openGym server found at this address')
  const r = await get(base + '/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: input.code.toUpperCase().replace(/\s+/g, '') }) })
  if (!r.ok) throw new HttpError(400, 'pair_invalid', 'openGym did not accept this code. Codes work once and for 5 minutes.')
  const body = (await r.json()) as { token?: string; user?: { name?: string } }
  if (!body.token) throw new HttpError(502, 'pair_invalid', 'openGym sent no token')
  const values = { userId, baseUrl: base, token: body.token, remoteName: body.user?.name ?? null, lastError: null, lastSyncAt: null, imported: 0 }
  await repos(db).integration.putLink(values)
  return sync(db, userId)
}

export async function disconnect(db: Db, userId: string, removeImported: boolean) {
  await repos(db).integration.removeLink(userId)
  if (removeImported) await repos(db).integration.removeImportedWeights(userId)
}

interface Remote {
  state: {
    bodyweight?: { d?: unknown; w?: unknown }[]
    unit?: unknown
    targetW?: unknown
    workouts?: { d?: unknown; name?: unknown; start?: unknown; end?: unknown; prs?: unknown; entries?: { id?: unknown; sets?: { done?: unknown; w?: unknown; r?: unknown; phase?: unknown }[] }[] }[]
    customEx?: { id?: unknown; name?: unknown }[]
    routines?: { id?: unknown; name?: unknown }[]
    week?: Record<string, unknown>
    dayPlan?: Record<string, unknown>
  } | null
}

/** Completed workouts as day summaries (the last 400 days), newest last. */
export function remoteWorkouts(data: Remote, today = new Date().toISOString().slice(0, 10)): OpenGymWorkout[] {
  const cutoff = new Date(Date.parse(today + 'T12:00:00Z') - 400 * 86_400_000).toISOString().slice(0, 10)
  const out: OpenGymWorkout[] = []
  const lb = data.state?.unit === 'lb'
  const own = new Map<string, string>()
  for (const c of data.state?.customEx ?? []) if (typeof c?.id === 'string' && typeof c.name === 'string' && c.name.trim()) own.set(c.id, c.name.trim().slice(0, 60))
  for (const w of data.state?.workouts ?? []) {
    if (typeof w?.d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(w.d) || w.d < cutoff) continue
    const minutes = typeof w.start === 'number' && typeof w.end === 'number' && w.end > w.start ? Math.round((w.end - w.start) / 60_000) : null
    let sets = 0
    let volume = 0
    const best = new Map<string, LiftBest>()
    for (const e of w.entries ?? []) {
      const id = typeof e?.id === 'string' ? e.id : null
      const key = id ? (LIFTS[id] ?? null) : null
      const name = id && !key ? (own.get(id) ?? null) : null
      for (const x of e?.sets ?? []) {
        if (x?.done === false) continue
        sets++
        // working sets only: warm-ups are not training volume and not a strength estimate
        if (x?.phase === 'warmup' || typeof x?.w !== 'number' || typeof x?.r !== 'number') continue
        const kg = lb ? x.w * 0.45359237 : x.w
        if (!(kg > 0) || !(x.r > 0) || kg > 1000 || x.r > 100) continue
        volume += kg * x.r
        const est = id && (key || name) ? e1rm(kg, x.r) : null
        if (est && id && est > (best.get(id)?.e1rm ?? 0)) best.set(id, { id, key, name, e1rm: Math.round(est * 10) / 10 })
      }
    }
    out.push({
      d: w.d,
      name: typeof w.name === 'string' && w.name.trim() ? w.name.trim().slice(0, 60) : 'Workout',
      minutes: minutes && minutes < 600 ? minutes : null,
      sets,
      prs: Array.isArray(w.prs) ? w.prs.length : 0,
      ...(volume > 0 ? { volumeKg: Math.round(volume) } : {}),
      ...(best.size ? { lifts: [...best.values()] } : {}),
      ...(typeof w.end === 'number' && w.end > 0 ? { endMs: w.end } : {}),
    })
  }
  return out.sort((a, b) => a.d.localeCompare(b.d))
}

/** What openGym plans for the next two weeks: a day override, else the weekly plan. */
export function remotePlan(data: Remote, today = new Date().toISOString().slice(0, 10)): Record<string, string> {
  const names = new Map((data.state?.routines ?? []).filter((r) => typeof r?.id === 'string').map((r) => [r.id as string, typeof r.name === 'string' ? r.name.slice(0, 60) : 'Workout']))
  const plan: Record<string, string> = {}
  for (let i = 0; i < PLAN_DAYS; i++) {
    const date = new Date(Date.parse(today + 'T12:00:00Z') + i * 86_400_000)
    const iso = date.toISOString().slice(0, 10)
    // openGym keeps one routine id per day in old states and a list of them since 1.3.6
    const ids = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    const over = ids(data.state?.dayPlan?.[iso])
    const day = over.length ? over : ids(data.state?.week?.[String(date.getUTCDay())])
    const known = day.filter((id) => names.has(id)).map((id) => names.get(id)!)
    if (known.length) plan[iso] = known.join(' + ').slice(0, 80)
    else if (day.includes('rest')) plan[iso] = 'rest'
  }
  return plan
}

/** openGym's weight goal (settings `targetW`, in the account's unit) in kg, or null when unset. */
export function remoteGoal(data: Remote): number | null {
  const w = data.state?.targetW
  if (typeof w !== 'number' || !(w > 0)) return null
  const kg = data.state?.unit === 'lb' ? w * 0.45359237 : w
  return kg >= 20 && kg <= 400 ? Math.round(kg * 10) / 10 : null
}

/** openGym weigh-ins as one weight per day in kg (the last entry of a day wins). */
export function remoteWeights(data: Remote): Map<string, number> {
  const out = new Map<string, number>()
  const lb = data.state?.unit === 'lb'
  for (const e of data.state?.bodyweight ?? []) {
    if (typeof e?.d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.d) || typeof e.w !== 'number' || !(e.w > 0)) continue
    const kg = lb ? e.w * 0.45359237 : e.w
    if (kg < 20 || kg > 400) continue
    out.set(e.d, Math.round(kg * 100) / 100)
  }
  return out
}

const inFlight = new Map<string, Promise<Awaited<ReturnType<typeof runSync>>>>()
const lastAttempt = new Map<string, number>()
const RETRY_MS = 15 * 60 * 1000

/** One sync per user at a time: a second caller waits for the running one. */
export function sync(db: Db, userId: string) {
  const running = inFlight.get(userId)
  if (running) return running
  lastAttempt.set(userId, Date.now())
  const p = runSync(db, userId).finally(() => inFlight.delete(userId))
  inFlight.set(userId, p)
  return p
}

async function runSync(db: Db, userId: string) {
  const og = repos(db).integration
  const link = await og.link(userId)
  if (!link) throw new HttpError(404, 'not_linked', 'openGym is not connected')
  const auth = { authorization: `Bearer ${link.token}`, accept: 'application/json' }
  try {
    // a paired token is renewed by /api/me once it is past half its life
    const me = await get(link.baseUrl + '/api/me', { headers: auth })
    if (me.status === 401) throw new HttpError(401, 'opengym_signed_out', 'openGym ended this connection. Pair again.')
    const meBody = (await me.json().catch(() => ({}))) as { token?: string; user?: { name?: string } }
    const token = meBody.token ?? link.token
    const r = await get(link.baseUrl + '/api/data', { headers: { ...auth, authorization: `Bearer ${token}` } })
    if (!r.ok) throw new HttpError(502, 'opengym_error', `openGym answered HTTP ${r.status}`)
    const body = (await r.json()) as Remote
    const remote = remoteWeights(body)
    await syncGoal(db, userId, remoteGoal(body))
    await og.updateLink(userId, { workouts: remoteWorkouts(body), plan: remotePlan(body) })

    const local = await og.weightsOf(userId)
    const byDate = new Map(local.map((w) => [w.date, w]))
    let changed = 0
    for (const [date, kg] of remote) {
      const cur = byDate.get(date)
      if (!cur) {
        if (await og.addWeight({ userId, date, weightKg: kg, source: 'opengym' })) changed++
      } else if (cur.source === 'opengym' && Math.abs(cur.weightKg - kg) > 0.001) {
        await og.setWeight(cur.id, kg)
        changed++
      }
    }
    const gone = local.filter((w) => w.source === 'opengym' && !remote.has(w.date)).map((w) => w.id)
    await og.removeWeights(gone)
    await og.updateLink(userId, { token, remoteName: meBody.user?.name ?? link.remoteName, lastSyncAt: new Date(), lastError: null, imported: [...remote.keys()].filter((d) => byDate.get(d)?.source !== 'manual').length })
    return { ...(await status(db, userId)), changed, removed: gone.length }
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : 'Sync failed'
    await og.updateLink(userId, { lastError: msg })
    throw e
  }
}

/**
 * openGym's weight goal is the one that counts while linked: it replaces the goal here, and
 * clearing it there clears a goal that came from openGym (a goal set here stays).
 */
async function syncGoal(db: Db, userId: string, goalKg: number | null) {
  const account = repos(db).account
  const u = await account.byId(userId)
  if (!u) return
  const s = u.settings
  if (goalKg !== null && (s.targetWeightKg !== goalKg || s.targetWeightSource !== 'opengym'))
    await account.updateUser(userId, { settings: { ...s, targetWeightKg: goalKg, targetWeightSource: 'opengym' } })
  else if (goalKg === null && s.targetWeightSource === 'opengym')
    await account.updateUser(userId, { settings: { ...s, targetWeightKg: null, targetWeightSource: undefined } })
}

/** Training days for the diary: completed workouts in a range and the plan from today on. */
export async function training(db: Db, userId: string, from: string, to: string) {
  const link = await repos(db).integration.link(userId)
  if (!link) return { linked: false, workouts: [], plan: {} }
  return { linked: true, workouts: link.workouts.filter((w) => w.d >= from && w.d <= to), plan: link.plan }
}

/** Sync quietly when the last one is older than a few hours (used when charts are opened). */
export async function syncIfStale(db: Db, userId: string): Promise<void> {
  const link = await repos(db).integration.link(userId)
  if (!link) return
  if (link.lastSyncAt && Date.now() - link.lastSyncAt.getTime() < STALE_MS) return
  // after a failed try, wait before the next one, so pages do not stall while openGym is down
  const tried = lastAttempt.get(userId)
  if (tried && Date.now() - tried < RETRY_MS) return
  await sync(db, userId).catch(() => {})
}
