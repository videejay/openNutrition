// Food search. One query for both databases: what PostgreSQL and MariaDB spell differently comes
// from the dialect. Without trigrams in SQL (MariaDB) a misspelt word ("protien") is caught by a
// second pass that scores candidates in JavaScript (db/dialect/trigram.ts).
import { and, countDistinct, desc, eq, getTableColumns, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { wordSimilarity } from '@/db/dialect/trigram'
import type { RepoCtx } from '.'

type Food = typeof import('@/db/schema').foods.$inferSelect

export interface FoodQuery {
  /** who is searching: their own products and what they ate rank in */
  userId: string
  /** searchKey() of what was typed ('' = browse) */
  key: string
  /** what was typed, as typed */
  q: string
  page: number
  pageSize: number
  sort: 'relevance' | 'protein'
  source?: string[]
  hasBarcode?: boolean
  complete?: boolean
  category?: string
  mine?: boolean
  /** the person's language: a record named in it ranks by that name */
  locale?: string
  /** English equivalents of a word ("haferflocken" -> ["oats"]), in the person's language */
  englishFor: (word: string) => string[]
  /** Vietnamese: the typed syllables as the words of the catalogue ("dau phu" -> "dau phu", "tofu"...) */
  vietnameseTokens?: (words: string[]) => string[]
}

// Forms nobody means unless they type them: sorted after the plain food.
const STOPWORDS = new Set(['of', 'the', 'and', 'with', 'a', 'an', 'de', 'di', 'da', 'do', 'du', 'des', 'del', 'della', 'dei', 'd', 'la', 'le', 'les', 'el', 'il', 'lo', 'et', 'e', 'y', 'con', 'avec', 'com', 'mit', 'und', 'der', 'die', 'das', 'von'])
// Vietnamese searches: unaccented syllables collide with most of the list above (la = lá leaf, le = lê pear,
// da = da skin, do = đỏ red, de = dê goat, di = dì, du = đu đủ, d = đ, lo = lò/lọ, e = ê, y = ý, con = con
// classifier, com = cơm rice), so only words that cannot be Vietnamese food words stay:
//   va (và, and), voi (với, with), and English of / the / and / with (people mix English in).
// Left out on purpose: "an" (ăn, to eat: "đồ ăn vặt") and "a" (à/á).
const STOPWORDS_VI = new Set(['va', 'voi', 'of', 'the', 'and', 'with'])
// Whole words (plural and -d forms too), so "pie" never hits "pieces".
const UNUSUAL = ['dried', 'dehydrated', 'powder', 'freeze', 'frozen', 'canned', 'babyfood', 'infant', 'imitation', 'juice', 'nectar', 'sauce', 'chip', 'overripe', 'unripe', 'sweetened', 'concentrate', 'strained', 'fried', 'coated', 'breaded', 'cake', 'patty', 'patties', 'sandwich', 'salad', 'stick', 'scalloped', 'flavored', 'pie', 'soup', 'casserole', 'dip', 'melon', 'nugget', 'alaska', 'getrocknet', 'gedorrt', 'paniert', 'frittiert']
// Words that mark the everyday version of a food; more of them ranks higher (English and Swiss German).
const STAPLE = ['raw', 'whole', 'plain', 'fresh', 'breast', 'rolled', 'ripe', 'skinless', 'boneless', 'brewed', 'roh', 'nature', 'naturell']
// a few foods have an everyday kind that is not a general word: rice is usually white, an egg a whole one
const STAPLE_FOR: Record<string, string[]> = { rice: ['white'], reis: ['poliert'], egg: ['whole'], eggs: ['whole'], ei: ['whole'] }
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c)

/** How close a misspelt query has to be to a name to be listed (pg_trgm's word_similarity). */
const FUZZY_MIN = 0.45
/** How many candidates the JavaScript pass looks at, at most. */
const FUZZY_CANDIDATES = 3000

