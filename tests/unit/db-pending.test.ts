// AUTO_MIGRATE off and a database behind the code: the server has to say so (Discord, Dec 9).
// What counts is Liquibase's ledger (DATABASECHANGELOG) against the generated changelog.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { warnIfBehind } from '../../src/db'
import { loadChangelog } from '../../src/db/migrate/clients'
import type { MigrationClient } from '../../src/db/migrate/types'

const log = await loadChangelog('postgresql')

/** A database whose ledger holds the first `ran` changesets (null: no ledger table yet). */
function db(ran: number | null): MigrationClient {
  const rows = log.changeSets.slice(0, ran ?? 0).map((c, i) => ({ id: c.id, author: c.author, filename: c.filename, orderexecuted: i + 1 }))
  return {
    dbms: 'postgresql',
    session: (fn) =>
      fn({
        dbms: 'postgresql',
        exec: async () => {},
        query: async (q: string) => (q.includes('information_schema.tables') ? (ran === null ? [] : [{ '?column?': 1 }]) : rows) as never,
      }),
  }
}

afterEach(() => vi.restoreAllMocks())

describe('pending migrations', () => {
  it('warns with the fix when the database is behind', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await warnIfBehind(db(log.changeSets.length - 2), log)
    expect(err).toHaveBeenCalledOnce()
    expect(String(err.mock.calls[0][0])).toContain('2 migrations behind')
    expect(String(err.mock.calls[0][0])).toContain('db:migrate')
  })

  it('counts every changeset before the ledger exists', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await warnIfBehind(db(null), log)
    expect(String(err.mock.calls[0][0])).toContain(`${log.changeSets.length} migrations behind`)
  })

  it('stays quiet when the database is current', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    await warnIfBehind(db(log.changeSets.length), log)
    expect(err).not.toHaveBeenCalled()
  })
})
