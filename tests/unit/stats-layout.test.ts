import { describe, expect, it } from 'vitest'
import { STATS_CARDS, STATS_RANGED, cleanStats, isDefaultStats, moveStatsCard, statsHidden, statsOrder, statsVisible } from '@/lib/statsLayout'

describe('Stats layout (#47)', () => {
  it('shows every card in the usual order when nothing is saved', () => {
    for (const conf of [undefined, null, {}]) expect(statsVisible(conf)).toEqual([...STATS_CARDS])
    expect(isDefaultStats(null)).toBe(true)
  })
  it('keeps the saved order, drops unknown ids and puts missing cards at their usual place', () => {
    const order = statsOrder({ order: ['weight', 'nope', 'tiles', 'weight'] })
    expect(order.slice(0, 2)).toEqual(['weight', 'measurements']) // measurements follows weight by default
    expect(order.indexOf('tiles')).toBeLessThan(order.indexOf('heatmap'))
    expect(new Set(order)).toEqual(new Set(STATS_CARDS))
    expect(order.indexOf('links')).toBe(order.indexOf('tiles') + 1)
  })
  it('every card can be switched off, unknown ids cannot', () => {
    expect([...statsHidden({ hidden: ['heatmap', 'x', 'measurements'] })]).toEqual(['heatmap', 'measurements'])
    expect(statsVisible({ hidden: [...STATS_CARDS] })).toEqual([])
  })
  it('moves a card one place and cleans what is saved', () => {
    const o = moveStatsCard(statsOrder(null), 'weight', -1)
    expect(o.indexOf('weight')).toBe(STATS_CARDS.indexOf('weight') - 1)
    expect(cleanStats({ order: o, hidden: ['nope', 'drinks'] })).toEqual({ order: o, hidden: ['drinks'] })
    expect(isDefaultStats({ order: o, hidden: [] })).toBe(false)
  })
  it('only cards that follow the period are ranged', () => {
    for (const id of STATS_RANGED) expect(STATS_CARDS).toContain(id)
    expect(STATS_RANGED).not.toContain('heatmap')
  })
})
