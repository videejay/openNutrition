import { describe, expect, it } from 'vitest'
import { SEARCH_SCRIPTS, scriptRegExp, scriptSqlClass } from '@/modules/foods/scripts'
import { searchKey } from '@/modules/foods/text'

describe('search scripts', () => {
  // scriptRegExp is global for String.replace; make a fresh one per test so lastIndex cannot leak.
  const dropped = (text: string, scripts: ('han' | 'kana' | 'hangul')[] = ['han']) => scriptRegExp(scripts).test(text)

  it('keeps Han, including the astral extensions', () => {
    expect(dropped('鸡')).toBe(false)
    expect(dropped('𠮷')).toBe(false)
    expect(dropped('々')).toBe(false)
    expect(dropped('あ')).toBe(true)
    expect(dropped('한')).toBe(true)
  })

  it('can enable kana and Hangul later without changing the Han class', () => {
    expect(dropped('あ', ['han', 'kana'])).toBe(false)
    expect(dropped('한', ['han', 'kana'])).toBe(true)
    expect(dropped('한', ['han', 'hangul'])).toBe(false)
    expect(dropped('あ', ['han', 'hangul'])).toBe(true)
  })

  it('generates the same literal class that the SQL migrations use', () => {
    const sql = scriptSqlClass(['han'])
    expect(sql).toContain(String.fromCodePoint(0xf900))
    expect(sql).toContain(String.fromCodePoint(0x20000))
    expect(sql).toContain(String.fromCodePoint(0x323af))
    expect(sql).not.toContain(String.fromCodePoint(0x8c48))
    // Declared for the future packs, but not active in searchKey yet.
    expect(SEARCH_SCRIPTS.kana.ranges.length).toBeGreaterThan(0)
    expect(SEARCH_SCRIPTS.hangul.ranges.length).toBeGreaterThan(0)
  })

  it('keeps Han through searchKey, but not kana or Hangul yet', () => {
    expect(searchKey('𠮷野家')).toBe('𠮷野家')
    expect(searchKey('鸡𠮷')).toBe('鸡𠮷')
    expect(searchKey('あ')).toBe('')
    expect(searchKey('한')).toBe('')
  })
})
