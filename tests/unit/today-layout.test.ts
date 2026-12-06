// Customise Today (Settings, Look & Today): the saved order and hidden list are never trusted.
import { describe, expect, it } from 'vitest'
import { TODAY_ALWAYS, TODAY_CARDS, cleanToday, isDefaultToday, moveCard, todayHidden, todayOrder, todayVisible } from '@/lib/todayLayout'

describe('Today order and hidden cards', () => {
  it('nothing saved is the order Today always had, with everything shown', () => {
    for (const conf of [undefined, null, {}, { order: [], hidden: [] }]) {
      expect(todayOrder(conf)).toEqual(['week', 'overview', 'fits', 'drinks', 'fasting', 'meals', 'supplements', 'insulin', 'note'])
      expect(todayVisible(conf)).toEqual([...TODAY_CARDS])
      expect(isDefaultToday(conf)).toBe(true)
    }
  })

  it('keeps the person\'s order', () => {
    const order = ['meals', 'overview', 'note', 'drinks', 'week', 'fits', 'fasting', 'supplements', 'insulin']
    expect(todayOrder({ order })).toEqual(order)
    expect(isDefaultToday({ order })).toBe(false)
  })

  it('ignores unknown ids, repeats and junk', () => {
    expect(todayOrder({ order: ['meals', 'patterns', 'meals', '__proto__', 'overview', 7 as unknown as string] }).slice(0, 2)).toEqual(['week', 'meals'])
    expect(todayOrder({ order: 'meals' as unknown as string[] })).toEqual([...TODAY_CARDS])
    expect([...todayHidden({ hidden: ['drinks', 'nope', 'drinks', null as unknown as string] })]).toEqual(['drinks'])
    expect([...todayHidden({ hidden: 'drinks' as unknown as string[] })]).toEqual([])
  })

  it('a card added later turns up at its default place in an older saved order', () => {
    // saved before "fits" and "note" existed
    expect(todayOrder({ order: ['week', 'overview', 'drinks', 'fasting', 'meals', 'supplements'] })).toEqual(['week', 'overview', 'fits', 'drinks', 'fasting', 'meals', 'supplements', 'insulin', 'note'])
    // in a reordered list it follows the card it comes after by default
    expect(todayOrder({ order: ['meals', 'supplements', 'overview', 'week'] })).toEqual(['meals', 'supplements', 'insulin', 'note', 'overview', 'fits', 'drinks', 'fasting', 'week'])
    // and goes first when nothing before it is there
    expect(todayOrder({ order: ['meals'] })[0]).toBe('week')
  })

  it('never hides the overview or the meals', () => {
    expect(TODAY_ALWAYS).toEqual(['overview', 'meals'])
    const conf = { order: [], hidden: ['overview', 'meals', 'week', 'drinks'] }
    expect([...todayHidden(conf)].sort()).toEqual(['drinks', 'week'])
    expect(todayVisible(conf)).toEqual(['overview', 'fits', 'fasting', 'meals', 'supplements', 'insulin', 'note'])
  })

  it('the openGym chip can be switched off without having a place in the order', () => {
    expect(todayHidden({ hidden: ['training'] }).has('training')).toBe(true)
    expect(todayOrder({ order: ['training', 'meals'] })).not.toContain('training')
  })

  it('moves a card one place and stops at the ends', () => {
    const o = todayOrder(null)
    expect(moveCard(o, 'drinks', -1).slice(0, 4)).toEqual(['week', 'overview', 'drinks', 'fits'])
    expect(moveCard(o, 'week', -1)).toBe(o)
    expect(moveCard(o, 'note', 1)).toBe(o)
    expect(moveCard(o, 'note', -1).slice(-2)).toEqual(['note', 'insulin'])
  })

  it('steps over a card the list does not show (fasting with the timer off)', () => {
    const o = todayOrder(null)
    const listed = o.filter((id) => id !== 'fasting')
    const next = moveCard(o, 'drinks', 1, listed)
    expect(next).toEqual(['week', 'overview', 'fits', 'meals', 'fasting', 'drinks', 'supplements', 'insulin', 'note'])
    expect(moveCard(o, 'fasting', 1, listed)).toBe(o)
  })

  it('cleans a value for saving', () => {
    expect(cleanToday({ order: ['note', 'meals', 'x'], hidden: ['overview', 'note', 'y'] })).toEqual({ order: ['week', 'overview', 'fits', 'drinks', 'fasting', 'note', 'meals', 'supplements', 'insulin'], hidden: ['note'] })
    expect(cleanToday(null)).toEqual({ order: [...TODAY_CARDS], hidden: [] })
  })
})
