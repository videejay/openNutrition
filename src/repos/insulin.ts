// The insulin log (optional, settings.insulin): a person's doses.
import { and, desc, eq, gte, lte } from 'drizzle-orm'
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
    /** false when there was none */
    async remove(userId: string, id: string): Promise<boolean> {
      return (await dialect.deleteReturning(db, d, own(userId, id))).length > 0
    },
  }
}
