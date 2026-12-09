// Fixture and its licence notice: tests/tfda-sample.ts
import { describe, expect, it } from 'vitest'
import { mapTfdaHeader, normalizeTfdaFood, parseCsvLine, type TfdaRow } from '@/modules/sources/tfda'
import { tfdaSample } from '../tfda-sample'

const row = (over: Partial<TfdaRow>): TfdaRow => ({ 食品分類: '穀物類', 整合編號: 'X1', 樣品名稱: '測試', 俗名: '', 樣品英文名稱: '', 內容物描述: '', 分析項: '熱量', 每100克含量: '100', ...over })

describe('Taiwan Food Nutrient Database CSV', () => {
  it('splits quoted fields, empty fields and doubled quotes', () => {
    expect(parseCsvLine('"a","b,c",,"d ""e""","   117"')).toEqual(['a', 'b,c', '', 'd "e"', '   117'])
    expect(parseCsvLine('a,,b')).toEqual(['a', '', 'b'])
  })
  it('recognises the header (with its byte-order mark) and refuses another file', () => {
    expect(mapTfdaHeader(['﻿食品分類', '資料類別', '整合編號', '樣品名稱', '俗名', '樣品英文名稱', '內容物描述', '廢棄率', '分析項分類', '分析項', '含量單位', '每100克含量']).整合編號).toBe(2)
    expect(() => mapTfdaHeader(['ID', 'Name'])).toThrow(/Taiwan Food Nutrient Database/)
  })
})

describe('Taiwan Food Nutrient Database normalisation', () => {
  const foods = tfdaSample()
  it('cooked white rice: English name, Chinese name, per 100 g, licence notice', () => {
    const f = normalizeTfdaFood(foods.get('A0550601')!, '2026-10-05')!
    expect(f).toMatchObject({ source: 'tfda', sourceId: 'A0550601', name: 'Cooked rice', names: { 'zh-TW': '白飯' }, category: '穀物類', basisUnit: 'g', language: 'en' })
    expect(f.nutrients).toMatchObject({ energy: 182, protein: 3.1, fat: 0.3, carbohydrate: 41, fibre: 0.6 })
    // empty cells stay unknown
    expect(f.nutrients.sugars).toBeUndefined()
    expect(f.attribution).toMatch(/^衛生福利部食品藥物管理署 2026 食品營養成分資料集 \(2026-10-05\)\. 此開放資料依政府資料開放授權條款/)
    expect(f.attribution).toContain('https://data.gov.tw/license')
    expect(f.license).toBe('OGDL-Taiwan-1.0')
    expect(f.qualityFlags).toEqual([])
  })
  it('says the sample was raw when the English name does not, and keeps common names as synonyms', () => {
    const loin = normalizeTfdaFood(foods.get('I0304101')!, null)!
    expect(loin.name).toBe('Lean pork: fillet, raw')
    expect(loin.synonyms).toEqual(expect.arrayContaining(['Boneless loin', 'loin', '背脊肉', '里肌肉']))
    const belly = normalizeTfdaFood(foods.get('I0308201')!, null)!
    expect(belly.names).toEqual({ 'zh-TW': '豬帶皮腹脇肉' })
    expect(belly.synonyms).toEqual(expect.arrayContaining(['帶皮五花肉', '帶皮三層肉']))
  })
  it('converts fatty acids from mg to g and marks estimates', () => {
    const tofu = normalizeTfdaFood(foods.get('R4701101')!, null)!
    expect(tofu.name).toBe('Bean curd: oil fried')
    expect(tofu.nutrients.monounsaturated_fat).toBeCloseTo(3.108)
    expect(tofu.nutrients.polyunsaturated_fat).toBeCloseTo(7.889)
    expect(tofu.nutrients.trans_fat).toBeCloseTo(0.11537)
    expect(tofu.nutrientFlags.vitamin_a).toBe('estimated')
  })
  it('falls back to the Chinese name and to 熱量, and adds up vitamin K', () => {
    const f = normalizeTfdaFood(
      [row({ 分析項: '熱量', 每100克含量: '50' }), row({ 分析項: '維生素K1', 每100克含量: '10' }), row({ 分析項: '維生素K2(MK-4)', 每100克含量: '2' })],
      null,
    )!
    expect(f).toMatchObject({ name: '測試', language: 'zh-TW', nutrients: { energy: 50, vitamin_k: 12 }, nutrientFlags: { vitamin_k: 'partial' } })
    expect(f.attribution).toMatch(/^衛生福利部食品藥物管理署 食品營養成分資料集\. /)
    expect(normalizeTfdaFood([row({ 每100克含量: '' })], null)).toBeNull()
    expect(normalizeTfdaFood([row({ 整合編號: '' })], null)).toBeNull()
  })
})
