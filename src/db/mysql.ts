// MariaDB: the connection pool, the checks a new database needs, and its migrations.
// Loaded only for a mysql:// or mariadb:// DATABASE_URL (never in the phone build).
import { createPool, type Pool } from 'mysql2'
import { drizzle } from 'drizzle-orm/mysql2'
import { mysqlDialect } from './dialect/mysql'
import { mysqlTables } from './schema.mysql'
import { registerMysql } from './store'
import type { Db } from './index'
import type { MigrationClient } from './migrate/types'

/** The oldest MariaDB the changelog and the dialect are tested with (JSON_VALUE, window functions, PCRE). */
export const MIN_VERSION = [10, 11] as const
/** Byte-for-byte comparison, as PostgreSQL does: "Apple" and "apple" are two names, a unique email is exact. */
export const COLLATION = 'utf8mb4_bin'

export function mysqlPool(url: string): Pool {
  const u = new URL(url.replace(/^mariadb:/, 'mysql:'))
  const pool = createPool({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')),
    connectionLimit: Number(process.env.DATABASE_POOL_MAX ?? 10),
    charset: 'utf8mb4_bin',
    // DATETIME has no zone: everything is written and read as UTC, in JS and in the database alike
    timezone: 'Z',
    dateStrings: true,
    supportBigNumbers: true,
    ...(u.searchParams.get('ssl') === 'true' ? { ssl: {} } : {}),
  })
  pool.on('connection', (c) => {
    c.query("SET time_zone = '+00:00'")
  })
  return pool
}

export function mysqlMigrationClient(pool: Pool): MigrationClient {
  const p = pool.promise()
  return {
    dbms: 'mariadb',
    async session(fn) {
      const conn = await p.getConnection()
      try {
        return await fn({
          dbms: 'mariadb',
          exec: async (q) => void (await conn.query(q)),
          query: async <T>(q: string, params?: unknown[]) => (await conn.query(q, params))[0] as T[],
        })
      } finally {
        conn.release()
      }
    },
  }
}

/**
 * MariaDB 10.11 or later, and a database that compares text byte for byte. An empty database is
 * switched to utf8mb4_bin; one that already has tables in another collation is refused.
 */
export async function prepareDatabase(pool: Pool) {
  const p = pool.promise()
  const [[v]] = (await p.query('select version() as v')) as unknown as [{ v: string }[]]
  const m = /^(\d+)\.(\d+)/.exec(v.v)
  const isMaria = /mariadb/i.test(v.v)
  if (!m || !isMaria || Number(m[1]) < MIN_VERSION[0] || (Number(m[1]) === MIN_VERSION[0] && Number(m[2]) < MIN_VERSION[1])) {
    throw new Error(`openNutrition needs MariaDB ${MIN_VERSION.join('.')} or later; this server is ${v.v}`)
  }
  const [[db]] = (await p.query(
    'select schema_name as name, default_character_set_name as charset, default_collation_name as collation from information_schema.schemata where schema_name = database()',
  )) as unknown as [{ name: string; charset: string; collation: string }[]]
  if (!db) throw new Error('DATABASE_URL names no database (mysql://user:pass@host:3306/<database>)')
  if (db.collation === COLLATION) return
  const [[t]] = (await p.query('select count(*) as n from information_schema.tables where table_schema = database()')) as unknown as [{ n: number }[]]
  if (Number(t.n) > 0) {
    throw new Error(`the database ${db.name} uses ${db.collation}; openNutrition needs ${COLLATION} (create it with: CREATE DATABASE ${db.name} CHARACTER SET utf8mb4 COLLATE ${COLLATION})`)
  }
  await p.query(`ALTER DATABASE \`${db.name.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE ${COLLATION}`)
}

export async function createMysqlDb(url: string, opts: { migrate?: boolean }) {
  registerMysql({ dialect: mysqlDialect, t: mysqlTables })
  const pool = mysqlPool(url)
  try {
    await prepareDatabase(pool)
    if (opts.migrate) {
      const { loadChangelog } = await import('./migrate/clients')
      const { runChangelog } = await import('./migrate/runner')
      await runChangelog(mysqlMigrationClient(pool), await loadChangelog('mariadb'))
    } else {
      const { warnIfBehind } = await import('./migrate/warn')
      await warnIfBehind(mysqlMigrationClient(pool))
    }
  } catch (e) {
    await new Promise((r) => pool.end(r))
    throw e
  }
  const db = drizzle(pool, { mode: 'default' }) as unknown as Db
  return { db, close: () => new Promise<void>((resolve, reject) => pool.end((e) => (e ? reject(e) : resolve()))) }
}
