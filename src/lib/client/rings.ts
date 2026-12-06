// Which goals the rings show and in which colour: the user's choice (Settings, Rings), up to
// four rings. Colours are openNutrition's own swatches with a tuned value per theme
// (globals.css --rc-*), so a ring stays bright on black and still reads on white.
import type { RingSpec } from '@/components/ActivityRings'
import type { User } from './types'

export const RING_METRICS = ['energy', 'protein', 'carbohydrate', 'fat', 'fibre', 'water', 'supplements'] as const
export type RingMetric = (typeof RING_METRICS)[number]
export const RING_COLORS = ['pearl', 'coral', 'amber', 'lime', 'jade', 'sky', 'violet', 'rose', 'slate'] as const
/** bolder, fully saturated swatches next to the soft ones (#10) */
export const RING_COLORS_BOLD = ['cherry', 'tangerine', 'lemon', 'leaf', 'aqua', 'cobalt', 'grape', 'fuchsia'] as const
export type RingSwatch = (typeof RING_COLORS)[number] | (typeof RING_COLORS_BOLD)[number]
/** a swatch, or your own colour as #rrggbb */
export type RingColor = RingSwatch | `#${string}`
export const ALL_SWATCHES: readonly RingSwatch[] = [...RING_COLORS, ...RING_COLORS_BOLD]
export const isHexColor = (c: string): c is `#${string}` => /^#[0-9a-f]{6}$/i.test(c)
export interface RingConf {
  metric: RingMetric
  color: RingColor
}
export const MAX_RINGS = 4
export const DEFAULT_RINGS: RingConf[] = [
  { metric: 'energy', color: 'pearl' },
  { metric: 'protein', color: 'coral' },
  { metric: 'carbohydrate', color: 'sky' },
]
/** colours saved before the openNutrition palette, mapped to their nearest swatch */
const LEGACY: Record<string, RingColor> = { red: 'coral', green: 'lime', cyan: 'sky', orange: 'amber', yellow: 'amber', purple: 'violet', blue: 'sky', pink: 'rose', white: 'pearl' }

export const ringColor = (c: RingColor) => (isHexColor(c) ? c : `var(--rc-${c})`)

export function userRings(user: User): RingConf[] {
  const r = user.settings.rings
  if (!r || !r.length) return DEFAULT_RINGS
  return r.slice(0, MAX_RINGS).map((x) => ({ metric: x.metric, color: (ALL_SWATCHES as readonly string[]).includes(x.color) || isHexColor(x.color) ? (x.color as RingColor) : (LEGACY[x.color] ?? 'pearl') }))
}

export interface RingValues {
  values: Partial<Record<RingMetric, number>>
  targets: Partial<Record<RingMetric, number>>
}

export function ringSpecs(conf: RingConf[], day: RingValues | undefined): RingSpec[] {
  return conf.map((c) => ({ value: day?.values[c.metric], goal: day?.targets[c.metric], color: ringColor(c.color) }))
}
