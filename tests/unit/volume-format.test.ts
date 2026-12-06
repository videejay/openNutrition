// Drinks follow the unit system: fl oz with Imperial (Discord: "Imperial, but drinks still in ml").
import { describe, expect, it } from 'vitest'
import { makeFormat } from '@/lib/client/format'

const metric = makeFormat({ locale: 'en', energyUnit: 'kcal', unitSystem: 'metric' } as Parameters<typeof makeFormat>[0])
const imperial = makeFormat({ locale: 'en', energyUnit: 'kcal', unitSystem: 'imperial' } as Parameters<typeof makeFormat>[0])

describe('drink amounts', () => {
  it('metric: ml below a litre, litres above', () => {
    expect(metric.volume(250)).toBe('250 ml')
    expect(metric.volume(1500)).toBe('1.5 l')
    expect(metric.litres(3000)).toBe('3 l')
    expect(metric.glasses).toEqual([250, 500])
    expect(metric.volumeUnit).toBe('ml')
  })
  it('imperial: fl oz everywhere, and 8 / 16 fl oz glasses', () => {
    expect(imperial.volume(237)).toBe('8 fl oz')
    expect(imperial.volume(500)).toBe('17 fl oz')
    expect(imperial.litres(3000)).toBe('101 fl oz')
    expect(imperial.glasses.map((g) => imperial.fromMl(g))).toEqual([8, 16])
    expect(Math.round(imperial.toMl(8))).toBe(237)
    expect(imperial.volumeUnit).toBe('fl oz')
  })
})