export function searchFoodsQuery({ db, dialect, t }: RepoCtx, visible: SQL, input: FoodQuery): Promise<{ items: Food[]; hasMore: boolean }> {
  const foods = t.foods
  const { key } = input
  const where: SQL[] = [visible, isNull(foods.duplicateOf)]
  if (input.source?.length) where.push(inArray(foods.source, input.source as Food['source'][]))
  if (input.hasBarcode !== undefined) where.push(input.hasBarcode ? isNotNull(foods.barcode) : isNull(foods.barcode))
  if (input.complete) where.push(sql`${foods.completeness} >= 0.75`)
  if (input.category) where.push(dialect.ilike(foods.category, '%' + escapeLike(input.category) + '%'))
  if (input.mine) where.push(eq(foods.createdBy, input.userId))

  // protein per kcal; rows with almost no energy (broken records, water) do not get to win
  const energy = dialect.jsonNum(foods.nutrients, 'energy')
  const proteinDensity = dialect.descNullsLast(sql`(case when ${energy} >= 10 then ${dialect.jsonNum(foods.nutrients, 'protein')} / ${energy} end)`)
  const browse = async () => {
    const order = [...(input.sort === 'protein' ? [proteinDensity] : []), desc(foods.completeness), sql`${foods.name}`]
    const rows = await db
      .select()
      .from(foods)
      .where(and(...where))
      .orderBy(...order)
      .limit(input.pageSize + 1)
      .offset((input.page - 1) * input.pageSize)
    return { items: rows.slice(0, input.pageSize), hasMore: rows.length > input.pageSize }
  }
  if (!key) return browse()

  const W0 = dialect.wordStart
  const W1 = dialect.wordEnd
  // connecting words never have to match ("petto di pollo", "flocons d'avoine", "milk of ...")
  const words = key.split(' ').filter((w) => w.length > 0)
  const vi = input.locale === 'vi'
  const stop = vi ? STOPWORDS_VI : STOPWORDS
  const content = words.filter((w) => !stop.has(w))
  const picked = content.length ? content : words
  const tokens = (vi && input.vietnameseTokens ? input.vietnameseTokens(picked) : picked).slice(0, 8)
  const like = (w: string) => sql`${foods.searchText} like ${'%' + escapeLike(w) + '%'}`
  // each word, or its English equivalent ("haferflocken" -> "oats"), must appear
  const allTokens = sql.join(
    tokens.map((w) => {
      const alts = input.englishFor(w).map((a) => sql.join(a.split(' ').map(like), sql` and `))
      return alts.length ? sql`(${like(w)} or ${sql.join(alts.map((a) => sql`(${a})`), sql` or `)})` : like(w)
    }),
    sql` and `,
  )
  // the same query in English, for ranking
  const en = tokens.map((w) => input.englishFor(w)[0] ?? w).join(' ')
  // token match OR trigram word similarity, so "protien" still finds "protein" (in SQL where it can)
  const fuzzy = dialect.wordSimilarity(key, foods.searchText)
  where.push(fuzzy ? sql`((${allTokens}) or ${fuzzy} >= ${FUZZY_MIN})` : sql`(${allTokens})`)
  const first = input.englishFor(tokens[0])[0] ?? tokens[0]
  const unusual = UNUSUAL.filter((w) => !key.includes(w.slice(0, 5)))
  const staple = [...STAPLE, ...(STAPLE_FOR[tokens[0]] ?? [])].filter((w) => !key.includes(w))
  // names compared without commas, word by word: "chicken breast" is the start of "Chicken, breast, raw",
  // and "salmon" is not the start of "Salmonberries"
  const plain = sql`replace(${foods.searchText}, ',', '')`
  const startsWith = (w: string) => dialect.regex(plain, '^' + reEscape(w) + '(s|es)?' + W1)
  const d = t.diaryEntries
  const order: SQL[] = [
    sql`(case when ${allTokens} then 1 else 0 end) desc`,
    // lifters ask "which of these gives me the most protein for the calories?"
    ...(input.sort === 'protein' ? [proteinDensity] : []),
    // what this person actually eats beats any catalogue guess
    sql`(select count(*) from ${d} where ${d.userId} = ${input.userId} and ${d.foodId} = ${foods.id} and ${d.date} > ${dialect.daysAgo(120)}) desc`,
    // the plain food first: "chicken breast" means the meat, not fried coated breast or a salad, unless asked for
    ...(unusual.length ? [sql`(case when ${dialect.regex(foods.searchText, W0 + '(' + unusual.join('|') + ')(s|es|d|ed)?' + W1)} then 1 else 0 end) asc`] : []),
    // what was typed beats its translation: "Haferflocken" lists the Swiss record before "Oats";
    // in French "pomme" is the name of an apple, not the start of "Pommes frites"
    sql`(case when ${input.locale && input.locale !== 'en' ? dialect.regex(sql`lower(${input.locale === 'zh-Hant' ? sql`coalesce(${dialect.jsonText(foods.names, 'zh-Hant')}, ${dialect.jsonText(foods.names, 'zh-TW')})` : dialect.jsonText(foods.names, input.locale)})`, '^' + reEscape(input.q.trim().toLowerCase()) + '(s|es)?\\s*(,|\\(|$)') : sql`1 = 0`} then 3 when ${startsWith(key)} then 2 when ${startsWith(en)} then 1 else 0 end) desc`,
    // "milk whole" should list milk before "yogurt, whole milk": the name starts with the first word
    sql`(case when ${startsWith(tokens[0])} or ${startsWith(first)} then 1 else 0 end) desc`,
    // the everyday form: "chicken" means a raw breast, "oats" rolled, "banana" ripe, not overripe
    ...(staple.length ? [sql`${dialect.regexCount(foods.searchText, staple)} desc`] : []),
    ...(fuzzy ? [sql`greatest(${fuzzy}, ${dialect.wordSimilarity(en, foods.searchText)}) desc`] : []),
    sql`char_length(${foods.searchText}) asc`,
    desc(foods.completeness),
  ]
  return ranked(order)

  // the same food from three USDA datasets ("Broccoli, raw" x3) shows once, the best-ranked copy.
  // Done in SQL so page 2 continues where page 1 stopped instead of repeating hidden copies.
  // a final tiebreak keeps equally good results in the same order on every page
  async function ranked(order: SQL[]) {
    const ranking = sql.join([...order, sql`${foods.id}`], sql`, `)
    const r = db
      .select({ ...getTableColumns(foods), pos: sql<number>`row_number() over (order by ${ranking})`.as('pos') })
      .from(foods)
      .where(and(...where))
      .as('ranked')
    const copies = db
      .select({ ...Object.fromEntries(Object.keys(getTableColumns(foods)).map((k) => [k, r[k as keyof typeof r]])), pos: r.pos, copy: sql<number>`row_number() over (partition by ${r.searchText} order by ${r.pos})`.as('copy') })
      .from(r)
      .as('copies')
    const rows = await db
      .select()
      .from(copies)
      .where(sql`${copies.copy} = 1`)
      .orderBy(copies.pos)
      .limit(input.pageSize + 1)
      .offset((input.page - 1) * input.pageSize)
    const items = rows.map(({ copy: _c, pos: _p, ...f }) => f as unknown as Food)
    const page = { items: items.slice(0, input.pageSize), hasMore: items.length > input.pageSize }
    if (fuzzy || page.hasMore) return page
    // No trigrams in SQL: after the names that hold every word come the ones a misspelling is close
    // to (protien), as one list that pages on. Where this page starts in it: past the word matches
    // (one per name, as above), so many places into the close ones.
    const room = input.pageSize - page.items.length
    const [{ n }] = await db.select({ n: countDistinct(foods.searchText) }).from(foods).where(and(...where))
    const start = Math.max(0, (input.page - 1) * input.pageSize - Number(n))
    const extra = (await closeNames()).slice(start, start + room + 1)
    return { items: [...page.items, ...extra.slice(0, room)], hasMore: extra.length > room }
  }

  /** Names close to a misspelt query that do not hold every word, best first, one per name (at most a few hundred). */
  async function closeNames(): Promise<Food[]> {
    const longest = [...tokens].sort((a, b) => b.length - a.length)[0] ?? ''
    if (longest.length < 4) return []
    // candidates share a run of three letters with one of the words: with the longest only,
    // "uncooked white rice" would look at nothing but cooked foods and miss the white rice
    const grams = new Set<string>()
    for (const w of [...tokens].sort((a, b) => b.length - a.length)) for (let i = 0; i + 3 <= w.length; i++) grams.add(w.slice(i, i + 3))
    const base = where.slice(0, -1) // everything but the word match
    const candidates = await db
      .select()
      .from(foods)
      .where(and(...base, sql`not (${allTokens})`, or(...[...grams].slice(0, 16).map((g) => like(g)))))
      .limit(FUZZY_CANDIDATES)
    const seen = new Set<string>()
    return candidates
      .map((f) => ({ f, s: wordSimilarity(key, f.searchText) }))
      .filter((x) => x.s >= FUZZY_MIN)
      .sort((a, b) => b.s - a.s || a.f.searchText.length - b.f.searchText.length || (a.f.id < b.f.id ? -1 : 1))
      .filter((x) => !seen.has(x.f.searchText) && !!seen.add(x.f.searchText))
      .slice(0, 500)
      .map((x) => x.f)
  }
}
