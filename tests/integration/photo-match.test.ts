import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDb, signUp } from '../helpers'
import { upsertFoods } from '@/modules/foods/service'
import { matchCandidate } from '@/modules/ai/service'
import type { NormalizedFood } from '@/modules/sources/types'

let h: Awaited<ReturnType<typeof freshDb>>
let user: Awaited<ReturnType<typeof signUp>>

const food = (sourceId: string, name: string, energy: number): NormalizedFood => ({
  source: 'usda', sourceId, name, brand: null, category: null, barcode: null, barcodeAliases: [], basisUnit: 'g',
  nutrients: { energy }, nutrientFlags: {}, density: null, servings: [], defaultServingId: null, packageQuantity: null, packageUnit: null,
  ingredientsText: null, imageUrl: null, imageLicense: null, license: 'CC0-1.0', attribution: 'USDA', sourceUrl: null, language: 'en',
  qualityFlags: [], sourceUpdatedAt: null,
})

// names as they appear in USDA Foundation, where a photo's cooked rice has no cooked entry
const CATALOGUE = [
  food('rice-raw', 'Rice, white, long grain, unenriched, raw', 365),
  food('rice-plain', 'white rice, long grain, unenriched', 360),
  food('rice-flour', 'Flour, rice, white, unenriched', 366),
  food('grapefruit', 'Grapefruit juice, white, canned or bottled, unsweetened', 39),
  food('broccoli-raw', 'Broccoli, raw', 34),
  food('chicken-raw', 'Chicken, breast, boneless, skinless, raw', 120),
  food('chicken-cooked', 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, cooked, braised', 165),
  food('lentils-dry', 'Lentils, dry', 352),
  food('oats', 'Oats, whole grain, rolled, old fashioned', 379),
  food('chickpeas-canned', 'Chickpeas, canned, drained', 139),
]

const names = async (name: string, searchTerms: string[] = []) => (await matchCandidate(h.db, user.id, { name, searchTerms })).map((f) => f.name)

beforeAll(async () => {
  h = await freshDb()
  user = await signUp('matcher')
  await upsertFoods(h.db, CATALOGUE)
})
afterAll(() => h.close())

describe('photo matches', () => {
  it('never offers dry rice or rice flour for the cooked rice on a plate', async () => {
    expect(await names('cooked white rice', ['steamed rice', 'white rice'])).toEqual([])
    expect(await names('white rice')).toEqual([])
  })

  it('offers a cooked staple once the catalogue has one', async () => {
    await upsertFoods(h.db, [food('rice-cooked', 'Rice, white, long-grain, regular, enriched, cooked', 130)])
    expect(await names('cooked white rice', ['white rice'])).toEqual(['Rice, white, long-grain, regular, enriched, cooked'])
  })

  it('a dry word among the search terms does not put dry rice first', async () => {
    expect((await names('cooked white rice', ['raw white rice', 'white rice']))[0]).toMatch(/cooked$/)
  })

  it('still offers dry rice when the model says the rice is dry', async () => {
    expect(await names('uncooked white rice')).toContain('Rice, white, long grain, unenriched, raw')
  })

  it('a shared colour or cooking word alone does not make a match', async () => {
    expect(await names('cooked white rice')).not.toContain('Grapefruit juice, white, canned or bottled, unsweetened')
    expect(await names('grilled pork slices', ['stir-fried pork'])).toEqual([])
  })

  it('puts the cooked entry first for cooked food, the raw one for raw food', async () => {
    expect((await names('grilled chicken breast', ['chicken breast']))[0]).toMatch(/cooked/)
    expect((await names('raw chicken breast', ['chicken breast']))[0]).toMatch(/raw$/)
  })

  it('keeps a raw vegetable as the match for a cooked one', async () => {
    expect(await names('stir-fried broccoli', ['broccoli'])).toEqual(['Broccoli, raw'])
  })

  it('a staple among the search terms does not make the food a staple', async () => {
    expect(await names('rolled oats', ['oats rolled', 'oatmeal'])).toEqual(['Oats, whole grain, rolled, old fashioned'])
  })

  it('a canned staple is ready to eat, not dry', async () => {
    expect(await names('chickpeas', ['canned chickpeas'])).toEqual(['Chickpeas, canned, drained'])
  })

  it('cooked lentils are not matched to dry lentils', async () => {
    expect(await names('lentils')).toEqual([])
  })
})
