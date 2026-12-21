// Everything that is written differently on PostgreSQL (and PGlite) and on MariaDB.
// Repositories build their queries with Drizzle and take every dialect-specific piece from here;
// nothing outside src/db and src/repos needs to know which database it talks to.
import type { SQL } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { Db } from '../index'

export type DialectName = 'postgres' | 'mysql'
export type Expr = SQL | AnyPgColumn
type Row<T extends PgTable> = T['$inferSelect']
type Insert<T extends PgTable> = T['$inferInsert']
/** Values for an update: plain values or SQL, per column. */
export type SetOf<T extends PgTable> = { [K in keyof Insert<T>]?: Insert<T>[K] | SQL }

export interface Dialect {
  name: DialectName

  // ------------------------------------------------------------------ JSON documents --
  /** The text at a path inside a JSON column (null when missing). */
  jsonText(doc: Expr, ...path: string[]): SQL<string | null>
  /** The `field` of every object in the array doc.key, joined by spaces ('' when there is none); for word tests, not display. */
  jsonPluck(doc: Expr, key: string, field: string): SQL<string>
  /** The number at a path inside a JSON column. */
  jsonNum(doc: Expr, ...path: string[]): SQL<number | null>
  /** Whether the value at a path is JSON true. */
  jsonIsTrue(doc: Expr, ...path: string[]): SQL<boolean>
  /** Whether a JSON object has the key (at the top level). */
  jsonHas(doc: Expr, key: string): SQL<boolean>
  /** Whether a JSON array (at the top level) holds this string. */
  jsonArrayHas(doc: Expr, value: string): SQL<boolean>
  /** A JSON object with b's keys laid over a's. */
  jsonMerge(a: Expr, b: SQL): SQL

  // ------------------------------------------------------------------- text and regex --
  /** Case-insensitive LIKE. */
  ilike(expr: Expr, pattern: string): SQL<boolean>
  /** A word boundary at the start / end of a regular-expression word. */
  wordStart: string
  wordEnd: string
  /** expr matches the regular expression (POSIX ERE plus the word boundaries above). */
  regex(expr: Expr, pattern: string, opts?: { negate?: boolean; caseInsensitive?: boolean }): SQL<boolean>
  /** The part of expr before the first sep. */
  splitFirst(expr: Expr, sep: string): SQL<string>
  /** Text joined together. */
  concat(...parts: (Expr | string)[]): SQL<string>
  /** How many of the words occur in expr as whole words (Postgres counts repeats too). */
  regexCount(expr: Expr, words: string[]): SQL<number>

  // ------------------------------------------------------------------ order and dates --
  /** Descending, NULLs last. */
  descNullsLast(expr: Expr): SQL
  /** current_date minus n days. */
  daysAgo(n: number): SQL

  // --------------------------------------------------------------------- similarity --
  /** Trigram similarity in SQL; false where the database has none (the repo then scores in JS). */
  hasTrigrams: boolean
  /** pg_trgm's word_similarity(a, b); null where hasTrigrams is false. */
  wordSimilarity(a: Expr | string, b: Expr | string): SQL<number> | null
  /** pg_trgm's similarity(a, b); null where hasTrigrams is false. */
  similarity(a: Expr | string, b: Expr | string): SQL<number> | null

  // ------------------------------------------------------------------------- writes --
  insertReturning<T extends PgTable>(db: Db, table: T, values: Insert<T> | Insert<T>[]): Promise<Row<T>[]>
  /** Insert, and on a key conflict leave the row as it is. */
  insertOrIgnore<T extends PgTable>(db: Db, table: T, values: Insert<T> | Insert<T>[]): Promise<void>
  /** Insert one row unless the key is taken: true if this call inserted it (a claim). */
  claim<T extends PgTable>(db: Db, table: T, values: Insert<T>): Promise<boolean>
  /** Insert, and on a conflict on `target` update with `set` (use excluded() for the new values). */
  upsert<T extends PgTable>(db: Db, table: T, values: Insert<T> | Insert<T>[], o: { target: AnyPgColumn | AnyPgColumn[]; set: SetOf<T> }): Promise<void>
  upsertReturning<T extends PgTable>(db: Db, table: T, values: Insert<T> | Insert<T>[], o: { target: AnyPgColumn | AnyPgColumn[]; set: SetOf<T> }): Promise<Row<T>[]>
  /** In an upsert's `set`: the value the insert would have written into this column. */
  excluded(col: AnyPgColumn): SQL
  /**
   * A condition several columns of one upsert's `set` test: `first` goes into the column that comes
   * first in the table (Drizzle writes the set in table order), `again` into the later ones. MariaDB
   * assigns in order and, once a JSON column is assigned, its VALUES() reads back broken JSON; so it
   * evaluates the condition once into a session variable. PostgreSQL just repeats it.
   */
  upsertFlag(name: string, cond: SQL): { first: SQL; again: SQL }
  updateReturning<T extends PgTable>(db: Db, table: T, set: SetOf<T>, where: SQL | undefined): Promise<Row<T>[]>
  deleteReturning<T extends PgTable>(db: Db, table: T, where: SQL | undefined): Promise<Row<T>[]>

  // -------------------------------------------------------------------------- reads --
  /** The rows of db.execute(), whatever shape the driver hands back. */
  rows<T>(result: unknown): T[]
}
