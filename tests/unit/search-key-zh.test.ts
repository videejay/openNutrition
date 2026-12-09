// Search keys for Chinese names: Han used to count as punctuation, so every Chinese name folded to
// an empty key and no Chinese search could match anything.
import { describe, expect, it } from 'vitest'
import { dedupeKey, searchKey } from '@/modules/foods/text'
import { chineseFor, englishFor } from '@/modules/foods/terms'

describe('search keys with Han', () => {
  it('keeps Chinese names instead of folding them away', () => {
    expect(searchKey('鸡胸肉')).toBe('鸡胸肉')
    expect(searchKey('番茄 炒蛋')).toBe('番茄 炒蛋')
    // CJK extension B+ is Han too; the old BMP-only range dropped it.
    expect(searchKey('𠮷野家')).toBe('𠮷野家')
    expect(searchKey('鸡𠮷')).toBe('鸡𠮷')
    // punctuation still separates, and the other folds still apply
    expect(searchKey('鸡胸肉，去皮')).toBe('鸡胸肉 去皮')
    expect(searchKey('Müsli')).toBe('musli')
    expect(searchKey('Đậu phụ')).toBe('dau phu')
  })

  it('tells two Chinese names apart, where every Chinese name used to share one empty key', () => {
    expect(dedupeKey('番茄', null)).toBe('番茄')
    expect(dedupeKey('番茄', null)).not.toBe(dedupeKey('鸡蛋', null))
  })

  it('reads a run of Han into English words, longest word first', () => {
    expect(chineseFor('鸡胸肉')).toEqual(['chicken breast'])
    expect(chineseFor('番茄炒饭')).toEqual(['tomato', 'rice fried'])
    expect(chineseFor('糙米饭')).toContain('rice brown')
    expect(chineseFor('西兰花')).toEqual(['broccoli'])
    // the words apply to Chinese searches only, like the Vietnamese table
    expect(englishFor('鸡胸肉', 'zh-Hans')).toEqual(['chicken breast'])
    expect(englishFor('鸡胸肉', 'en')).toEqual([])
  })

  it('reads Traditional (Taiwan) words with the same lookup', () => {
    expect(searchKey('雞胸肉（生）', 'Brand')).toBe('雞胸肉 生 brand')
    expect(searchKey('Häagen-Dazs 香草冰淇淋')).toBe('haagen dazs 香草冰淇淋')
    expect(chineseFor('雞胸肉')).toEqual(['chicken breast'])
    expect(chineseFor('燕麥牛奶')).toEqual(['oats', 'milk'])
    expect(chineseFor('希臘優格')).toEqual(['greek', 'yogurt'])
    expect(chineseFor('芭樂')).toEqual(['guava'])
    // a word both scripts write the same way keeps the Simplified entry
    expect(chineseFor('牛奶')).toEqual(['milk'])
    expect(englishFor('雞胸肉', 'zh-Hant')).toEqual(['chicken breast'])
    expect(englishFor('雞胸肉', 'en')).toEqual([])
  })
})
