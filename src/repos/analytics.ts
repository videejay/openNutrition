// Charts and reports: day rows over a range, weigh-ins, body measurements, nutrient sources.
import { and, asc, desc, eq, gte, inArray, isNull, lte, min, sql, type SQL } from 'drizzle-orm'
import type { RepoCtx } from '.'

type Tables = typeof import('@/db/schema')
type MeasureKind = Tables['bodyMeasurements']['$inferInsert']['kind']

export interface SourceQuery {
  code: string
  per: '100g' | '100kcal'
  /** also plain USDA food groups (a small catalogue without survey foods) */
  wider: boolean
}

// Only foods people eat by the plate: the Swiss and Taiwan databases' whole-food groups and the USDA survey
// foods (FNDDS, the rows without a category: what people in the U.S. report eating). So thyme by the
// spoon, Alaska Native specialities, fortified cereal, baby food or a branded bar never top the list.
const SWISS_EVERYDAY = '^(Gemüse|Früchte/Früchte (frisch|gekocht)|Fleisch und Innereien|Fisch|Eier|Milch und Milchprodukte|Nüsse|Getreideprodukte, Hülsenfrüchte und Kartoffeln/(Hülsenfrüchte|Kartoffeln|Teigwaren|Sonstige)|Pflanzliche Proteinlieferanten und Alternativen zu tierischen Produkten/Pflanzliche Proteinlieferanten|Brote, Flocken und Frühstückscerealien/Flocken)'
// a smaller catalogue (the bundled USDA Foundation foods) has no survey foods: then plain food groups
// the Taiwan database's whole-food groups (TFDA), by their category names
const TFDA_EVERYDAY = ['蔬菜類', '水果類', '肉類', '魚貝類', '蛋類', '乳品類', '豆類', '堅果及種子類', '菇類', '藻類', '穀物類']
const USDA_GROUPS = '^(Vegetables|Fruits|Beef|Lamb|Poultry|Pork|Dairy and Egg|Legumes|Finfish|Cereal Grains|Nut and Seed)'
const NOT_A_SOURCE_WORDS = 'dried|dehydrated|dry|powder|powdered|juice|baby|toddler|infant|formula|fortified|enriched|cereals?|bars?|shake|smoothie|supplement|extract|isolate|concentrate|bran|germ|spread|sweetened|flour|meal|oil|sauce|seasoning|nfs|ns as to|cookies?|cakes?|chips?|candy|chocolate|coffee|tea|instant|molasses|syrup|sandwich|ingredient|dressing|stew|stewed|style|pie|pizza|burger|jerky|sticks?|snacks?|crackers?|caviar|bear|beaver|escargot|yeast|soup|basil|parsley|cilantro'
const NOT_A_SOURCE_GERMAN = 'pulver|getrocknet|gedorrt|mehl|kleie|saft|thymian|minze|petersilie|basilikum|texturiert'

