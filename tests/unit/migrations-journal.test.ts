// The frozen drizzle journal stays ascending (databases from before Liquibase are matched by it), and
// upstream's Han migrations, here changesets 0005-search-text-han and -ext, keep their ranges.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scriptSqlClass } from '@/modules/foods/scripts'

type Journal = { entries: { idx: number; when: number; tag: string }[] }
const journal = JSON.parse(readFileSync(new URL('../../db/legacy-drizzle/meta/_journal.json', import.meta.url), 'utf8')) as Journal
const dir = '../../db/changelog/0005-search-text-han/'
const hanSql = readFileSync(new URL(dir + 'search_text_han.postgresql.sql', import.meta.url), 'utf8')
const hanExtSql = readFileSync(new URL(dir + 'search_text_han_ext.postgresql.sql', import.meta.url), 'utf8')
const changelog = readFileSync(new URL(dir + 'changelog.yaml', import.meta.url), 'utf8')

describe('migrations', () => {
  it('the legacy journal is ascending and has no migration dated in the future', () => {
    const whens = journal.entries.map((e) => e.when)
    expect(whens).toEqual([...whens].sort((a, b) => a - b))
    expect(whens.at(-1)!).toBeLessThanOrEqual(Date.now())
  })
  it('keeps the Han range of upstream 0019 equal to searchKey', () => {
    // U+F900 is the compatibility ideograph; U+8C48 is the same glyph but would also swallow Yi and Hangul.
    expect(hanSql).toContain(`々㐀-䶿一-鿿${String.fromCodePoint(0xf900)}-${String.fromCodePoint(0xfaff)}`)
    expect(hanSql).not.toContain(String.fromCodePoint(0x8c48))
  })
  it('runs the repair with the full Han range after 0019', () => {
    expect(changelog.indexOf("id: '0005-search-text-han-ext'")).toBeGreaterThan(changelog.indexOf("id: '0005-search-text-han'"))
    expect(hanExtSql).toContain(scriptSqlClass(['han']))
    expect(hanExtSql).not.toContain(String.fromCodePoint(0x8c48))
    expect(hanExtSql).toContain(String.fromCodePoint(0x20000))
    expect(hanExtSql).toContain(String.fromCodePoint(0x323af))
  })
})
