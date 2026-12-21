// MariaDB (10.11 and later).
//
// What PostgreSQL does in one statement takes a few here:
//   RETURNING     -> the keys are known or locked first, the row is read back afterwards, all in
//                    one transaction (a nested one is a savepoint)
//   ON CONFLICT   -> ON DUPLICATE KEY UPDATE; VALUES(col) is PostgreSQL's excluded.col
//   a claim       -> insert, and a duplicate key (1062) means somebody else has it
//   jsonb ops     -> JSON_VALUE, JSON_CONTAINS_PATH, JSON_MERGE_PATCH
//   regex         -> REGEXP (PCRE): \b for a word boundary, (?i) for case-insensitive
//   pg_trgm       -> none: hasTrigrams is false and repositories score misspellings in JavaScript
import { and, eq, getTableColumns, inArray, or, sql, type Column, type SQL } from 'drizzle-orm'
import { getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core'
import type { Db } from '../index'
import type { Dialect, Expr } from './types'

/** A JSON path as a literal: '$."a"."b"' (keys come from code and settings, quoted all the same). */
function jpath(keys: string[]): SQL {
  const p = '$' + keys.map((k) => '."' + k.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join('')
  return sql.raw("'" + p.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'")
}

type AnyRow = Record<string, unknown>
type MyDb = {
  insert: (t: unknown) => { values: (v: unknown) => Promise<unknown> & { onDuplicateKeyUpdate: (o: { set: unknown }) => Promise<unknown> } }
  update: (t: unknown) => { set: (s: unknown) => { where: (w: unknown) => Promise<unknown> } }
  delete: (t: unknown) => { where: (w: unknown) => Promise<unknown> }
  select: (f?: unknown) => { from: (t: unknown) => { where: (w: unknown) => Promise<AnyRow[]> & { for: (s: 'update') => Promise<AnyRow[]> } } }
  transaction: <T>(fn: (tx: MyDb) => Promise<T>) => Promise<T>
}
const my = (db: unknown) => db as MyDb

interface Shape {
  /** property name -> column */
  cols: [string, Column][]
  /** the primary key's properties */
  pk: string[]
  /** a property filled by AUTO_INCREMENT */
  serial: string | null
}
const shapes = new WeakMap<object, Shape>()
function shape(table: unknown): Shape {
  let s = shapes.get(table as object)
  if (!s) {
    const cols = Object.entries(getTableColumns(table as MySqlTable)) as [string, Column][]
    const cfg = getTableConfig(table as MySqlTable)
    const keyOf = (c: Column) => cols.find(([, x]) => x === c || x.name === c.name)![0]
    const pk = cfg.primaryKeys[0] ? cfg.primaryKeys[0].columns.map((c) => keyOf(c as never)) : cols.filter(([, c]) => c.primary).map(([k]) => k)
    const serial = cols.find(([, c]) => (c as Column & { autoIncrement?: boolean }).autoIncrement)?.[0] ?? null
    s = { cols, pk, serial }
    shapes.set(table as object, s)
  }
  return s
}
const colOf = (s: Shape, key: string) => s.cols.find(([k]) => k === key)![1]
const keysOfTarget = (s: Shape, target: Column | Column[]) => (Array.isArray(target) ? target : [target]).map((c) => s.cols.find(([, x]) => x === c || x.name === c.name)![0])

/** rows whose `keys` match one of the tuples */
function matching(s: Shape, keys: string[], tuples: unknown[][]): SQL {
  if (keys.length === 1) return inArray(colOf(s, keys[0]), tuples.map((t) => t[0]))
  return or(...tuples.map((t) => and(...keys.map((k, i) => eq(colOf(s, k), t[i])))))!
}

/** Fill in what the database would make: the $defaultFn of every column (ids above all). */
function filled(s: Shape, values: AnyRow): AnyRow {
  const out = { ...values }
  for (const [k, c] of s.cols) {
    const fn = (c as Column & { defaultFn?: () => unknown }).defaultFn
    if (out[k] === undefined && fn) out[k] = fn()
  }
  return out
}

function byTuples(rows: AnyRow[], keys: string[], wanted: unknown[][]): AnyRow[] {
  const at = new Map(rows.map((r) => [JSON.stringify(keys.map((k) => norm(r[k]))), r]))
  return wanted.flatMap((t) => {
    const r = at.get(JSON.stringify(t.map(norm)))
    return r ? [r] : []
  })
}
const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v)

function isDuplicate(e: unknown): boolean {
  for (let x = e as { errno?: number; code?: string; cause?: unknown } | undefined; x; x = x.cause as never) {
    if (x.errno === 1062 || x.code === 'ER_DUP_ENTRY') return true
  }
  return false
}

async function insertReturning(db: Db, table: unknown, values: AnyRow | AnyRow[]): Promise<AnyRow[]> {
  const s = shape(table)
  const list = (Array.isArray(values) ? values : [values]).map((v) => filled(s, v))
  if (!list.length) return []
  return my(db).transaction(async (tx) => {
    const res = (await tx.insert(table).values(list)) as unknown as [{ insertId?: number }]
    if (s.serial && s.pk.length === 1 && s.pk[0] === s.serial && list.some((v) => v[s.serial!] === undefined)) {
      // AUTO_INCREMENT: consecutive ids from the first one of this statement
      const first = Number(res[0]?.insertId)
      list.forEach((v, i) => (v[s.serial!] ??= first + i))
    }
    const tuples = list.map((v) => s.pk.map((k) => v[k]))
    return byTuples(await tx.select().from(table).where(matching(s, s.pk, tuples)), s.pk, tuples)
  })
}

async function upsertReturning(db: Db, table: unknown, values: AnyRow | AnyRow[], o: { target: Column | Column[]; set: AnyRow }): Promise<AnyRow[]> {
  const s = shape(table)
  const list = (Array.isArray(values) ? values : [values]).map((v) => filled(s, v))
  if (!list.length) return []
  const keys = keysOfTarget(s, o.target)
  return my(db).transaction(async (tx) => {
    await tx.insert(table).values(list).onDuplicateKeyUpdate({ set: o.set })
    // the row is found by the key that decided between insert and update
    const tuples = list.map((v) => keys.map((k) => v[k]))
    return byTuples(await tx.select().from(table).where(matching(s, keys, tuples)), keys, tuples)
  })
}

export const mysqlDialect: Dialect = {
  name: 'mysql',

  jsonText: (doc, ...keys) => sql<string | null>`json_value(${doc}, ${jpath(keys)})`,
  jsonPluck: (doc, key, field) => sql<string>`coalesce(json_extract(${doc}, ${sql.raw("'$." + JSON.stringify(key).replace(/'/g, "''") + '[*].' + JSON.stringify(field).replace(/'/g, "''") + "'")}), '')`,
  jsonNum: (doc, ...keys) => sql<number | null>`cast(json_value(${doc}, ${jpath(keys)}) as double)`,
  // JSON_VALUE turns true into '1': the type tells a boolean from the number 1
  jsonIsTrue: (doc, ...keys) => sql<boolean>`(json_type(json_extract(${doc}, ${jpath(keys)})) = 'BOOLEAN' and json_value(${doc}, ${jpath(keys)}) = '1')`,
  jsonHas: (doc, key) => sql<boolean>`(json_contains_path(${doc}, 'one', ${jpath([key])}) = 1)`,
  jsonArrayHas: (doc, value) => sql<boolean>`(json_contains(${doc}, ${JSON.stringify(value)}) = 1)`,
  jsonMerge: (a, b) => sql`json_merge_patch(${a}, ${b})`,

  // the columns compare byte for byte (utf8mb4_bin, as PostgreSQL does): ilike lowers both sides
  ilike: (expr, pattern) => sql<boolean>`(lower(${expr}) like lower(${pattern}))`,
  wordStart: '\\b',
  wordEnd: '\\b',
  regex: (expr, pattern, o = {}) => sql<boolean>`(${expr} ${sql.raw(o.negate ? 'not regexp' : 'regexp')} ${(o.caseInsensitive ? '(?i)' : '') + pattern})`,
  splitFirst: (expr, sep) => sql<string>`substring_index(${expr}, ${sep}, 1)`,
  concat: (...parts) => sql<string>`concat(${sql.join(parts.map((p) => sql`${p}`), sql`, `)})`,
  // no regexp_count: how many of the words occur, not how often
  regexCount: (expr, words) => sql<number>`(${sql.join(words.map((w) => sql`(${expr} regexp ${'\\b' + w + '\\b'})`), sql` + `)})`,

  descNullsLast: (expr) => sql`(${expr} is null), ${expr} desc`,
  daysAgo: (n) => sql`(current_date - interval ${sql.raw(String(Math.trunc(n)))} day)`,

  hasTrigrams: false,
  wordSimilarity: () => null,
  similarity: () => null,

  insertReturning: insertReturning as never,
  insertOrIgnore: async (db, table, values) => {
    const s = shape(table)
    // a no-op update instead of INSERT IGNORE, which would hide other errors too
    const [k, c] = s.cols.find(([key]) => key === s.pk[0]) ?? s.cols[0]
    await my(db)
      .insert(table)
      .values(values)
      .onDuplicateKeyUpdate({ set: { [k]: sql`${sql.identifier(c.name)}` } })
  },
  claim: async (db, table, values) => {
    try {
      await my(db).insert(table).values(filled(shape(table), values as AnyRow))
      return true
    } catch (e) {
      if (isDuplicate(e)) return false
      throw e
    }
  },
  upsert: async (db, table, values, o) => void (await my(db).insert(table).values(values).onDuplicateKeyUpdate({ set: o.set })),
  upsertReturning: upsertReturning as never,
  excluded: (col) => sql`values(${sql.identifier(col.name)})`,
  upsertFlag: (name, cond) => {
    if (!/^\w+$/.test(name)) throw new Error(`bad flag name ${name}`)
    return { first: sql`(${sql.raw('@' + name)} := (${cond}))`, again: sql.raw('@' + name) }
  },
  updateReturning: (async (db: Db, table: unknown, set: AnyRow, where: SQL | undefined) => {
    const s = shape(table)
    return my(db).transaction(async (tx) => {
      // the rows are picked (and locked) first: the update may change what `where` looks at
      const picked = await tx.select().from(table).where(where).for('update')
      if (!picked.length) return []
      const tuples = picked.map((r) => s.pk.map((k) => r[k]))
      await tx.update(table).set(set).where(matching(s, s.pk, tuples))
      return byTuples(await tx.select().from(table).where(matching(s, s.pk, tuples)), s.pk, tuples)
    })
  }) as never,
  deleteReturning: (async (db: Db, table: unknown, where: SQL | undefined) => {
    const s = shape(table)
    return my(db).transaction(async (tx) => {
      const gone = await tx.select().from(table).where(where).for('update')
      if (gone.length) await tx.delete(table).where(matching(s, s.pk, gone.map((r) => s.pk.map((k) => r[k]))))
      return gone
    })
  }) as never,

  // mysql2 answers db.execute() with [rows, fields]
  rows: <T>(result: unknown) => (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[],
}

export type { Expr }
