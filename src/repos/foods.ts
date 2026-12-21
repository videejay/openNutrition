// The food catalogue: records, barcodes, search, recent searches, duplicates and contributions.
import { and, count, desc, eq, inArray, isNotNull, isNull, like, ne, notInArray, notLike, or, sql, type SQL } from 'drizzle-orm'
import { similarity } from '@/db/dialect/trigram'
import type { RepoCtx } from '.'
import { escapeLike, searchFoodsQuery, type FoodQuery } from './foods-search'

type Tables = typeof import('@/db/schema')
type Food = Tables['foods']['$inferSelect']
type NewFood = Tables['foods']['$inferInsert']

const KEEP_RECENT_SEARCHES = 15

export function foodsRepo(ctx: RepoCtx) {
  const { db, dialect, t } = ctx
  const f = t.foods
  const fb = t.foodBarcodes
  /** A food the user may see: public and active, or their own contribution. */
  const visibleTo = (userId: string): SQL => or(eq(f.status, 'active'), eq(f.createdBy, userId))!
  return {
    async visible(userId: string, id: string): Promise<Food | null> {
      const [r] = await db.select().from(f).where(and(eq(f.id, id), visibleTo(userId))).limit(1)
      return r ?? null
    },
    byIds: (ids: string[]) => (ids.length ? db.select().from(f).where(inArray(f.id, ids)) : Promise.resolve([] as Food[])),
    visibleByIds: (userId: string, ids: string[]) => (ids.length ? db.select().from(f).where(and(inArray(f.id, ids), visibleTo(userId))) : Promise.resolve([] as Food[])),

    /**
     * Insert or update records by (source, source_id). Names merge (a re-import adds languages and
     * never drops them); the Swiss records keep words the names import appended to their search text.
     */
    async upsertMany(rows: NewFood[]): Promise<{ id: string; source: string; sourceId: string }[]> {
      const x = (c: (typeof f)[keyof typeof f]) => dialect.excluded(c as never)
      // a record that comes back without energy never replaces one that has it, with everything that
      // belongs to those numbers (#89: a bulk import wiped a milk's macros a barcode lookup had stored).
      // basis_unit is the first of these columns in the table, so it evaluates the test (upsertFlag).
      const lost = dialect.upsertFlag('on_lost_energy', sql`(${dialect.jsonHas(f.nutrients, 'energy')} and not ${dialect.jsonHas(x(f.nutrients), 'energy')})`)
      const nutrition = (c: (typeof f)[keyof typeof f]) => sql`case when ${c === f.basisUnit ? lost.first : lost.again} then ${c} else ${x(c)} end`
      const set = {
        name: x(f.name),
        brand: x(f.brand),
        category: x(f.category),
        barcode: x(f.barcode),
        basisUnit: nutrition(f.basisUnit),
        nutrients: nutrition(f.nutrients),
        nutrientFlags: nutrition(f.nutrientFlags),
        density: x(f.density),
        servings: x(f.servings),
        defaultServingId: x(f.defaultServingId),
        packageQuantity: x(f.packageQuantity),
        packageUnit: x(f.packageUnit),
        ingredientsText: x(f.ingredientsText),
        imageUrl: x(f.imageUrl),
        imageLicense: x(f.imageLicense),
        scores: x(f.scores),
        names: dialect.jsonMerge(f.names, x(f.names)),
        license: x(f.license),
        attribution: x(f.attribution),
        sourceUrl: x(f.sourceUrl),
        language: x(f.language),
        completeness: nutrition(f.completeness),
        qualityFlags: nutrition(f.qualityFlags),
        // words added later (French/Italian/English names of Swiss foods) survive a re-import of the
        // same Swiss record; other sources always take the new text, a renamed record starts over
        searchText: sql`case when ${f.source} = 'swiss' and left(${f.searchText}, char_length(${x(f.searchText)}) + 1) = ${dialect.concat(x(f.searchText), ' ')} then ${f.searchText} else ${x(f.searchText)} end`,
        importRunId: x(f.importRunId),
        importedAt: x(f.importedAt),
        sourceUpdatedAt: x(f.sourceUpdatedAt),
        updatedAt: x(f.updatedAt),
      }
      const out = await dialect.upsertReturning(db, f, rows, { target: [f.source, f.sourceId], set })
      return out.map((r) => ({ id: r.id, source: r.source, sourceId: r.sourceId }))
    },
    async bySource(source: Food['source'], sourceId: string): Promise<Food | null> {
      const [r] = await db.select().from(f).where(and(eq(f.source, source), eq(f.sourceId, sourceId))).limit(1)
      return r ?? null
    },
    async update(id: string, set: Partial<NewFood>) {
      await db.update(f).set({ ...set, updatedAt: new Date() }).where(eq(f.id, id))
    },
    /** The same as update(), with the changed row back. */
    async updateReturning(id: string, set: Partial<NewFood>): Promise<Food> {
      const [r] = await dialect.updateReturning(db, f, { ...set, updatedAt: new Date() }, eq(f.id, id))
      return r
    },
    /** A product someone added by hand (source 'user'), whoever it belongs to. */
    async userFood(id: string): Promise<Food | null> {
      const [r] = await db.select().from(f).where(and(eq(f.id, id), eq(f.source, 'user'))).limit(1)
      return r ?? null
    },
    async removeBarcodes(foodId: string) {
      await db.delete(fb).where(eq(fb.foodId, foodId))
    },
    async remove(id: string) {
      await db.delete(f).where(eq(f.id, id))
    },
    /** Bookkeeping of a catalogue import: the run's id. */
    async startImportRun(v: { source: string; fileName: string | null; sourceVersion: string | null }): Promise<number> {
      const [r] = await dialect.insertReturning(db, t.importRuns, v)
      return r.id
    },
    async finishImportRun(id: number, stats: Record<string, number>, error: string | null) {
      await db.update(t.importRuns).set({ status: error ? 'failed' : 'done', stats, error, finishedAt: new Date() }).where(eq(t.importRuns.id, id))
    },
    /** The food tables imported from CSV (npm run import:csv): their attribution, licence and link. */
    csvTables: (limit: number) =>
      db.selectDistinct({ attribution: f.attribution, license: f.license, url: f.sourceUrl }).from(f).where(eq(f.source, 'csv')).limit(limit),
    /** How many foods one CSV table has; with remove, they are deleted too. */
    async csvTable(id: string, remove: boolean): Promise<number> {
      const where = and(eq(f.source, 'csv'), like(f.sourceId, `${escapeLike(id)}:%`))
      const [{ n }] = await db.select({ n: count() }).from(f).where(where)
      if (remove) await db.delete(f).where(where)
      return Number(n)
    },
    addBarcodes: (codes: { barcode: string; foodId: string }[]) => (codes.length ? dialect.insertOrIgnore(db, fb, codes) : Promise.resolve()),
    async insert(v: NewFood): Promise<Food> {
      const [r] = await dialect.insertReturning(db, f, v)
      return r
    },

    // ----------------------------------------------------------------- browsing --
    async categories(userId: string) {
      const n = count()
      const rows = await db
        .select({ category: f.category, n })
        .from(f)
        .where(and(visibleTo(userId), isNull(f.duplicateOf), isNotNull(f.category)))
        .groupBy(f.category)
        .orderBy(desc(n))
        .limit(40)
      return rows.map((r) => ({ category: r.category as string, n: Number(r.n) }))
    },
    search: (input: FoodQuery) => searchFoodsQuery(ctx, visibleTo(input.userId), input),

    async rememberSearch(userId: string, query: string) {
      const r = t.recentSearches
      await dialect.upsert(db, r, { userId, query }, { target: [r.userId, r.query], set: { createdAt: new Date() } })
      // keep the newest few: the ones to keep are read first (MariaDB has no LIMIT inside IN)
      const keep = await db.select({ id: r.id }).from(r).where(eq(r.userId, userId)).orderBy(desc(r.createdAt)).limit(KEEP_RECENT_SEARCHES)
      if (keep.length === KEEP_RECENT_SEARCHES) await db.delete(r).where(and(eq(r.userId, userId), notInArray(r.id, keep.map((k) => k.id))))
    },
    async recentSearches(userId: string): Promise<string[]> {
      const r = t.recentSearches
      const rows = await db.select({ q: r.query }).from(r).where(eq(r.userId, userId)).orderBy(desc(r.createdAt)).limit(KEEP_RECENT_SEARCHES)
      return rows.map((x) => x.q)
    },

    // ------------------------------------------------------------------ barcodes --
    /** The best visible record with any of these codes: not a duplicate, most complete. */
    async byBarcode(userId: string, keys: string[]): Promise<Food | null> {
      const rows = await db
        .select({ food: f })
        .from(fb)
        .innerJoin(f, eq(f.id, fb.foodId))
        .where(and(inArray(fb.barcode, keys), visibleTo(userId)))
        // your own product first (a copy you filled in wins over the catalogue's gaps), then originals, then the most complete
        .orderBy(sql`(case when ${f.createdBy} = ${userId} then 0 else 1 end)`, sql`(case when ${f.duplicateOf} is null then 0 else 1 end)`, desc(f.completeness))
        .limit(1)
      return rows[0]?.food ?? null
    },
    async barcodesOf(foodId: string): Promise<string[]> {
      return (await db.select({ b: fb.barcode }).from(fb).where(eq(fb.foodId, foodId))).map((r) => r.b)
    },

    // ---------------------------------------------------------------- duplicates --
    async sharingBarcodes(userId: string, food: Food, codes: string[]): Promise<Food[]> {
      if (!codes.length) return []
      const rows = await db
        .selectDistinct({ food: f })
        .from(fb)
        .innerJoin(f, eq(f.id, fb.foodId))
        .where(and(inArray(fb.barcode, codes), ne(f.id, food.id), visibleTo(userId)))
      return rows.map((r) => r.food)
    },
    /** Records whose search text is close to this one's (trigram similarity above 0.6). */
    async similarTo(userId: string, food: Food): Promise<Food[]> {
      const sim = dialect.similarity(f.searchText, food.searchText)
      if (sim) return db.select().from(f).where(and(ne(f.id, food.id), visibleTo(userId), sql`${sim} > 0.6`)).limit(50)
      // no trigrams in SQL: candidates that start like it, scored here
      const head = food.searchText.split(' ').slice(0, 2).join(' ')
      const rows = await db
        .select()
        .from(f)
        .where(and(ne(f.id, food.id), visibleTo(userId), sql`${f.searchText} like ${escapeLike(head) + '%'}`))
        .limit(500)
      return rows.filter((r) => similarity(r.searchText, food.searchText) > 0.6).slice(0, 50)
    },
    async markDuplicate(id: string, duplicateOf: string | null) {
      const [r] = await dialect.updateReturning(db, f, { duplicateOf, updatedAt: new Date() }, eq(f.id, id))
      return r ?? null
    },

    // ------------------------------------------------------------- contributions --
    // own foods brought over from another app are private: they are not offered for review
    pending: () => db.select().from(f).where(and(eq(f.status, 'pending'), notLike(f.sourceId, 'import:%'))).orderBy(f.createdAt).limit(200),
    async review(id: string, status: 'active' | 'rejected', note: string | null) {
      const [r] = await dialect.updateReturning(db, f, { status, reviewNote: note, updatedAt: new Date() }, and(eq(f.id, id), eq(f.source, 'user')))
      return r ?? null
    },
  }
}
