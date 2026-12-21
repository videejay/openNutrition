// The Today overview card (#100): extra tiles and the "More nutrients" list are never trusted, and
// nothing saved is exactly the card as it always was.
import { describe, expect, it } from 'vitest'
import { isCompact, MAX_MORE, MAX_TILES, cleanOverview, defaultMore, isDefaultOverview, moreNutrients, moveItem, overviewColumns, overviewTiles } from '@/lib/overviewLayout'
import { DEFAULT_SETTINGS, updateMeSchema } from '@/modules/account/service'
import { todayHidden } from '@/lib/todayLayout'

const MICROS = DEFAULT_SETTINGS.showMicronutrients

describe('overview defaults', () => {
  it('nothing saved: no extra tiles and the list as it always was', () => {
    for (const conf of [undefined, null, {}, { tiles: [] }]) {
      expect(overviewTiles(conf)).toEqual([])
      expect(moreNutrients(conf, MICROS)).toEqual(['fibre', 'sugars', 'sodium', 'potassium', 'calcium', 'magnesium', 'iron', 'zinc', 'vitamin_c', 'vitamin_d'])
      expect(isDefaultOverview(conf)).toBe(true)
    }
  })
  it('the usual list follows the account\'s micronutrients, junk left out', () => {
    expect(defaultMore(['iron', 'nope', 'iron', 'energy'])).toEqual(['fibre', 'sugars', 'iron'])
    expect(defaultMore()).toEqual(['fibre', 'sugars'])
  })
  it('the grid keeps its columns for up to three goals, then goes two wide', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(overviewColumns)).toEqual([1, 2, 3, 2, 2, 2, 2])
  })
  it('the protein-meals dots are on unless switched off', () => {
    expect(todayHidden(null).has('pmeals')).toBe(false)
    expect(todayHidden({ hidden: ['pmeals'] }).has('pmeals')).toBe(true)
  })
})

describe('overview tiles', () => {
  it('keeps known tiles in order, drops junk and repeats, stops at the limit', () => {
    expect(overviewTiles({ tiles: ['fibre', 'water', 'fibre', 'iron', '__proto__', 3] })).toEqual(['fibre', 'water'])
    expect(overviewTiles({ tiles: 'fibre' })).toEqual([])
    expect(overviewTiles({ tiles: ['fat', 'fibre', 'water', 'sugars', 'sodium', 'supplements'] })).toHaveLength(MAX_TILES)
  })
  it('never shows a goal twice: a ring already in the grid wins', () => {
    expect(overviewTiles({ tiles: ['fibre', 'water', 'fat'] }, ['energy', 'protein', 'fat'])).toEqual(['fibre', 'water'])
  })
})

describe('more nutrients', () => {
  it('keeps the person\'s order and any nutrient the app knows, except energy', () => {
    expect(moreNutrients({ more: ['iron', 'vitamin_b12', 'energy', 'toString', 'iron', 'nope', 'caffeine'] }, MICROS)).toEqual(['iron', 'vitamin_b12', 'caffeine'])
  })
  it('an empty list stays empty (no list at all), unlike nothing saved', () => {
    expect(moreNutrients({ tiles: [], more: [] }, MICROS)).toEqual([])
    expect(isDefaultOverview({ tiles: [], more: [] })).toBe(false)
  })
  it('stops at the limit', () => {
    const many = ['fibre', 'sugars', 'starch', 'saturated_fat', 'monounsaturated_fat', 'polyunsaturated_fat', 'trans_fat', 'omega3_ala', 'omega3_epa', 'omega3_dha', 'cholesterol', 'sodium', 'potassium', 'calcium', 'magnesium', 'phosphorus', 'iron', 'zinc', 'copper', 'manganese', 'selenium', 'iodine', 'vitamin_a', 'vitamin_b1', 'vitamin_b2', 'vitamin_b3', 'vitamin_b5', 'vitamin_b6', 'vitamin_b7', 'vitamin_b9', 'vitamin_b12', 'vitamin_c']
    expect(moreNutrients({ more: many })).toHaveLength(MAX_MORE)
  })
  it('moves one place and stops at the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c'], 'x', 1)).toEqual(['a', 'b', 'c'])
  })
})

describe('saving', () => {
  it('cleans before saving and stores null when nothing changes', () => {
    expect(cleanOverview(null)).toBeNull()
    expect(cleanOverview({ tiles: ['nope'] })).toBeNull()
    expect(cleanOverview({ tiles: ['water', 'fibre', 'water'] })).toEqual({ tiles: ['water', 'fibre'] })
    expect(cleanOverview({ tiles: [], more: ['iron', 'energy'] })).toEqual({ tiles: [], more: ['iron'] })
    // compact is the default: only switching it off is stored
    expect(cleanOverview({ tiles: [], compact: false })).toEqual({ tiles: [], compact: false })
    expect(cleanOverview({ tiles: [], compact: true })).toBeNull()
    expect(cleanOverview({ tiles: [], compact: 'no' })).toBeNull()
    expect(isCompact(null)).toBe(true)
    expect(isCompact({ tiles: [], compact: false })).toBe(false)
  })
  it('the account schema runs the same cleaning, and null goes back to the default', () => {
    const p = (overview: unknown) => updateMeSchema.parse({ settings: { overview } }).settings?.overview
    expect(p({ tiles: ['fibre', 'water', 'bogus'], more: ['zinc', 'zinc', 'energy'] })).toEqual({ tiles: ['fibre', 'water'], more: ['zinc'] })
    expect(p({ tiles: [] })).toBeNull()
    expect(p(null)).toBeNull()
    expect(updateMeSchema.parse({ settings: {} }).settings?.overview).toBeUndefined()
    expect(() => p({ tiles: 'fibre' })).toThrow()
  })
})
