// The integration boundary for other apps (first candidate: openGym). Access is by personal
// access token with explicit scopes, created by the user in Settings. Tokens are shown once
// and stored hashed. See docs/integration-opengym.md for the contract.

import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { Db } from '@/db'
import { repos } from '@/db/store'
import { HttpError, notFound } from '@/server/http'
import { newToken, sha256, type User } from '@/server/session'
import { history, listMeasurements } from '../analytics/service'
import { training } from './opengym'
import { liftTrends, proteinFeedings } from '@/lib/training'
import { DRINKS_SLOT } from '../diary/service'
import { DEVICE_SCOPE } from '../account/deviceCode'

export const SCOPES = {
  'summary:read': 'Daily nutrition totals, protein meals per day, body weight and your fasting timer (start and goal only; no individual foods, no photos)',
  'coach:read': 'A coach\'s read-only view: daily totals, the foods eaten, day notes, body weight, measurements, check-ins and openGym sessions with lift trends (no photos, nothing can be changed)',
} as const
export type Scope = keyof typeof SCOPES

/**
 * The scopes a person may put on a token they create themselves in Settings (POST /me/tokens).
 * An explicit list, not "every key of SCOPES": a scope added later for some other flow is not
 * self-grantable until it is listed here. Both are read-only; nothing here can change data.
 */
export const SELF_GRANTABLE_SCOPES = ['summary:read', 'coach:read'] as const satisfies readonly Scope[]

export const tokenSchema = z.object({
  name: z.string().trim().min(1).max(60),
  // unknown or not self-grantable scopes answer 400; duplicates collapse to one
  scopes: z
    .array(z.enum(SELF_GRANTABLE_SCOPES))
    .min(1)
    .max(SELF_GRANTABLE_SCOPES.length * 2)
    .transform((s) => SELF_GRANTABLE_SCOPES.filter((x) => s.includes(x)) as Scope[]),
})

export async function createToken(db: Db, userId: string, input: { name: string; scopes: Scope[] }) {
  const token = `on_${newToken()}`
  const row = await repos(db).integration.createToken({ userId, name: input.name, tokenHash: sha256(token), hint: token.slice(-4), scopes: input.scopes })
  const { tokenHash: _h, ...rest } = row
  return { token, record: rest }
}

export async function listTokens(db: Db, userId: string) {
  const rows = await repos(db).integration.liveTokens(userId)
  return rows.map(({ tokenHash: _h, ...r }) => r)
}

export async function revokeToken(db: Db, userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound('token')
  if (!(await repos(db).integration.revokeToken(userId, id))) throw notFound('token')
}

/* ------------------------------------------------------------------ pairing codes ---- */

/** Same alphabet as openGym's own pairing codes: no 0/O, 1/I. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const PAIR_CODE_TTL_MS = 10 * 60_000
const PAIR_SCOPES: Scope[] = ['summary:read']

const normalizeCode = (raw: string) => raw.replace(/[\s-]/g, '').toUpperCase()

/**
 * A fresh pairing code for linking openGym: 8 characters, ten minutes, single use, scope
 * summary:read. Stored hashed; a new code replaces this person's earlier unused ones.
 */
export async function createPairCode(db: Db, userId: string, now = new Date()) {
  // codes that can no longer be used are only noise: drop them (used ones keep their token link
  // until they expire, then they go too)
  await repos(db).integration.prunePairCodes(userId, now)
  for (let attempt = 0; ; attempt++) {
    const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
    const expiresAt = new Date(now.getTime() + PAIR_CODE_TTL_MS)
    if (await repos(db).integration.addPairCode({ userId, codeHash: sha256(code), scopes: PAIR_SCOPES, expiresAt })) return { code, expiresAt: expiresAt.toISOString(), scopes: PAIR_SCOPES }
    if (attempt > 4) throw new HttpError(503, 'busy', 'Try again')
  }
}

export const redeemSchema = z.object({
  code: z.string().trim().min(1).max(40),
  app: z.string().trim().min(1).max(40).default('opengym'),
  scopes: z.array(z.string().max(40)).max(8).optional(),
})

const APP_NAMES: Record<string, string> = { opengym: 'openGym', openrunning: 'openRunning' }

