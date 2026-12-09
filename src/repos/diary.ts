// The food diary: entries, day notes, favourites and saved meals.
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, lte, max, ne, sql } from 'drizzle-orm'
import type { RepoCtx } from '.'

type Tables = typeof import('@/db/schema')
type NewEntry = Tables['diaryEntries']['$inferInsert']
type EntrySet = Partial<NewEntry>
type NewSavedMeal = Tables['savedMeals']['$inferInsert']

export interface LastPortion {
  food_id: string
  amount: number | string
  unit: string
  meal_slot: string
}

export interface FrequentFood extends LastPortion {
  times: number | string
}

export function diaryRepo({ db, dialect, t }: RepoCtx) {
  const d = t.diaryEntries
  const own = (userId: string, id: string) => and(eq(d.id, id), eq(d.userId, userId))
  return {
    async nextPosition(userId: string, date: string, slot: string): Promise<number> {
      const [r] = await db.select({ m: max(d.position) }).from(d).where(and(eq(d.userId, userId), eq(d.date, date), eq(d.mealSlot, slot)))
      return (r?.m == null ? -1 : Number(r.m)) + 1
    },
    async add(v: NewEntry) {
      const [r] = await dialect.insertReturning(db, d, v)
      return r
    },
    async own(userId: string, id: string) {
      const [r] = await db.select().from(d).where(own(userId, id)).limit(1)
      return r ?? null
    },
    async update(userId: string, id: string, set: EntrySet) {
      const [r] = await dialect.updateReturning(db, d, set, own(userId, id))
      return r
    },
    async remove(userId: string, id: string) {
      await db.delete(d).where(own(userId, id))
    },
    /** Of these entries, the ones in this person's meal (id and place in it). */
    inMeal: (userId: string, date: string, slot: string, ids: string[]) =>
      db.select({ id: d.id, position: d.position }).from(d).where(and(eq(d.userId, userId), eq(d.date, date), eq(d.mealSlot, slot), inArray(d.id, ids))),
    /** These entries are that saved meal: planned on their own day, it shows as eaten. */
    async markSavedMeal(userId: string, ids: string[], savedMealId: string) {
      if (ids.length) await db.update(d).set({ savedMealId }).where(and(eq(d.userId, userId), inArray(d.id, ids)))
    },
    async removeMany(userId: string, ids: string[]) {
      if (ids.length) await db.delete(d).where(and(eq(d.userId, userId), inArray(d.id, ids)))
    },
    /** The entries of a day (or one meal of it), in the order they were logged. */
    entriesOf(userId: string, date: string, mealSlot?: string) {
      const where = [eq(d.userId, userId), eq(d.date, date)]
      if (mealSlot) where.push(eq(d.mealSlot, mealSlot))
      return db.select().from(d).where(and(...where)).orderBy(asc(d.mealSlot), asc(d.position))
    },
    /** A day as Today shows it. */
    dayEntries: (userId: string, date: string) => db.select().from(d).where(and(eq(d.userId, userId), eq(d.date, date))).orderBy(asc(d.position), asc(d.createdAt)),
    /** Every entry between two dates (both included), oldest first. */
    between: (userId: string, from: string, to: string) =>
      db.select().from(d).where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to))).orderBy(asc(d.date), asc(d.position)),
    /** Entries with a catalogue food between two dates (both included). */
    foodEntriesBetween: (userId: string, from: string, to: string) =>
      db
        .select({ date: d.date, slot: d.mealSlot, foodId: d.foodId, name: d.name, amount: d.amount, unit: d.unit, energy: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to), isNotNull(d.foodId))),
    /** One meal's nutrients per entry from `from` up to (not including) `before`, leaving out entries from the given snapshot source. */
    mealNutrients: (userId: string, slot: string, from: string, before: string, notSource: string) =>
      db
        .select({ date: d.date, nutrients: d.nutrients })
        .from(d)
        .where(and(eq(d.userId, userId), eq(d.mealSlot, slot), gte(d.date, from), lt(d.date, before), sql`coalesce(${dialect.jsonText(d.snapshot, 'source')}, '') <> ${notSource}`)),
    entriesById: (userId: string, ids: string[]) => db.select().from(d).where(and(eq(d.userId, userId), inArray(d.id, ids))),
    dayIntakes: (userId: string, date: string) => {
      const i = t.supplementIntakes
      return db.select().from(i).where(and(eq(i.userId, userId), eq(i.date, date))).orderBy(asc(i.takenAt))
    },
    async barcodesOf(foodIds: string[]): Promise<string[]> {
      if (!foodIds.length) return []
      const rows = await db.select({ b: t.foods.barcode }).from(t.foods).where(inArray(t.foods.id, foodIds))
      return rows.flatMap((r) => (r.b ? [r.b] : []))
    },
    /** A shopping list: the range's foods (drinks left out) added up per name, food and unit. */
    async shoppingList(userId: string, from: string, to: string) {
      const rows = await db
        .select({ name: d.name, foodId: d.foodId, unit: d.equivalentUnit, quantity: sql<number | null>`sum(${d.equivalentQuantity})`, times: count() })
        .from(d)
        .where(and(eq(d.userId, userId), gte(d.date, from), lte(d.date, to), isNotNull(d.name), ne(d.mealSlot, 'drinks')))
        .groupBy(d.name, d.foodId, d.equivalentUnit)
        .orderBy(d.name)
      return rows.map((r) => ({ ...r, quantity: r.quantity === null ? null : Number(r.quantity), times: Number(r.times) }))
    },
    /** Each food logged lately, once, with the portion it was logged with last; newest first. */
    async lastPortions(userId: string, limit: number): Promise<LastPortion[]> {
      // a window function instead of Postgres's DISTINCT ON: MariaDB knows it as well
      const res = await db.execute(sql`
        select food_id, amount, unit, meal_slot from (
          select ${d.foodId} as food_id, ${d.amount} as amount, ${d.unit} as unit, ${d.mealSlot} as meal_slot, ${d.createdAt} as created_at,
                 row_number() over (partition by ${d.foodId} order by ${d.createdAt} desc) as rn
          from ${d} where ${d.userId} = ${userId} and ${d.foodId} is not null
        ) last_portions where rn = 1 order by created_at desc limit ${limit}`)
      return dialect.rows<LastPortion>(res)
    },

    /**
     * Foods logged at least twice between two dates (with a meal, in that meal only), most often first,
     * with the amount used last. Window functions instead of Postgres's DISTINCT ON and ::int: MariaDB
     * runs the same query.
     */
    async frequentFoods(userId: string, from: string, to: string, meal: string | undefined, limit: number): Promise<FrequentFood[]> {
      const inMeal = meal ? sql`and ${d.mealSlot} = ${meal}` : sql``
      const res = await db.execute(sql`
        with counted as (
          select ${d.foodId} as food_id, count(*) as times, max(${d.createdAt}) as latest
          from ${d}
          where ${d.userId} = ${userId} and ${d.foodId} is not null and ${d.date} >= ${from} and ${d.date} <= ${to} ${inMeal}
          group by ${d.foodId} having count(*) >= 2
          order by times desc, latest desc limit ${limit}
        ), last_used as (
          select food_id, amount, unit, meal_slot from (
            select ${d.foodId} as food_id, ${d.amount} as amount, ${d.unit} as unit, ${d.mealSlot} as meal_slot,
                   row_number() over (partition by ${d.foodId} order by ${d.createdAt} desc) as rn
            from ${d}
            where ${d.userId} = ${userId} and ${d.foodId} in (select food_id from counted) and ${d.date} <= ${to} ${inMeal}
          ) ranked where rn = 1
        )
        select c.food_id, c.times, l.amount, l.unit, l.meal_slot
        from counted c join last_used l on l.food_id = c.food_id
        order by c.times desc, c.latest desc`)
      return dialect.rows<FrequentFood>(res)
    },

    // ------------------------------------------------------------------ notes --
    async note(userId: string, date: string): Promise<string | null> {
      const n = t.dayNotes
      const [r] = await db.select({ text: n.text }).from(n).where(and(eq(n.userId, userId), eq(n.date, date)))
      return r?.text ?? null
    },
    setNote: (userId: string, date: string, text: string) => {
      const n = t.dayNotes
      return dialect.upsert(db, n, { userId, date, text }, { target: [n.userId, n.date], set: { text, updatedAt: new Date() } })
    },
    async removeNote(userId: string, date: string) {
      const n = t.dayNotes
      await db.delete(n).where(and(eq(n.userId, userId), eq(n.date, date)))
    },

    // ------------------------------------------------------------- favourites --
    favour: (userId: string, foodId: string) => dialect.insertOrIgnore(db, t.favouriteFoods, { userId, foodId }),
    async unfavour(userId: string, foodId: string) {
      const f = t.favouriteFoods
      await db.delete(f).where(and(eq(f.userId, userId), eq(f.foodId, foodId)))
    },
    async favourites(userId: string) {
      const f = t.favouriteFoods
      const rows = await db.select({ food: t.foods }).from(f).innerJoin(t.foods, eq(t.foods.id, f.foodId)).where(eq(f.userId, userId)).orderBy(desc(f.createdAt))
      return rows.map((r) => r.food)
    },

    // ------------------------------------------------------------ saved meals --
    async addSavedMeal(v: NewSavedMeal) {
      const [r] = await dialect.insertReturning(db, t.savedMeals, v)
      return r
    },
    savedMeals: (userId: string) => db.select().from(t.savedMeals).where(eq(t.savedMeals.userId, userId)).orderBy(desc(t.savedMeals.createdAt)),
    async savedMeal(userId: string, id: string) {
      const m = t.savedMeals
      const [r] = await db.select().from(m).where(and(eq(m.id, id), eq(m.userId, userId))).limit(1)
      return r ?? null
    },
    /** false when there was none */
    async removeSavedMeal(userId: string, id: string): Promise<boolean> {
      const m = t.savedMeals
      return (await dialect.deleteReturning(db, m, and(eq(m.id, id), eq(m.userId, userId)))).length > 0
    },
  }
}
