// The photo match finds Taiwan Food Nutrient Database records by their English names (fixture and its
// licence notice: tests/tfda-sample.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDb, signUp } from '../helpers'
import { matchCandidate } from '@/modules/ai/service'
import { searchFoods, searchSchema, upsertFoods } from '@/modules/foods/service'
import { normalizeTfdaFood } from '@/modules/sources/tfda'
import type { NormalizedFood } from '@/modules/sources/types'
import { tfdaSample } from '../tfda-sample'

let h: Awaited<ReturnType<typeof freshDb>>
let user: Awaited<ReturnType<typeof signUp>>
beforeAll(async () => {
  h = await freshDb()
  user = await signUp('mei')
  const list = [...tfdaSample().values()].map((rows) => normalizeTfdaFood(rows, '2026-10-05')).filter((f): f is NormalizedFood => !!f)
  expect(list).toHaveLength(6)
  await upsertFoods(h.db, list)
})
afterAll(() => h.close())

const names = (foods: { names: Partial<Record<string, string>> }[]) => foods.map((f) => f.names['zh-TW'])

describe('Taiwan Food Nutrient Database in the photo match', () => {
  it('white rice in a photo finds cooked rice (白飯)', async () => {
    const m = await matchCandidate(h.db, user.id, { name: 'white rice', searchTerms: ['cooked rice', 'steamed rice'] })
    expect(names(m)[0]).toBe('白飯')
  })
  it('fried tofu finds the oil-fried bean curd (油豆腐)', async () => {
    const m = await matchCandidate(h.db, user.id, { name: 'braised fried tofu', searchTerms: ['fried bean curd', 'tofu puffs'] })
    expect(names(m)).toContain('小三角油豆腐')
  })
  it('sliced pork finds raw pork cuts', async () => {
    const m = await matchCandidate(h.db, user.id, { name: 'stir-fried pork slices', searchTerms: ['pork loin', 'pork'] })
    expect(names(m)).toEqual(expect.arrayContaining(['豬大里肌']))
  })
  it('the source filter accepts tfda', async () => {
    const r = await searchFoods(h.db, user.id, searchSchema.parse({ q: 'broccoli', source: 'tfda' }))
    expect(names(r.items)).toEqual(['青花菜(2021年取樣)'])
  })
})
