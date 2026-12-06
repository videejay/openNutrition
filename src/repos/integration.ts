// Linked apps: personal access tokens, pairing codes, the openGym link and what they read.
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, not, or } from 'drizzle-orm'
import type { RepoCtx } from '.'

/** the scope that marks a pair_codes row as a sign-in code for another device */
export const DEVICE_SCOPE = 'device:login'

type Tables = typeof import('@/db/schema')
type NewLink = Tables['opengymLinks']['$inferInsert']

export function integrationRepo({ db, dialect, t }: RepoCtx) {
  const tok = t.apiTokens
  const pc = t.pairCodes
  const og = t.opengymLinks
  const bw = t.bodyWeights
  const d = t.diaryEntries
  /** rows that are device sign-in codes */
  const isDevice = () => dialect.jsonArrayHas(pc.scopes, DEVICE_SCOPE)
  return {
    // ------------------------------------------------------------------ tokens --
    async createToken(v: { userId: string; name: string; tokenHash: string; hint: string; scopes: string[] }) {
      const [r] = await dialect.insertReturning(db, tok, v)
      return r
    },
    liveTokens: (userId: string) => db.select().from(tok).where(and(eq(tok.userId, userId), isNull(tok.revokedAt))).orderBy(desc(tok.createdAt)),
    /** false when there was no live token with this id */
    async revokeToken(userId: string, id: string): Promise<boolean> {
      return (await dialect.updateReturning(db, tok, { revokedAt: new Date() }, and(eq(tok.id, id), eq(tok.userId, userId), isNull(tok.revokedAt)))).length > 0
    },

    // ------------------------------------------------------------- pairing codes --
    // pair_codes also holds the sign-in codes for another device (account/deviceCode.ts), told apart
    // by their scope; the pairing functions below never touch those.
    /** Drops expired pairing codes and this person's unused ones. */
    async prunePairCodes(userId: string, now: Date) {
      await db.delete(pc).where(and(not(isDevice()), or(lt(pc.expiresAt, now), and(eq(pc.userId, userId), isNull(pc.usedAt)))))
    },
    /** false when the code hash is taken */
    addPairCode: (v: { userId: string; codeHash: string; scopes: string[]; expiresAt: Date }) => dialect.claim(db, pc, v),
    async pairCode(codeHash: string) {
      const [r] = await db.select().from(pc).where(eq(pc.codeHash, codeHash)).limit(1)
      return r ?? null
    },
    /** Uses the code up; one statement decides, so two redeems cannot both win. */
    async claimPairCode(id: string, now: Date): Promise<boolean> {
      return (await dialect.updateReturning(db, pc, { usedAt: now }, and(eq(pc.id, id), isNull(pc.usedAt), gt(pc.expiresAt, now)))).length > 0
    },
    async linkPairCode(id: string, tokenId: string) {
      await db.update(pc).set({ tokenId }).where(eq(pc.id, id))
    },
    async latestPairCode(userId: string) {
      const [r] = await db.select({ usedAt: pc.usedAt, expiresAt: pc.expiresAt }).from(pc).where(and(eq(pc.userId, userId), not(isDevice()))).orderBy(desc(pc.createdAt)).limit(1)
      return r ?? null
    },

    // ----------------------------------------------------- device sign-in codes --
    /** Drops this person's device codes and every expired one. */
    async dropDeviceCodes(userId: string, now: Date) {
      await db.delete(pc).where(and(isDevice(), or(eq(pc.userId, userId), lt(pc.expiresAt, now))))
    },
    /** Uses a device code up and says whose it is; null when it is wrong, used or expired. */
    async claimDeviceCode(codeHash: string, now: Date): Promise<string | null> {
      const [r] = await dialect.updateReturning(db, pc, { usedAt: now }, and(eq(pc.codeHash, codeHash), isDevice(), isNull(pc.usedAt), gt(pc.expiresAt, now)))
      return r?.userId ?? null
    },

    // ------------------------------------------------------------- what they read --
    mealProtein: (userId: string, from: string, to: string, notSlot: string) =>
      db
        .select({ date: d.date, meal: d.mealSlot, nutrients: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to), ne(d.mealSlot, notSlot))),
    weightsBetween: (userId: string, from: string, to: string) =>
      db
        .select({ date: bw.date, kg: bw.weightKg })
        .from(bw)
        .where(and(eq(bw.userId, userId), gte(bw.date, from), lte(bw.date, to)))
        .orderBy(asc(bw.date)),
    coachEntries: (userId: string, from: string, to: string) =>
      db
        .select({ date: d.date, meal: d.mealSlot, name: d.name, nutrients: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to)))
        .orderBy(d.date, d.position),
    notesBetween: (userId: string, from: string, to: string) => {
      const n = t.dayNotes
      return db.select().from(n).where(and(eq(n.userId, userId), gte(n.date, from), lte(n.date, to)))
    },
    recentCheckIns: (userId: string, limit: number) => db.select().from(t.checkIns).where(eq(t.checkIns.userId, userId)).orderBy(desc(t.checkIns.date)).limit(limit),

    // ---------------------------------------------------------------- openGym --
    async link(userId: string) {
      const [r] = await db.select().from(og).where(eq(og.userId, userId))
      return r ?? null
    },
    putLink: (v: NewLink) => dialect.upsert(db, og, v, { target: og.userId, set: v }),
    async updateLink(userId: string, set: Partial<NewLink>) {
      await db.update(og).set(set).where(eq(og.userId, userId))
    },
    async removeLink(userId: string) {
      await db.delete(og).where(eq(og.userId, userId))
    },
    weightsOf: (userId: string) => db.select().from(bw).where(eq(bw.userId, userId)),
    /** false when the day already has a weight */
    addWeight: (v: { userId: string; date: string; weightKg: number; source: 'opengym' }) => dialect.claim(db, bw, v),
    async setWeight(id: string, weightKg: number) {
      await db.update(bw).set({ weightKg }).where(eq(bw.id, id))
    },
    async removeWeights(ids: string[]) {
      if (ids.length) await db.delete(bw).where(inArray(bw.id, ids))
    },
    async removeImportedWeights(userId: string) {
      await db.delete(bw).where(and(eq(bw.userId, userId), eq(bw.source, 'opengym')))
    },
  }
}
