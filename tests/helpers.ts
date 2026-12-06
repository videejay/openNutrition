import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { createDb, setDbForTests, type Db } from '@/db'

/**
 * Run the SQL of one changeset again (a file under db/changelog), as an upgrade would: for tests of
 * changesets that repair existing rows. PostgreSQL SQL; statements end in ";" on their own line or
 * are split by a "--> statement-breakpoint" comment.
 */
export async function runMigration(db: Db, file: string) {
  const text = readFileSync(new URL(`../db/changelog/${file}`, import.meta.url), 'utf8')
  for (const stmt of text.split('--> statement-breakpoint')) if (stmt.trim()) await db.execute(sql.raw(stmt))
}

/**
 * The database the tests run on: in-memory PGlite, or a server from TEST_DATABASE_URL
 * (mysql://user:pass@host:3306/ or postgres://user:pass@host:5432/postgres). On a server every
 * freshDb() gets a database of its own, dropped again by close().
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? ''
export const testDbms: 'pglite' | 'mariadb' | 'postgresql' = /^(mysql|mariadb):/.test(TEST_DATABASE_URL) ? 'mariadb' : /^postgres/.test(TEST_DATABASE_URL) ? 'postgresql' : 'pglite'

/** A server database for one test file: its URL, and how to drop it. */
async function serverDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `ontest_${randomBytes(6).toString('hex')}`
  const u = new URL(TEST_DATABASE_URL)
  if (testDbms === 'mariadb') {
    const mysql = await import('mysql2/promise')
    const admin = () => mysql.createConnection({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) })
    const c = await admin()
    await c.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`)
    await c.end()
    u.pathname = `/${name}`
    return {
      url: u.toString(),
      drop: async () => {
        const d = await admin()
        await d.query(`DROP DATABASE IF EXISTS \`${name}\``)
        await d.end()
      },
    }
  }
  const postgres = (await import('postgres')).default
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
  await admin.unsafe(`CREATE DATABASE "${name}"`)
  await admin.end()
  u.pathname = `/${name}`
  return {
    url: u.toString(),
    drop: async () => {
      const d = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
      await d.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      await d.end()
    },
  }
}

/** A fresh database with all migrations applied, installed as the process db. */
export async function freshDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const server = testDbms === 'pglite' ? null : await serverDatabase()
  const h = await createDb(server?.url ?? 'pglite:memory', { migrate: true })
  setDbForTests(h)
  return {
    db: h.db,
    close: async () => {
      setDbForTests(undefined)
      await h.close()
      await server?.drop()
    },
  }
}

type AnyHandler = (req: Request, ctx: never) => Promise<Response>

export interface CallOpts {
  body?: unknown
  cookie?: string
  headers?: Record<string, string>
  params?: Record<string, string>
}

/** Invoke a Next route handler directly. */
export async function call(handler: AnyHandler, method: string, path: string, opts: CallOpts = {}) {
  const headers = new Headers(opts.headers)
  if (opts.cookie) headers.set('cookie', opts.cookie)
  let body: BodyInit | undefined
  if (opts.body instanceof FormData) body = opts.body
  else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers.set('content-type', 'application/json')
  }
  const req = new Request(`http://localhost${path}`, { method, headers, body })
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) } as never)
  const text = await res.text()
  let json: any = null // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { status: res.status, json, headers: res.headers }
}

export function cookieFrom(res: { headers: Headers }): string {
  const sc = res.headers.get('set-cookie') ?? ''
  return sc.split(';')[0]
}

let n = 0
/** Register a fresh user through the real route and return its cookie. */
export async function signUp(name = 'user'): Promise<{ cookie: string; id: string; email: string }> {
  const { POST } = await import('@/app/api/v1/auth/register/route')
  const email = `${name}${++n}-${Date.now()}@example.test`
  const r = await call(POST, 'POST', '/api/v1/auth/register', { body: { email, password: 'correct horse battery', displayName: name } })
  if (r.status !== 201) throw new Error('signUp failed: ' + JSON.stringify(r.json))
  return { cookie: cookieFrom(r), id: r.json.user.id, email }
}
