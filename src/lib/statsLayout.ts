// Which cards Stats shows and in which order (Settings, Look & Today, Stats screen; #47).
// Stored per account in settings.stats = { order, hidden }; nothing stored means the default order below.
import { makeLayout } from './cardLayout'

/**
 * every block of Stats that can be moved, in the default order: first the two answers that steer a
 * diet, am I moving at the right pace (the weight and its trend) and how much do I eat on average,
 * then the detail (a lifter's review, Discord, Dec 2026). A saved order stays as it is.
 */
export const STATS_CARDS = ['weight', 'averages', 'calories', 'macros', 'links', 'tiles', 'heatmap', 'drinks', 'micros', 'supplements', 'patterns', 'measurements'] as const
export type StatsCard = (typeof STATS_CARDS)[number]
/** the cards that follow the period picker (7 days … a year): the picker sits right above the first of them */
export const STATS_RANGED: readonly StatsCard[] = ['calories', 'macros', 'averages', 'drinks', 'micros', 'supplements']

const L = makeLayout<StatsCard>(STATS_CARDS)

export const statsOrder = L.order
export const statsHidden = L.hidden
export const statsVisible = L.visible
export const moveStatsCard = L.move
export const cleanStats = L.clean
export const isDefaultStats = L.isDefault
