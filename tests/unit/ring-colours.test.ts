// #10: bolder swatches and your own colour for the rings.
import { describe, expect, it } from 'vitest'
import { ringColor, userRings } from '@/lib/client/rings'
import { updateMeSchema } from '@/modules/account/service'
import type { User } from '@/lib/client/types'

const withRings = (rings: { metric: 'energy' | 'protein'; color: string }[]) => ({ settings: { rings } }) as unknown as User

describe('ring colours', () => {
  it('keeps a bold swatch and a hex colour, maps old names, drops junk', () => {
    const r = userRings(withRings([{ metric: 'energy', color: 'cobalt' }, { metric: 'protein', color: '#12AB9f' }]))
    expect(r.map((x) => x.color)).toEqual(['cobalt', '#12AB9f'])
    expect(ringColor('cobalt')).toBe('var(--rc-cobalt)')
    expect(ringColor('#12AB9f')).toBe('#12AB9f')
    expect(userRings(withRings([{ metric: 'energy', color: 'red' }]))[0].color).toBe('coral')
    expect(userRings(withRings([{ metric: 'energy', color: 'url(x)' }]))[0].color).toBe('pearl')
  })
  it('the server accepts swatches and #rrggbb, nothing else', () => {
    const ok = (color: string) => updateMeSchema.safeParse({ settings: { rings: [{ metric: 'energy', color }] } }).success
    expect(ok('fuchsia')).toBe(true)
    expect(ok('#ff3b30')).toBe(true)
    expect(ok('#ff3b3')).toBe(false)
    expect(ok('red; background:url(x)')).toBe(false)
  })
})
