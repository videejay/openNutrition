// Accounts: users, their targets, invites, the data export and deleting an account.
import { and, asc, count, countDistinct, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm'
import type { MacroTargets } from '@/db/schema'
import type { RepoCtx } from '.'

type NewUser = typeof import('@/db/schema').users.$inferInsert

export function accountRepo({ db, dialect, t, tx }: RepoCtx) {
  const u = t.users
  const inv = t.invites
  const nt = t.nutritionTargets
  return {
    // ------------------------------------------------------------------- users --
    async userCount(): Promise<number> {
      const [r] = await db.select({ n: count() }).from(u)
      return Number(r?.n ?? 0)
    },
    async byEmail(email: string) {
      const [r] = await db.select().from(u).where(eq(u.email, email)).limit(1)
      return r ?? null
    },
    async byId(id: string) {
      const [r] = await db.select().from(u).where(eq(u.id, id)).limit(1)
      return r ?? null
    },
    async createUser(values: NewUser) {
      const [r] = await dialect.insertReturning(db, u, values)
      return r
    },
    /** For a server without sign-in: inserts unless the address is taken. */
    createUserIfAbsent: (values: NewUser) => dialect.insertOrIgnore(db, u, values),
    /** The admin first, then the oldest account. */
    async firstAdminOrOldest() {
      const [r] = await db
        .select()
        .from(u)
        .orderBy(sql`case when ${u.role} = 'admin' then 0 else 1 end`, asc(u.createdAt), asc(u.id))
        .limit(1)
      return r ?? null
    },
    /** Which of these ids are accounts on this server. */
    async existingIds(ids: string[]): Promise<string[]> {
      if (!ids.length) return []
      return (await db.select({ id: u.id }).from(u).where(inArray(u.id, ids))).map((r) => r.id)
    },
    /** What an account has set up so far (counts only, for the "getting started" card). */
    async progress(userId: string) {
      const d = t.diaryEntries
      const n = async (table: typeof t.bodyWeights | typeof t.passkeys | typeof t.userImports | typeof t.opengymLinks) => {
        const [r] = await db.select({ n: count() }).from(table).where(eq(table.userId, userId))
        return Number(r?.n ?? 0)
      }
      const [[e], weights, passkeys, imports, opengym] = await Promise.all([
        db.select({ n: count(), days: countDistinct(d.date) }).from(d).where(eq(d.userId, userId)),
        n(t.bodyWeights),
        n(t.passkeys),
        n(t.userImports),
        n(t.opengymLinks),
      ])
      return { entries: Number(e?.n ?? 0), days: Number(e?.days ?? 0), weights, passkeys, imports, opengym }
    },
    /** Every account by name, for an admin picking people. */
    directory: () => db.select({ id: u.id, name: u.displayName, email: u.email }).from(u).orderBy(asc(u.displayName), asc(u.email)),
    async updateUser(id: string, set: Partial<NewUser>) {
      const [r] = await dialect.updateReturning(db, u, set, eq(u.id, id))
      return r
    },
    async deleteUser(id: string) {
      await db.delete(u).where(eq(u.id, id))
    },
    /** Signs out every device of the user except one. */
    async endSessionsExcept(userId: string, keepSessionId?: string) {
      const s = t.sessions
      const all = await db.select({ id: s.id }).from(s).where(eq(s.userId, userId))
      const drop = all.map((x) => x.id).filter((id) => id !== keepSessionId)
      if (drop.length) await db.delete(s).where(inArray(s.id, drop))
    },

    // ----------------------------------------------------------------- targets --
    /** Targets from effectiveFrom on; replaceUntil drops the later changes up to that date (they would cover it otherwise). */
    async setTargets(userId: string, effectiveFrom: string, targets: MacroTargets, replaceUntil?: string) {
      return tx(async (s) => {
        if (replaceUntil && replaceUntil > effectiveFrom)
          await s.db.delete(nt).where(and(eq(nt.userId, userId), gt(nt.effectiveFrom, effectiveFrom), lte(nt.effectiveFrom, replaceUntil)))
        const [r] = await dialect.upsertReturning(s.db, nt, { userId, effectiveFrom, targets }, { target: [nt.userId, nt.effectiveFrom], set: { targets } })
        return r
      })
    },
    targetHistory: (userId: string) => db.select().from(nt).where(eq(nt.userId, userId)).orderBy(nt.effectiveFrom),
    async opengymTraining(userId: string) {
      const l = t.opengymLinks
      const [r] = await db.select({ workouts: l.workouts, plan: l.plan }).from(l).where(eq(l.userId, userId))
      return r ?? null
    },

    // ----------------------------------------------------------------- invites --
    async openInviteCount(now: Date): Promise<number> {
      const [r] = await db.select({ n: count() }).from(inv).where(and(isNull(inv.usedAt), gt(inv.expiresAt, now)))
      return Number(r?.n ?? 0)
    },
    async createInvite(v: { codeHash: string; note: string | null; createdBy: string | null; expiresAt: Date }) {
      const [r] = await dialect.insertReturning(db, inv, v)
      return r
    },
    listInvites: () =>
      db
        .select({ id: inv.id, note: inv.note, createdAt: inv.createdAt, expiresAt: inv.expiresAt, usedAt: inv.usedAt, usedBy: u.displayName })
        .from(inv)
        .leftJoin(u, eq(u.id, inv.usedBy))
        .orderBy(desc(inv.createdAt))
        .limit(200),
    /** Removes an invite nobody used yet; false when there is none. */
    async revokeInvite(id: string): Promise<boolean> {
      return (await dialect.deleteReturning(db, inv, and(eq(inv.id, id), isNull(inv.usedAt)))).length > 0
    },
    async inviteUsable(codeHash: string, now: Date): Promise<boolean> {
      const [r] = await db.select({ id: inv.id }).from(inv).where(and(eq(inv.codeHash, codeHash), isNull(inv.usedAt), gt(inv.expiresAt, now))).limit(1)
      return !!r
    },
    /** Uses the invite up; one statement decides, so two sign-ups cannot both win. Its id, or null. */
    async claimInvite(codeHash: string, now: Date): Promise<string | null> {
      const [r] = await dialect.updateReturning(db, inv, { usedAt: now }, and(eq(inv.codeHash, codeHash), isNull(inv.usedAt), gt(inv.expiresAt, now)))
      return r?.id ?? null
    },
    async markInviteUsedBy(inviteId: string, userId: string) {
      await db.update(inv).set({ usedBy: userId }).where(eq(inv.id, inviteId))
    },

    // ------------------------------------------------------------ export, delete --
    /** Every row the user owns, by table, for the data export. */
    async exportRows(uid: string) {
      const myRecipes = await db.select().from(t.recipes).where(eq(t.recipes.userId, uid))
      const ingredients = myRecipes.length ? await db.select().from(t.recipeIngredients).where(inArray(t.recipeIngredients.recipeId, myRecipes.map((r) => r.id))) : []
      const mySupps = await db.select().from(t.supplements).where(eq(t.supplements.ownerId, uid))
      const suppIngr = mySupps.length ? await db.select().from(t.supplementIngredients).where(inArray(t.supplementIngredients.supplementId, mySupps.map((s) => s.id))) : []
      return {
        recipes: myRecipes,
        recipeIngredients: ingredients,
        supplements: mySupps,
        supplementIngredients: suppIngr,
        targets: await db.select().from(nt).where(eq(nt.userId, uid)),
        diary: await db.select().from(t.diaryEntries).where(eq(t.diaryEntries.userId, uid)).orderBy(t.diaryEntries.date),
        savedMeals: await db.select().from(t.savedMeals).where(eq(t.savedMeals.userId, uid)),
        favouriteFoods: await db.select().from(t.favouriteFoods).where(eq(t.favouriteFoods.userId, uid)),
        servings: await db.select().from(t.userServings).where(eq(t.userServings.userId, uid)),
        checkIns: await db.select().from(t.checkIns).where(eq(t.checkIns.userId, uid)).orderBy(t.checkIns.date),
        imports: await db.select().from(t.userImports).where(eq(t.userImports.userId, uid)),
        passkeys: await db.select().from(t.passkeys).where(eq(t.passkeys.userId, uid)),
        contributedFoods: await db.select().from(t.foods).where(eq(t.foods.createdBy, uid)),
        supplementStack: await db.select().from(t.userSupplements).where(eq(t.userSupplements.userId, uid)),
        supplementIntakes: await db.select().from(t.supplementIntakes).where(eq(t.supplementIntakes.userId, uid)).orderBy(t.supplementIntakes.date),
        bodyWeights: await db.select().from(t.bodyWeights).where(eq(t.bodyWeights.userId, uid)).orderBy(t.bodyWeights.date),
        dayNotes: await db.select().from(t.dayNotes).where(eq(t.dayNotes.userId, uid)).orderBy(t.dayNotes.date),
        bodyMeasurements: await db.select().from(t.bodyMeasurements).where(eq(t.bodyMeasurements.userId, uid)).orderBy(t.bodyMeasurements.date),
        insulinDoses: await db.select().from(t.insulinDoses).where(eq(t.insulinDoses.userId, uid)).orderBy(t.insulinDoses.takenAt),
        aiAnalyses: await db.select().from(t.aiAnalyses).where(eq(t.aiAnalyses.userId, uid)),
        recentSearches: await db.select().from(t.recentSearches).where(eq(t.recentSearches.userId, uid)),
        apiTokens: await db.select().from(t.apiTokens).where(eq(t.apiTokens.userId, uid)),
      }
    },
    /** The rows behind the CSV exports, in the order the sheet lists them. */
    csv: {
      weights: (uid: string) => db.select().from(t.bodyWeights).where(eq(t.bodyWeights.userId, uid)).orderBy(asc(t.bodyWeights.date)),
      measurements: (uid: string) => db.select().from(t.bodyMeasurements).where(eq(t.bodyMeasurements.userId, uid)).orderBy(asc(t.bodyMeasurements.date), asc(t.bodyMeasurements.kind)),
      notes: (uid: string) => db.select().from(t.dayNotes).where(eq(t.dayNotes.userId, uid)).orderBy(asc(t.dayNotes.date)),
      insulin: (uid: string) => db.select().from(t.insulinDoses).where(eq(t.insulinDoses.userId, uid)).orderBy(asc(t.insulinDoses.takenAt)),
      intakes: (uid: string) => db.select().from(t.supplementIntakes).where(eq(t.supplementIntakes.userId, uid)).orderBy(asc(t.supplementIntakes.date), asc(t.supplementIntakes.takenAt)),
      diary: (uid: string) => db.select().from(t.diaryEntries).where(eq(t.diaryEntries.userId, uid)).orderBy(asc(t.diaryEntries.date), asc(t.diaryEntries.mealSlot), asc(t.diaryEntries.position)),
    },
    /** Contributions of the user that are not public yet (they go with the account). */
    async dropPendingFoodsOf(userId: string) {
      const f = t.foods
      const mine = await db.select({ id: f.id, status: f.status }).from(f).where(eq(f.createdBy, userId))
      const drop = mine.filter((x) => x.status !== 'active').map((x) => x.id)
      if (drop.length) await db.delete(f).where(inArray(f.id, drop))
    },
  }
}