/**
 * Trade a pairing code for a token. Wrong, expired or used codes answer 401 (openGym says "the
 * code did not work"); asking for more than the code allows answers 400. The code is marked used
 * in the same statement that checks it, so two redeems of one code cannot both win.
 */
export async function redeemPairCode(db: Db, input: z.infer<typeof redeemSchema>, now = new Date()) {
  const code = normalizeCode(input.code)
  const bad = () => new HttpError(401, 'invalid_code', 'This code is wrong, used or expired')
  if (!/^[A-Z0-9]{6,12}$/.test(code)) throw bad()
  const hash = sha256(code)
  const found = await repos(db).integration.pairCode(hash)
  // a sign-in code for a device is never an app token
  if (!found || found.usedAt || found.expiresAt <= now || found.scopes.includes(DEVICE_SCOPE)) throw bad()
  const asked = input.scopes ?? found.scopes
  if (!asked.length || asked.some((s) => !found.scopes.includes(s))) throw new HttpError(400, 'invalid_scope', 'This code does not allow these scopes')
  if (!(await repos(db).integration.claimPairCode(found.id, now))) throw bad()
  const name = APP_NAMES[input.app.toLowerCase()] ?? input.app
  const { token, record } = await createToken(db, found.userId, { name, scopes: asked as Scope[] })
  await repos(db).integration.linkPairCode(found.id, record.id)
  return { token, scopes: asked }
}

/** Whether the code shown in Settings has been redeemed yet (the screen polls it). */
export async function pairCodeStatus(db: Db, userId: string, now = new Date()) {
  const row = await repos(db).integration.latestPairCode(userId)
  if (!row) return { state: 'none' as const }
  if (row.usedAt) return { state: 'used' as const }
  return { state: row.expiresAt <= now ? ('expired' as const) : ('waiting' as const) }
}

/* ------------------------------------------------------------------------ summary ---- */

/**
 * Protein meals per day, as Today counts them: the meals (drinks excluded) that reached the
 * protein-meal threshold (0.4 g per kg of the latest weigh-in in the 90 days before, at least
 * 20 g; without a weight a quarter of that day's protein target). Days with neither get no count:
 * openGym never guesses one.
 */
