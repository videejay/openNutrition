// PostgreSQL and PGlite.
import { sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { Dialect, Expr } from './types'

function path(doc: Expr, keys: string[], lastAsText: boolean): SQL {
  let out = sql`${doc}`
  keys.forEach((k, i) => {
    out = i === keys.length - 1 && lastAsText ? sql`${out} ->> ${k}` : sql`${out} -> ${k}`
  })
  return out
}

/** Writes on Postgres go through Drizzle's pg builder as they always did. */
type PgWrite = {
  insert: (t: unknown) => {
    values: (v: unknown) => {
      returning: () => Promise<unknown[]>
      onConflictDoNothing: () => Promise<unknown> & { returning: () => Promise<unknown[]> }
      onConflictDoUpdate: (o: unknown) => Promise<unknown> & { returning: () => Promise<unknown[]> }
    }
  }
  update: (t: unknown) => { set: (s: unknown) => { where: (w: unknown) => { returning: () => Promise<unknown[]> } } }
  delete: (t: unknown) => { where: (w: unknown) => { returning: () => Promise<unknown[]> } }
}
const w = (db: unknown) => db as PgWrite

export const postgresDialect: Dialect = {
  name: 'postgres',

  jsonText: (doc, ...keys) => path(doc, keys, true) as SQL<string | null>,
  jsonPluck: (doc, key, field) =>
    sql<string>`coalesce((select string_agg(x->>${field}, ' ') from jsonb_array_elements(case when jsonb_typeof(${doc}->${key}) = 'array' then ${doc}->${key} else '[]'::jsonb end) x), '')`,
  jsonNum: (doc, ...keys) => sql<number | null>`(${path(doc, keys, true)})::float`,
  jsonIsTrue: (doc, ...keys) => sql<boolean>`(${path(doc, keys, true)})::boolean is true`,
  jsonHas: (doc, key) => sql<boolean>`${doc} ? ${key}`,
  jsonArrayHas: (doc, value) => sql<boolean>`${doc} @> ${JSON.stringify([value])}::jsonb`,
  jsonMerge: (a, b) => sql`${a} || ${b}`,

  ilike: (expr, pattern) => sql<boolean>`${expr} ilike ${pattern}`,
  wordStart: '\\m',
  wordEnd: '\\M',
  regex: (expr, pattern, o = {}) => sql<boolean>`${expr} ${sql.raw((o.negate ? '!' : '') + (o.caseInsensitive ? '~*' : '~'))} ${pattern}`,
  splitFirst: (expr, sep) => sql<string>`split_part(${expr}, ${sep}, 1)`,
  concat: (...parts) => sql<string>`(${sql.join(parts.map((p) => sql`${p}`), sql` || `)})`,
  regexCount: (expr, words) => sql<number>`regexp_count(${expr}, ${'\\m(' + words.join('|') + ')\\M'})`,

  descNullsLast: (expr) => sql`${expr} desc nulls last`,
  daysAgo: (n) => sql`current_date - ${sql.raw(String(Math.trunc(n)))}`,

  hasTrigrams: true,
  wordSimilarity: (a, b) => sql<number>`word_similarity(${a}, ${b})`,
  similarity: (a, b) => sql<number>`similarity(${a}, ${b})`,

  insertReturning: async (db, table, values) => (await w(db).insert(table).values(values).returning()) as never,
  insertOrIgnore: async (db, table, values) => void (await w(db).insert(table).values(values).onConflictDoNothing()),
  claim: async (db, table, values) => (await w(db).insert(table).values(values).onConflictDoNothing().returning()).length > 0,
  upsert: async (db, table, values, o) => void (await w(db).insert(table).values(values).onConflictDoUpdate({ target: o.target, set: o.set })),
  upsertReturning: async (db, table, values, o) => (await w(db).insert(table).values(values).onConflictDoUpdate({ target: o.target, set: o.set }).returning()) as never,
  excluded: (col: AnyPgColumn) => sql.raw(`excluded."${col.name}"`),
  upsertFlag: (_name, cond) => ({ first: cond, again: cond }),
  updateReturning: async (db, table, set, where) => (await w(db).update(table).set(set).where(where).returning()) as never,
  deleteReturning: async (db, table, where) => (await w(db).delete(table).where(where).returning()) as never,

  rows: <T>(result: unknown) => (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[],
}