export function analyticsRepo({ db, dialect, t }: RepoCtx) {
  const d = t.diaryEntries
  const bw = t.bodyWeights
  const bm = t.bodyMeasurements
  const between = (col: typeof d.date, userCol: typeof d.userId, userId: string, from: string, to: string) => and(eq(userCol, userId), gte(col, from), lte(col, to))
  return {
    /** What the charts need of each entry; servingLabels tells drinks apart (for word tests only). */
    dayEntries: (userId: string, from: string, to: string) =>
      db
        .select({
          date: d.date,
          name: d.name,
          servingLabels: dialect.jsonPluck(d.snapshot, 'servings', 'label'),
          mealSlot: d.mealSlot,
          nutrients: d.nutrients,
          flags: d.nutrientFlags,
          estimated: d.estimated,
          amount: d.amount,
          unit: d.unit,
          equivalentQuantity: d.equivalentQuantity,
          equivalentUnit: d.equivalentUnit,
        })
        .from(d)
        .where(between(d.date, d.userId, userId, from, to)),
    /** Name, meal, food and nutrients of each entry (reports and patterns). */
    entryNutrients: (userId: string, from: string, to: string) =>
      db.select({ date: d.date, slot: d.mealSlot, foodId: d.foodId, name: d.name, nutrients: d.nutrients }).from(d).where(between(d.date, d.userId, userId, from, to)),
    /** Every day with at least one entry up to a date, newest first: a streak looks past the chart's range. */
    loggedDates: async (userId: string, to: string) =>
      (await db.selectDistinct({ date: d.date }).from(d).where(and(eq(d.userId, userId), lte(d.date, to))).orderBy(desc(d.date))).map((r) => r.date),
    /** The first day anything was logged or weighed: where "all" starts. */
    async firstDate(userId: string): Promise<string | null> {
      const [e] = await db.select({ v: min(d.date) }).from(d).where(eq(d.userId, userId))
      const [w] = await db.select({ v: min(bw.date) }).from(bw).where(eq(bw.userId, userId))
      const dates = [e?.v, w?.v].filter((x): x is string => !!x)
      return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null
    },
    intakesBetween: (userId: string, from: string, to: string) => {
      const i = t.supplementIntakes
      return db.select().from(i).where(and(eq(i.userId, userId), gte(i.date, from), lte(i.date, to)))
    },
    stackSchedules: (userId: string) => {
      const us = t.userSupplements
      return db.select({ supplementId: us.supplementId, schedule: us.schedule, active: us.active, createdAt: us.createdAt }).from(us).where(eq(us.userId, userId))
    },

    // ---------------------------------------------------------------- weigh-ins --
    weightsBetween: (userId: string, from: string, to: string) =>
      db
        .select({ id: bw.id, date: bw.date, weightKg: bw.weightKg, note: bw.note, source: bw.source })
        .from(bw)
        .where(and(eq(bw.userId, userId), gte(bw.date, from), lte(bw.date, to)))
        .orderBy(asc(bw.date)),
    /** One weigh-in per day; a typed one replaces whatever was there and counts as typed. */
    async putWeight(userId: string, date: string, weightKg: number, note: string | null) {
      const [r] = await dialect.upsertReturning(db, bw, { userId, date, weightKg, note }, { target: [bw.userId, bw.date], set: { weightKg, note, source: 'manual' } })
      return r
    },
    /** The weigh-ins of these days, with where each came from. */
    weightsOn: (userId: string, dates: string[]) =>
      dates.length
        ? db.select({ id: bw.id, date: bw.date, weightKg: bw.weightKg, source: bw.source }).from(bw).where(and(eq(bw.userId, userId), inArray(bw.date, dates)))
        : Promise.resolve([]),
    /** false when the day has a weigh-in already */
    addHealthWeight: (userId: string, date: string, weightKg: number) => dialect.claim(db, bw, { userId, date, weightKg, source: 'health' }),
    async setWeightKg(id: string, weightKg: number) {
      await db.update(bw).set({ weightKg }).where(eq(bw.id, id))
    },
    async removeWeight(userId: string, id: string): Promise<boolean> {
      return (await dialect.deleteReturning(db, bw, and(eq(bw.id, id), eq(bw.userId, userId)))).length > 0
    },

    // ------------------------------------------------------------- measurements --
    async putMeasurement(userId: string, date: string, kind: MeasureKind, value: number) {
      const [r] = await dialect.upsertReturning(db, bm, { userId, date, kind, value }, { target: [bm.userId, bm.date, bm.kind], set: { value } })
      return { id: r.id, date: r.date, kind: r.kind, value: r.value }
    },
    measurementsBetween: (userId: string, from: string, to: string) =>
      db
        .select({ id: bm.id, date: bm.date, kind: bm.kind, value: bm.value })
        .from(bm)
        .where(and(eq(bm.userId, userId), gte(bm.date, from), lte(bm.date, to)))
        .orderBy(asc(bm.date), asc(bm.kind)),
    async removeMeasurement(userId: string, id: string): Promise<boolean> {
      return (await dialect.deleteReturning(db, bm, and(eq(bm.id, id), eq(bm.userId, userId)))).length > 0
    },

    // ---------------------------------------------------------- nutrient sources --
    /** The everyday foods richest in a nutrient, one per kind of food (best twelve). */
    async nutrientSources({ code, per, wider }: SourceQuery) {
      const f = t.foods
      const v = dialect.jsonNum(f.nutrients, code)
      const kcal = dialect.jsonNum(f.nutrients, 'energy')
      const score = per === '100kcal' ? sql`${v} / ${kcal} * 100` : v
      const everyday = sql`((${f.source} = 'usda' and coalesce(${f.category}, '') = '') or (${f.source} = 'swiss' and ${dialect.regex(f.category, SWISS_EVERYDAY)}) or (${f.source} = 'tfda' and ${inArray(f.category, TFDA_EVERYDAY)}))`
      const groups: SQL = wider ? sql`(${everyday} or (${f.source} = 'usda' and ${dialect.regex(f.category, USDA_GROUPS)}))` : everyday
      const notASource = dialect.wordStart + '(' + NOT_A_SOURCE_WORDS + ')' + dialect.wordEnd + '|' + NOT_A_SOURCE_GERMAN
      const ranked = db
        .select({
          id: f.id,
          name: f.name,
          names: f.names,
          source: f.source,
          basisUnit: f.basisUnit,
          amount: sql<number>`${v}`.mapWith(Number).as('amount'),
          energy: sql<number>`${kcal}`.mapWith(Number).as('energy'),
          score: sql<number>`${score}`.as('score'),
          pick: sql<number>`row_number() over (partition by ${dialect.splitFirst(f.searchText, ',')} order by ${score} desc)`.as('pick'),
        })
        .from(f)
        .where(and(eq(f.status, 'active'), isNull(f.duplicateOf), groups, dialect.jsonHas(f.nutrients, code), sql`${kcal} >= 15`, sql`${v} > 0`, dialect.regex(f.searchText, notASource, { negate: true })))
        .as('ranked')
      const rows = await db.select().from(ranked).where(sql`${ranked.pick} = 1`).orderBy(sql`${ranked.score} desc`).limit(12)
      return rows.map(({ pick: _p, score: _s, ...r }) => ({ ...r, amount: Number(r.amount), energy: Number(r.energy) }))
    },
  }
}
