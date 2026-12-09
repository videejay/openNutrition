// Which cards Stats shows and in which order (Settings, Look & Today, Stats screen; #47).
// Stored per account in settings.stats = { order, hidden }; nothing stored means the order as it always was.
import { makeLayout } from './cardLayout'

/** every block of Stats that can be moved, in the default order */
export const STATS_CARDS = ['tiles', 'links', 'heatmap', 'calories', 'macros', 'averages', 'drinks', 'micros', 'supplements', 'patterns', 'weight', 'measurements'] as const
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