async function proteinMealsByDay(db: Db, user: User, from: string, to: string, targets: Map<string, number | null>) {
  const rows = await repos(db).integration.mealProtein(user.id, from, to, DRINKS_SLOT)
  const perMeal = new Map<string, Map<string, number>>()
  for (const r of rows) {
    const m = perMeal.get(r.date) ?? new Map<string, number>()
    m.set(r.meal, (m.get(r.meal) ?? 0) + (r.nutrients.protein ?? 0))
    perMeal.set(r.date, m)
  }
  const since = new Date(Date.parse(from + 'T12:00:00Z') - 90 * 86_400_000).toISOString().slice(0, 10)
  const weights = await repos(db).integration.weightsBetween(user.id, since, to)
  const out = new Map<string, number>()
  const slots = user.settings.mealSlots.length
  let wi = -1
  for (const [date, meals] of [...perMeal.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    while (wi + 1 < weights.length && weights[wi + 1].date <= date) wi++
    const w = wi >= 0 && weights[wi].date >= new Date(Date.parse(date + 'T12:00:00Z') - 90 * 86_400_000).toISOString().slice(0, 10) ? weights[wi].kg : null
    const target = targets.get(date) ?? undefined
    if (!w && !target) continue
    out.set(date, Math.min(12, proteinFeedings([...meals.values()], w, target, slots).count))
  }
  return out
}

/**
 * The fasting timer for linked apps, or undefined when it is off: the goal, the running fast, the
 * last one and, when no fast runs, the eating window it leaves (end of the last fast plus 24 minus
 * the goal hours). Start and goal only: nothing about food.
 */
export function fastingSummary(f: User['settings']['fasting']) {
  if (!f?.enabled) return undefined
  const last = f.past[0] ?? null
  let window: { opensAt: string; closesAt: string } | undefined
  if (!f.startedAt && last && f.goalHours < 24) {
    const end = Date.parse(last.end)
    if (Number.isFinite(end)) window = { opensAt: new Date(end).toISOString(), closesAt: new Date(end + (24 - f.goalHours) * 3_600_000).toISOString() }
  }
  return { enabled: true, goalHours: f.goalHours, startedAt: f.startedAt ?? null, last: last ? { start: last.start, end: last.end } : null, ...(window ? { window } : {}) }
}

/** Contract v1 of the shareable summary. Additive changes only; breaking changes get /api/v2. */
export async function summaryV1(db: Db, user: User, from: string, to: string) {
  const h = await history(db, user, from, to)
  const pm = await proteinMealsByDay(db, user, from, to, new Map(h.days.map((d) => [d.date, d.targets?.protein ?? null])))
  const fasting = fastingSummary(user.settings.fasting)
  return {
    schema: 'opennutrition.summary.v1',
    subject: { id: user.id },
    range: { from, to },
    units: { energy: 'kcal', mass: 'g', weight: 'kg' },
    days: h.days
      .filter((d) => d.logged)
      .map((d) => ({
        date: d.date,
        energy: d.food.energy ?? null,
        protein: d.food.protein ?? null,
        carbohydrate: d.food.carbohydrate ?? null,
        fat: d.food.fat ?? null,
        fibre: d.food.fibre ?? null,
        complete: !d.incomplete,
        estimatedShare: d.estimatedShare,
        targets: d.targets ? { energy: d.targets.energy ?? null, protein: d.targets.protein ?? null, fibre: d.targets.fibre ?? null } : null,
        // left out (never null) when it cannot be counted: openGym reads a null as zero meals
        ...(pm.has(d.date) ? { proteinMeals: pm.get(d.date)! } : {}),
      })),
    bodyWeights: h.bodyWeights,
    ...(fasting ? { fasting } : {}),
  }
}

/**
 * What a coach sees through a share link (scope coach:read): the person's first name, each day's
 * totals against that day's targets, the foods (name, meal, energy, protein), weigh-ins and the
 * last check-ins. Read-only by construction: the token cannot reach any write route.
 */
export async function coachView(db: Db, user: User, from: string, to: string) {
  const h = await history(db, user, from, to)
  const entries = await repos(db).integration.coachEntries(user.id, from, to)
  const meals = new Map(user.settings.mealSlots.map((m) => [m.id, m.name]))
  const notes = new Map((await repos(db).integration.notesBetween(user.id, from, to)).map((n) => [n.date, n.text]))
  const recentCheckIns = await repos(db).integration.recentCheckIns(user.id, 8)
  // openGym, when linked: what was trained each day and whether the lifts hold up (no exercise details)
  const og = await training(db, user.id, new Date(Date.parse(to + 'T12:00:00Z') - 34 * 86_400_000).toISOString().slice(0, 10), to)
  return {
    schema: 'opennutrition.coach.v1',
    name: user.displayName.split(' ')[0],
    range: { from, to },
    days: h.days.map((d) => ({
      date: d.date,
      logged: d.logged,
      note: notes.get(d.date) ?? null,
      energy: d.food.energy ?? null,
      protein: d.food.protein ?? null,
      carbohydrate: d.food.carbohydrate ?? null,
      fat: d.food.fat ?? null,
      targets: d.targets ? { energy: d.targets.energy ?? null, protein: d.targets.protein ?? null } : null,
      foods: entries
        .filter((e) => e.date === d.date)
        .map((e) => ({ meal: meals.get(e.meal) ?? (e.meal === 'drinks' ? 'Drinks' : e.meal), name: e.name, energy: e.nutrients.energy ?? null, protein: e.nutrients.protein ?? null })),
      training: og.workouts.filter((w) => w.d === d.date && w.d >= from).map((w) => ({ name: w.name, minutes: w.minutes, sets: w.sets, volumeKg: w.volumeKg ?? null })),
    })),
    lifts: og.linked ? liftTrends(og.workouts, to).map(({ key, name, before, now, pct }) => ({ key, name, before, now, pct })) : [],
    weights: h.bodyWeights.map((w) => ({ date: w.date, kg: w.weightKg })),
    measurements: (await listMeasurements(db, user.id, from, to)).map(({ id: _i, ...m }) => m),
    checkIns: recentCheckIns.map((c) => ({ date: c.date, tdee: c.tdee, status: c.status, energy: c.applied?.energy ?? null })),
  }
}
