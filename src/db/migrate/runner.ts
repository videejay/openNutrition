// Applies the changesets Liquibase generated (db/generated/<dbms>.json) without Liquibase.
//
// It keeps Liquibase's own ledger (DATABASECHANGELOG) with the same ids, file names and checksums,
// so `liquibase update` / `liquibase status` against the same database afterwards finds everything
// already run. Two processes migrating at once are kept apart with the database's advisory lock
// (pg_advisory_lock / GET_LOCK), not with Liquibase's lock table, which stays Liquibase's.
import type { GeneratedChangelog, GeneratedChangeSet, MigrationClient, MigrationSession } from './types'

const LOCK_KEY = 'opennutrition.migrate'
// pg_advisory_lock takes a bigint: a fixed one derived from the name above
const PG_LOCK_ID = 7_316_402_115

export interface RunResult {
  executed: string[]
  markedRan: string[]
}

function quote(v: string | number | null): string {
  if (v === null) return 'NULL'
  if (typeof v === 'number') return String(v)
  return "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'"
}

/** Postgres keeps backslashes in standard strings; only MariaDB needs them doubled. */
function literal(s: MigrationSession, v: string | number | null): string {
  if (s.dbms === 'postgresql' && typeof v === 'string') return "'" + v.replace(/'/g, "''") + "'"
  return quote(v)
}

async function tableExists(s: MigrationSession, name: string): Promise<boolean> {
  const rows =
    s.dbms === 'postgresql'
      ? await s.query(`select 1 from information_schema.tables where table_schema = current_schema() and lower(table_name) = lower($1)`, [name])
      : await s.query(`select 1 from information_schema.tables where table_schema = database() and lower(table_name) = lower(?)`, [name])
  return rows.length > 0
}

/** A database drizzle's migrator made (before Liquibase): it keeps its ledger in drizzle.__drizzle_migrations. */
export async function migratedByDrizzle(s: MigrationSession): Promise<boolean> {
  if (s.dbms !== 'postgresql') return false
  const rows = await s.query(`select 1 from information_schema.tables where table_schema = 'drizzle' and table_name = '__drizzle_migrations'`)
  return rows.length > 0
}

async function lock(s: MigrationSession) {
  if (s.dbms === 'postgresql') await s.exec(`select pg_advisory_lock(${PG_LOCK_ID})`)
  else {
    const [row] = await s.query<{ ok: number | null }>(`select get_lock(?, 600) as ok`, [LOCK_KEY])
    if (Number(row?.ok) !== 1) throw new Error('could not take the migration lock within 10 minutes')
  }
}

async function unlock(s: MigrationSession) {
  if (s.dbms === 'postgresql') await s.exec(`select pg_advisory_unlock(${PG_LOCK_ID})`)
  else await s.query(`select release_lock(?)`, [LOCK_KEY])
}

const key = (c: { id: string; author: string; filename: string }) => `${c.filename}::${c.id}::${c.author}`

async function ledger(s: MigrationSession, log: GeneratedChangelog): Promise<{ ran: Set<string>; order: number }> {
  const rows = await s.query<{ id: string; author: string; filename: string; orderexecuted: number }>(
    `select ID as id, AUTHOR as author, FILENAME as filename, ORDEREXECUTED as orderexecuted from ${log.table}`,
  )
  const ran = new Set(rows.map((r) => key(r)))
  const order = rows.reduce((m, r) => Math.max(m, Number(r.orderexecuted)), 0)
  return { ran, order }
}

/** The changesets the database has not run yet (all of them before Liquibase's ledger exists). Takes no lock. */
export async function pendingChangeSets(client: MigrationClient, log: GeneratedChangelog): Promise<GeneratedChangeSet[]> {
  return client.session(async (s) => {
    if (!(await tableExists(s, log.table))) return log.changeSets
    const { ran } = await ledger(s, log)
    return log.changeSets.filter((c) => !ran.has(key(c)))
  })
}

async function record(s: MigrationSession, log: GeneratedChangelog, c: GeneratedChangeSet, order: number, execType: 'EXECUTED' | 'MARK_RAN', deployment: string) {
  const now = s.dbms === 'postgresql' ? 'now()' : 'now(3)'
  const v = (x: string | number | null) => literal(s, x)
  await s.exec(
    `INSERT INTO ${log.table} (ID, AUTHOR, FILENAME, DATEEXECUTED, ORDEREXECUTED, MD5SUM, DESCRIPTION, COMMENTS, EXECTYPE, CONTEXTS, LABELS, LIQUIBASE, DEPLOYMENT_ID) ` +
      `VALUES (${v(c.id)}, ${v(c.author)}, ${v(c.filename)}, ${now}, ${order}, ${v(c.md5sum)}, ${v(c.description)}, ${v(c.comments)}, ${v(execType)}, NULL, NULL, ${v(log.liquibase)}, ${v(deployment)})`,
  )
}

/**
 * Brings the database up to the changelog. Safe to run on every start and from several
 * processes at once. On a database drizzle migrated (legacyBridge.ts has brought it to 0017
 * first), the baseline changesets are recorded as MARK_RAN instead of being run.
 */
export async function runChangelog(client: MigrationClient, log: GeneratedChangelog): Promise<RunResult> {
  if (client.dbms !== log.dbms) throw new Error(`changelog for ${log.dbms} handed to a ${client.dbms} database`)
  return client.session(async (s) => {
    await lock(s)
    try {
      const result: RunResult = { executed: [], markedRan: [] }
      if (!(await tableExists(s, log.table))) for (const stmt of log.createTable) await s.exec(stmt)
      const { ran, order: last } = await ledger(s, log)
      let order = last
      const pending = log.changeSets.filter((c) => !ran.has(key(c)))
      if (!pending.length) return result
      const legacy = await migratedByDrizzle(s)
      // the same shape Liquibase uses: ten digits
      const deployment = String(Date.now()).slice(-10)
      for (const c of pending) {
        order++
        if (c.baseline && legacy) {
          await record(s, log, c, order, 'MARK_RAN', deployment)
          result.markedRan.push(c.id)
          continue
        }
        if (s.dbms === 'postgresql') {
          // DDL is transactional on Postgres: the changeset and its ledger row land together or not at all
          await s.exec('BEGIN')
          try {
            for (const stmt of c.statements) await s.exec(stmt)
            await record(s, log, c, order, 'EXECUTED', deployment)
            await s.exec('COMMIT')
          } catch (e) {
            await s.exec('ROLLBACK')
            throw new Error(`changeset ${key(c)} failed: ${(e as Error).message}`, { cause: e })
          }
        } else {
          // MariaDB commits every DDL statement on its own: the ledger row follows once all succeeded
          try {
            for (const stmt of c.statements) await s.exec(stmt)
          } catch (e) {
            throw new Error(`changeset ${key(c)} failed: ${(e as Error).message}`, { cause: e })
          }
          await record(s, log, c, order, 'EXECUTED', deployment)
        }
        result.executed.push(c.id)
      }
      return result
    } finally {
      await unlock(s)
    }
  })
}
