import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// 0019 was already applied before its Han range was corrected. Drizzle only compares the migration
// timestamp, so 0021 is the new migration that repairs those databases: it adds extension B+ Han and
// removes the extra U+A000-U+F8FF characters the old range treated as Han. Here it is changeset
// 0005-search-text-han-ext; its last statement (Chinese locale ids) is changeset 0005-zh-hans-locale,
// a Liquibase update, written out below as the SQL it runs.
const sql = readFileSync(new URL('../../db/changelog/0005-search-text-han/search_text_han_ext.postgresql.sql', import.meta.url), 'utf8')
const statements = [
  ...sql.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean),
  `UPDATE "users" SET "locale" = 'zh-Hans' WHERE lower("locale") IN ('zh', 'zh-cn', 'zh-sg', 'zh-hans')`,
]
const FOOD_IDS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7']

let db: PGlite
beforeAll(async () => {
  db = new PGlite()
  await db.waitReady
  await db.exec(`
    CREATE TABLE "foods" ("id" text PRIMARY KEY, "name" text NOT NULL, "brand" text, "names" jsonb NOT NULL DEFAULT '{}'::jsonb, "search_text" text NOT NULL DEFAULT '');
    CREATE TABLE "supplements" ("id" text PRIMARY KEY, "name" text NOT NULL, "brand" text, "search_text" text NOT NULL DEFAULT '');
    CREATE TABLE "users" ("id" text PRIMARY KEY, "locale" text NOT NULL);
  `)
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f1', '鸡胸肉', null, '{}', ''])
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f2', '𠮷野家', null, '{}', ''])
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f3', '김치', 'Kimchi', '{}', '김치'])
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f4', '番茄', null, '{}', 'tomato'])
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f5', '鸡𠮷', null, '{}', '鸡'])
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f6', '泡菜', null, '{}', '泡菜 김치'])
  // A realistic old 0019 key for a Yi name: NFD leaves Yi alone, so the old U+A000-U+F8FF range kept it.
  await db.query('INSERT INTO "foods" ("id","name","brand","names","search_text") VALUES ($1,$2,$3,$4::jsonb,$5)', ['f7', 'ꀀ', 'Yam', '{}', 'ꀀ'])
  await db.query('INSERT INTO "supplements" ("id","name","brand","search_text") VALUES ($1,$2,$3,$4)', ['s1', '鱼油', null, ''])
  await db.query('INSERT INTO "supplements" ("id","name","brand","search_text") VALUES ($1,$2,$3,$4)', ['s2', '김치', 'Kimchi', '김치'])
  for (const [id, locale] of [['u1', 'zh'], ['u2', 'en'], ['u3', 'zh-CN'], ['u4', 'zh-Hant'], ['u5', 'zh-Hans']]) {
    await db.query('INSERT INTO "users" ("id","locale") VALUES ($1,$2)', [id, locale])
  }
})
afterAll(async () => {
  await db.close()
})

async function migrate() {
  for (const statement of statements) await db.exec(statement)
}

async function key(table: 'foods' | 'supplements', id: string): Promise<string> {
  const r = await db.query(`SELECT "search_text" FROM "${table}" WHERE "id" = $1`, [id])
  return (r.rows[0] as { search_text: string }).search_text
}

async function locale(id: string): Promise<string> {
  const r = await db.query('SELECT "locale" FROM "users" WHERE "id" = $1', [id])
  return (r.rows[0] as { locale: string }).locale
}

describe('migration 0021', () => {
  it('adds extension B+ Han, removes the old over-included range, and keeps aliases', async () => {
    await migrate()
    expect(await key('foods', 'f1')).toBe('鸡胸肉')
    expect(await key('foods', 'f2')).toBe('𠮷野家')
    // An existing key may still carry Hangul even though NFD normally decomposes it; 0021 sanitizes it.
    expect(await key('foods', 'f3')).toBe('kimchi')
    // A legacy Latin alias stays searchable.
    expect(await key('foods', 'f4')).toBe('番茄 tomato')
    // The old partial key stays as an alias next to the new astral key.
    expect(await key('foods', 'f5')).toBe('鸡𠮷 鸡')
    expect(await key('foods', 'f6')).toBe('泡菜')
    expect(await key('foods', 'f7')).toBe('yam')
    expect(await key('supplements', 's1')).toBe('鱼油')
    expect(await key('supplements', 's2')).toBe('kimchi')
  })

  it('moves bare and region Chinese locale ids to zh-Hans', async () => {
    expect(await locale('u1')).toBe('zh-Hans')
    expect(await locale('u2')).toBe('en')
    expect(await locale('u3')).toBe('zh-Hans')
    expect(await locale('u4')).toBe('zh-Hant')
    expect(await locale('u5')).toBe('zh-Hans')
  })

  it('is idempotent', async () => {
    const before = await Promise.all(FOOD_IDS.map((id) => key('foods', id)))
    await migrate()
    const after = await Promise.all(FOOD_IDS.map((id) => key('foods', id)))
    expect(after).toEqual(before)
    expect(await locale('u1')).toBe('zh-Hans')
  })
})
