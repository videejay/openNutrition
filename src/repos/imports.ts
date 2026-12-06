// Imports from other apps: the runs, and the entries and weigh-ins each one added.
import { and, desc, eq, gte, isNotNull, like, lte } from 'drizzle-orm'
import type { RepoCtx } from '.'

type Tables = typeof import('@/db/schema')
type NewEntry = Tables['diaryEntries']['$inferInsert']
type NewWeight = Tables['bodyWeights']['$inferInsert']
type NewRun = Tables['userImports']['$inferInsert']
type NewFood = Tables['foods']['$inferInsert']

/** Own foods an import adds carry this source id prefix: private to their owner, out of the review queue, and undone with the import. */
export const importedFoodPrefix = (importId: string) => `import:${importId}:`

const CHUNK = 500

export function importsRepo({ db, dialect, t }: RepoCtx) {
  const d = t.diaryEntries
  const bw = t.bodyWeights
  const ui = t.userImports
  const f = t.foods
  return {
    importedEntriesBetween: (userId: string, from: string, to: string) =>
      db
        .select({ date: d.date, name: d.name, nutrients: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), isNotNull(d.importId), gte(d.date, from), lte(d.date, to))),
    async weightDaysBetween(userId: string, from: string, to: string): Promise<string[]> {
      return (await db.select({ date: bw.date }).from(bw).where(and(eq(bw.userId, userId), gte(bw.date, from), lte(bw.date, to)))).map((w) => w.date)
    },
    async addRun(v: NewRun) {
      const [r] = await dialect.insertReturning(db, ui, v)
      return r
    },
    async addEntries(rows: NewEntry[]) {
      for (let i = 0; i < rows.length; i += CHUNK) await db.insert(d).values(rows.slice(i, i + CHUNK))
    },
    async addWeights(rows: NewWeight[]) {
      for (let i = 0; i < rows.length; i += CHUNK) await db.insert(bw).values(rows.slice(i, i + CHUNK))
    },
    async addFoods(rows: NewFood[]) {
      for (let i = 0; i < rows.length; i += CHUNK) await db.insert(f).values(rows.slice(i, i + CHUNK))
    },
    /** Name, brand, basis and energy of the own foods earlier imports added, to leave out what is already there. */
    importedFoods: (userId: string) =>
      db
        .select({ name: f.name, brand: f.brand, basisUnit: f.basisUnit, nutrients: f.nutrients })
        .from(f)
        .where(and(eq(f.createdBy, userId), eq(f.source, 'user'), like(f.sourceId, 'import:%'))),
    runs: (userId: string) => db.select().from(ui).where(eq(ui.userId, userId)).orderBy(desc(ui.createdAt)).limit(20),
    async run(userId: string, id: string) {
      const [r] = await db.select().from(ui).where(and(eq(ui.id, id), eq(ui.userId, userId))).limit(1)
      return r ?? null
    },
    /** Takes out what the run added and marks it undone; how many entries, weigh-ins and own foods went. */
    async undo(userId: string, id: string): Promise<{ entries: number; weights: number; foods: number }> {
      const e = await dialect.deleteReturning(db, d, and(eq(d.userId, userId), eq(d.importId, id)))
      const w = await dialect.deleteReturning(db, bw, and(eq(bw.userId, userId), eq(bw.importId, id)))
      const fo = await dialect.deleteReturning(db, f, and(eq(f.createdBy, userId), eq(f.source, 'user'), like(f.sourceId, `${importedFoodPrefix(id)}%`)))
      await db.update(ui).set({ undoneAt: new Date() }).where(eq(ui.id, id))
      return { entries: e.length, weights: w.length, foods: fo.length }
    },
  }
}
