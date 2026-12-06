// The insulin log (optional, settings.insulin): a person's doses.
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm'
import type { RepoCtx } from '.'

type Tables = typeof import('@/db/schema')
type NewDose = Tables['insulinDoses']['$inferInsert']
type DoseSet = Partial<Omit<NewDose, 'id' | 'userId' | 'createdAt'>>

export function insulinRepo({ db, dialect, t }: RepoCtx) {
  const d = t.insulinDoses
  const own = (userId: string, id: string) => and(eq(d.id, id), eq(d.userId, userId))
  return {
    /** The doses of a range of days (both included), newest first. */
    between: (userId: string, from: string, to: string) =>
      db.select().from(d).where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to))).orderBy(desc(d.takenAt)),
    async add(v: NewDose) {
      const [r] = await dialect.insertReturning(db, d, v)
      return r
    },
    /** null when there is no such dose of this person */
    async update(userId: string, id: string, set: DoseSet) {
      const [r] = await dialect.updateReturning(db, d, set, own(userId, id))
      return r ?? null
    },
    /**
     * Doses read from Apple Health: each sample (externalId) once per person. Returns how many were new;
     * the unique index catches a second phone sending the same sample at the same moment.
     */
    async addFromHealth(userId: string, rows: Omit<NewDose, 'userId'>[]): Promise<number> {
      const ids = [...new Set(rows.map((r) => r.externalId).filter((e): e is string => !!e))]
      if (!ids.length) return 0
      const have = new Set((await db.select({ e: d.externalId }).from(d).where(and(eq(d.userId, userId), inArray(d.externalId, ids)))).map((r) => r.e))
      const seen = new Set<string>()
      const fresh = rows.filter((r) => r.externalId && !have.has(r.externalId) && !seen.has(r.externalId) && !!seen.add(r.externalId))
      if (fresh.length) await dialect.insertOrIgnore(db, d, fresh.map((r) => ({ ...r, userId, source: 'health' as const })))
      return fresh.length
    },
    /** false when there was none */
    async remove(userId: string, id: string): Promise<boolean> {
      return (await dialect.deleteReturning(db, d, own(userId, id))).length > 0
    },
  }
}
