// Imports from other apps: the runs, and the entries and weigh-ins each one added.
import { and, desc, eq, gte, isNotNull, like, lte, ne, notExists, or, sql } from 'drizzle-orm'
import { escapeLike } from './foods-search'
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
    /** Like addFoods, with the rows as stored (their ids), in the order given. */
    async addFoodsReturning(rows: NewFood[]) {
      const out: (typeof f.$inferSelect)[] = []
      for (let i = 0; i < rows.length; i += CHUNK) out.push(...(await dialect.insertReturning(db, f, rows.slice(i, i + CHUNK))))
      return out
    },
    /**
     * The person's own foods (not rejected) whose search text starts with one of these keys: searchText
     * starts with the name (the brand follows), which narrows what is read; the caller compares names.
     */
    async ownFoodsStartingWith(userId: string, keys: string[]) {
      const out: (typeof f.$inferSelect)[] = []
      for (let i = 0; i < keys.length; i += 100) {
        out.push(...(await db.select().from(f).where(and(eq(f.createdBy, userId), eq(f.source, 'user'), ne(f.status, 'rejected'), or(...keys.slice(i, i + 100).map((k) => like(f.searchText, `${escapeLike(k)}%`)))))))
      }
      return out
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
    /**
     * Takes out what the run added and marks it undone; how many entries, weigh-ins and own foods went.
     * The foods this import made go, unless entries of another import still use them. Foods an earlier
     * undo had to leave for that reason go now that nothing uses them any more (not those a recipe or
     * the favourites have taken in since). The earlier undone runs are read first and matched by their
     * prefix, so no string concatenation in SQL (|| is OR on MariaDB).
     */
    async undo(userId: string, id: string): Promise<{ entries: number; weights: number; foods: number }> {
      await db.update(ui).set({ undoneAt: new Date() }).where(eq(ui.id, id))
      const e = await dialect.deleteReturning(db, d, and(eq(d.userId, userId), eq(d.importId, id)))
      const w = await dialect.deleteReturning(db, bw, and(eq(bw.userId, userId), eq(bw.importId, id)))
      const usedBy = (table: typeof d | typeof t.recipeIngredients | typeof t.favouriteFoods) => db.select({ one: sql`1` }).from(table).where(eq(table.foodId, f.id))
      const earlier = (await db.select({ id: ui.id }).from(ui).where(and(eq(ui.userId, userId), isNotNull(ui.undoneAt), ne(ui.id, id)))).map((r) => r.id)
      const leftBefore = earlier.length ? [and(or(...earlier.map((u) => like(f.sourceId, `${importedFoodPrefix(u)}%`))), notExists(usedBy(t.recipeIngredients)), notExists(usedBy(t.favouriteFoods)))] : []
      const fo = await dialect.deleteReturning(
        db,
        f,
        and(eq(f.createdBy, userId), eq(f.source, 'user'), like(f.sourceId, 'import:%'), notExists(usedBy(d)), or(like(f.sourceId, `${importedFoodPrefix(id)}%`), ...leftBefore)),
      )
      return { entries: e.length, weights: w.length, foods: fo.length }
    },
  }
}
