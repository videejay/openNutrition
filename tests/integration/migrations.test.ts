// Liquibase took over from drizzle's migrator. These make sure that changed nothing:
//  - a fresh database from the baseline changesets has exactly the schema drizzle's 0000–0017 made
//    (the changesets after it build on that, on a fresh database and on a taken-over one alike),
//  - a database drizzle left at an older migration is finished and then taken over, data intact,
//  - the runner is safe to repeat and keeps Liquibase's ledger the way Liquibase does.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '@/db'
import { pgliteClient, loadChangelog } from '@/db/migrate/clients'
import { runChangelog } from '@/db/migrate/runner'

const LEGACY = path.join(process.cwd(), 'db', 'legacy-drizzle')
const temps: string[] = []
afterAll(async () => {
  for (const t of temps) await rm(t, { recursive: true, force: true })
})

/** A copy of the drizzle migrations that stops after `upTo` (index into the journal). */
async function legacyFolder(upTo: number): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'on-legacy-'))
  temps.push(dir)
  await cp(LEGACY, dir, { recursive: true })
  const journal = JSON.parse(await readFile(path.join(dir, 'meta/_journal.json'), 'utf8'))
  journal.entries = journal.entries.slice(0, upTo + 1)
  await writeFile(path.join(dir, 'meta/_journal.json'), JSON.stringify(journal))
  return dir
}

async function drizzleDb(upTo = 17): Promise<PGlite> {
  const client = new PGlite({ extensions: { pg_trgm } })
  await client.waitReady
  await migrate(drizzle(client) as never, { migrationsFolder: await legacyFolder(upTo) })
  return client
}

/** The changelog with only the baseline changesets, or only the ones after it. */
async function part(baseline: boolean) {
  const log = await loadChangelog('postgresql')
  return { ...log, changeSets: log.changeSets.filter((c) => c.baseline === baseline) }
}

const LEDGERS =`('databasechangelog', 'databasechangeloglock')`

async function shape(c: PGlite) {
  const columns = (
    await c.query<Record<string, string>>(
      `select table_name, column_name, data_type, is_nullable, column_default, is_identity from information_schema.columns
       where table_schema = 'public' and table_name not in ${LEDGERS} order by table_name, column_name`,
    )
  ).rows.map((r) => {
    // import_runs.id: drizzle made a serial, Liquibase an identity column; both number new rows the same way
    if (r.table_name === 'import_runs' && r.column_name === 'id') return { ...r, column_default: 'auto', is_identity: 'auto' }
    return r
  })
  const indexes = (
    await c.query(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and tablename not in ${LEDGERS} order by indexname`)
  ).rows
  const constraints = (
    await c.query(
      `select t.relname as table, k.conname, k.contype, pg_get_constraintdef(k.oid) as def
       from pg_constraint k join pg_class t on t.oid = k.conrelid join pg_namespace n on n.oid = t.relnamespace
       where n.nspname = 'public' and t.relname not in ${LEDGERS} order by k.conname`,
    )
  ).rows
  const extensions = (await c.query(`select extname from pg_extension order by extname`)).rows
  return { columns, indexes, constraints, extensions }
}

describe('Liquibase baseline', () => {
  it('makes exactly the schema drizzle migrations 0000-0017 made', async () => {
    const old = await drizzleDb()
    const fresh = new PGlite({ extensions: { pg_trgm } })
    await fresh.waitReady
    await runChangelog(pgliteClient(fresh), await part(true))
    const [a, b] = [await shape(old), await shape(fresh)]
    expect(b.columns).toEqual(a.columns)
    expect(b.indexes).toEqual(a.indexes)
    expect(b.constraints).toEqual(a.constraints)
    expect(b.extensions).toEqual(a.extensions)
    await old.close()
    await fresh.close()
  })

  it('takes over a database drizzle left at 0012: finishes it to 0017, keeps its rows, runs nothing twice', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'on-bridge-'))
    temps.push(dir)
    const old = new PGlite({ dataDir: dir, extensions: { pg_trgm } })
    await old.waitReady
    await migrate(drizzle(old) as never, { migrationsFolder: await legacyFolder(12) })
    await old.exec(`insert into users (email, display_name, settings) values ('old@example.test', 'Old', '{}')`)
    await old.close()

    const h = await createDb(`pglite:${dir}`)
    await h.close()
    const c = new PGlite({ dataDir: dir, extensions: { pg_trgm } })
    await c.waitReady
    expect((await c.query(`select email from users`)).rows).toEqual([{ email: 'old@example.test' }])
    // 0013–0017 were drizzle's to finish: their tables are there
    expect((await c.query(`select 1 from information_schema.tables where table_name in ('invites', 'pair_codes', 'day_notes', 'body_measurements')`)).rows).toHaveLength(4)
    const ledger = (await c.query<{ exectype: string; n: number }>(`select exectype, count(*)::int as n from databasechangelog group by exectype order by exectype`)).rows
    // the baseline is marked as run, what came after it really runs
    const later = (await part(false)).changeSets.length
    expect(ledger).toEqual([...(later ? [{ exectype: 'EXECUTED', n: later }] : []), { exectype: 'MARK_RAN', n: (await part(true)).changeSets.length }])
    // the reference: drizzle's 0017, then the changesets after the baseline
    const ref = await drizzleDb()
    await runChangelog(pgliteClient(ref), await part(false))
    const [a, b] = [await shape(ref), await shape(c)]
    expect(b.columns).toEqual(a.columns)
    expect(b.constraints).toEqual(a.constraints)
    await ref.close()
    await c.close()
  })

  it('runs every changeset once, in order, with the checksum Liquibase computed', async () => {
    const c = new PGlite({ extensions: { pg_trgm } })
    await c.waitReady
    const log = await loadChangelog('postgresql')
    const first = await runChangelog(pgliteClient(c), log)
    expect(first.executed).toHaveLength(log.changeSets.length)
    const again = await runChangelog(pgliteClient(c), log)
    expect(again).toEqual({ executed: [], markedRan: [] })
    const rows = (await c.query<{ id: string; md5sum: string; orderexecuted: number; filename: string }>(`select id, md5sum, orderexecuted, filename from databasechangelog order by orderexecuted`)).rows
    expect(rows.map((r) => r.id)).toEqual(log.changeSets.map((s) => s.id))
    expect(rows.map((r) => r.md5sum)).toEqual(log.changeSets.map((s) => s.md5sum))
    expect(rows.every((r) => r.filename.startsWith('db/changelog/'))).toBe(true)
    await c.close()
  })

  it('leaves nothing behind when a changeset fails', async () => {
    const c = new PGlite({ extensions: { pg_trgm } })
    await c.waitReady
    const log = await loadChangelog('postgresql')
    const broken = { ...log, changeSets: [...log.changeSets, { ...log.changeSets[0], id: 'broken', statements: ['create table broken_one (id int)', 'select * from no_such_table'] }] }
    await expect(runChangelog(pgliteClient(c), broken)).rejects.toThrow(/broken/)
    expect((await c.query(`select 1 from information_schema.tables where table_name = 'broken_one'`)).rows).toHaveLength(0)
    expect((await c.query(`select 1 from databasechangelog where id = 'broken'`)).rows).toHaveLength(0)
    await c.close()
  })
})
