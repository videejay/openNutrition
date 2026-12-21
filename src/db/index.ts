// Database connection.
//
// DATABASE_URL selects the driver:
//   postgres://user:pass@host:5432/db  -> PostgreSQL via postgres.js (production)
//   pglite:memory                       -> in-process Postgres (WASM), in memory (tests)
//   pglite:./data/pglite                -> in-process Postgres persisted to a directory (dev / e2e)
//   mysql://user:pass@host:3306/db      -> MariaDB 10.11+ via mysql2 (mariadb:// works too), see mysql.ts
//
// All of them hand out a Drizzle handle typed as the PostgreSQL one; the repositories (src/repos)
// take what differs from the dialect, see store.ts. PGlite is single-process; never point two
// servers at the same pglite directory.

import path from 'node:path'
import { drizzle as drizzlePostgres, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from './schema'
import type { MigrationClient } from './migrate/types'
import { safeDatabaseUrl } from './url'

export type Db = PostgresJsDatabase<typeof schema>

interface DbHandle {
  db: Db
  close: () => Promise<void>
}

// Migrations drizzle made before Liquibase took over; only used to finish an old database to 0017.
const LEGACY_MIGRATIONS = path.join(process.cwd(), 'db', 'legacy-drizzle')

/**
 * Brings a database up to db/changelog (as generated into db/generated/). A database drizzle's
 * migrator made is first finished to drizzle's last migration (0017); the Liquibase baseline then
 * records itself as already run there.
 */
async function migrateWith(client: MigrationClient, finishLegacy: () => Promise<void>, opts: MigrateOpts) {
  const { loadChangelog } = await import('./migrate/clients')
  const { runChangelog, migratedByDrizzle } = await import('./migrate/runner')
  if (await client.session(migratedByDrizzle)) await finishLegacy()
  if (opts.migrate) await runChangelog(client, await loadChangelog(client.dbms))
}

interface MigrateOpts {
  /** Apply db/generated/ with the TypeScript runner (the default for PGlite). */
  migrate?: boolean
  /** Only finish a drizzle-made database to 0017, for real Liquibase to take over (scripts/migrate.ts). */
  finishLegacy?: boolean
}

export async function createDb(url: string, opts: MigrateOpts = {}): Promise<DbHandle> {
  if (/^(mysql|mariadb):/.test(url)) {
    const { createMysqlDb } = await import('./mysql')
    return createMysqlDb(url, { migrate: opts.migrate })
  }
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite')
    const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm')
    const { drizzle } = await import('drizzle-orm/pglite')
    const target = url.slice('pglite:'.length)
    const dataDir = target === 'memory' || target === '' ? undefined : target
    const client = new PGlite({ ...(dataDir ? { dataDir } : {}), extensions: { pg_trgm } })
    await client.waitReady
    const db = drizzle(client, { schema }) as unknown as Db
    const migrate = opts.migrate ?? true
    if (migrate || opts.finishLegacy) {
      const { pgliteClient } = await import('./migrate/clients')
      await migrateWith(
        pgliteClient(client),
        async () => {
          const { migrate } = await import('drizzle-orm/pglite/migrator')
          await migrate(db as never, { migrationsFolder: LEGACY_MIGRATIONS })
        },
        { migrate },
      )
    }
    return { db, close: () => client.close() }
  }

  const postgres = (await import('postgres')).default
  const client = postgres(safeDatabaseUrl(url), { max: Number(process.env.DATABASE_POOL_MAX ?? 10), onnotice: () => {} })
  const db = drizzlePostgres(client, { schema })
  if (opts.migrate || opts.finishLegacy) {
    const { postgresJsClient } = await import('./migrate/clients')
    await migrateWith(
      postgresJsClient(client),
      async () => {
        const { migrate } = await import('drizzle-orm/postgres-js/migrator')
        await migrate(db, { migrationsFolder: LEGACY_MIGRATIONS })
      },
      opts,
    )
  } else {
    const { postgresJsClient } = await import('./migrate/clients')
    const { warnIfBehind } = await import('./migrate/warn')
    await warnIfBehind(postgresJsClient(client))
  }
  return { db, close: () => client.end() }
}

const g = globalThis as unknown as { __onDb?: Promise<DbHandle> }

/** Process-wide database. Migrates automatically for PGlite, or when AUTO_MIGRATE=true. */
export function getDb(): Promise<Db> {
  if (!g.__onDb) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL is not set (see .env.example)')
    const auto = url.startsWith('pglite:') || process.env.AUTO_MIGRATE === 'true'
    g.__onDb = createDb(url, { migrate: auto }).catch((e) => {
      g.__onDb = undefined
      throw e
    })
  }
  return g.__onDb.then((h) => h.db)
}

/** Closes the process database (on shutdown): PGlite writes its data out, postgres ends the pool. */
export async function closeDb(): Promise<void> {
  const open = g.__onDb
  g.__onDb = undefined
  if (open) await (await open).close()
}

/** Test helper: swap the process database. */
export function setDbForTests(handle: DbHandle | undefined) {
  g.__onDb = handle ? Promise.resolve(handle) : undefined
}

export { warnIfBehind } from './migrate/warn'
export { schema }
