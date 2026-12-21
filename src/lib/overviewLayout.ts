// What the Today overview card shows besides the rings (Settings, Look & Today; #100).
// Stored per account in settings.overview = { tiles, more }:
//  - tiles: extra headline tiles in the grid next to the ring goals (fibre and water at the same
//    level as energy and protein). None by default.
//  - more:  the "More nutrients" list, in the person's order. Absent means the list as it always
//    was: fibre, sugars, then the account's showMicronutrients.
// Nothing stored (or null) is exactly the card as it always was. Nothing here trusts the stored
// value: unknown ids, repeats and junk are dropped.
import { NUTRIENT_BY_CODE, type NutrientCode } from './nutrients/registry'

/** goals that can be an extra tile in the overview grid, in the order the settings offer them */
export const OVERVIEW_TILES = ['fat', 'fibre', 'water', 'sugars', 'saturated_fat', 'sodium', 'supplements'] as const
export type OverviewTile = (typeof OVERVIEW_TILES)[number]
/** the grid stays a card, not a spreadsheet */
export const MAX_TILES = 4
/** Cronometer stops at 8; a phone list of 30 is still fine, past that it is the Stats screen */
export const MAX_MORE = 30

export interface OverviewConf {
  tiles: OverviewTile[]
  /** absent = the usual list */
  more?: NutrientCode[]
  /** false = the goals in a grid under the rings (the layout before 0.3.3); absent = compact,
   *  the goals next to the rings, about a third shorter (the default since 0.3.3, drakwen) */
  compact?: false
}

/** what may be stored: checked before use */
export type StoredOverview = { tiles?: unknown; more?: unknown; compact?: unknown } | null | undefined

const isTile = (id: unknown): id is OverviewTile => typeof id === 'string' && (OVERVIEW_TILES as readonly string[]).includes(id)
/** a nutrient the list can show: any the app knows, except energy (the big number above it) */
export const isMoreCode = (id: unknown): id is NutrientCode => typeof id === 'string' && id !== 'energy' && Object.hasOwn(NUTRIENT_BY_CODE, id)

function uniq<T>(list: unknown, ok: (x: unknown) => x is T, max: number): T[] {
  const out: T[] = []
  for (const x of Array.isArray(list) ? list : []) if (ok(x) && !out.includes(x) && out.length < max) out.push(x)
  return out
}

/** The extra tiles as saved, known ids only; `rings` are the goals the grid already shows, never twice. */
export function overviewTiles(conf: StoredOverview, rings: readonly string[] = []): OverviewTile[] {
  return uniq(conf?.tiles, isTile, MAX_TILES).filter((x) => !rings.includes(x))
}

/** The list as it always was: fibre, sugars, then the account's micronutrients. */
export function defaultMore(showMicronutrients: readonly string[] = []): NutrientCode[] {
  return uniq(['fibre', 'sugars', ...showMicronutrients], isMoreCode, MAX_MORE)
}

/** The "More nutrients" list in the person's order (may be empty: then there is no list). */
export function moreNutrients(conf: StoredOverview, showMicronutrients: readonly string[] = []): NutrientCode[] {
  return Array.isArray(conf?.more) ? uniq(conf?.more, isMoreCode, MAX_MORE) : defaultMore(showMicronutrients)
}

/** A stored value made safe for saving; null when it changes nothing, so the default stays the default. */
export function cleanOverview(conf: StoredOverview): OverviewConf | null {
  if (!conf || typeof conf !== 'object') return null
  const tiles = uniq(conf.tiles, isTile, MAX_TILES)
  const out: OverviewConf = { tiles }
  if (Array.isArray(conf.more)) out.more = uniq(conf.more, isMoreCode, MAX_MORE)
  if (conf.compact === false) out.compact = false
  return !tiles.length && !out.more && out.compact === undefined ? null : out
}

/** Whether nothing is changed (then Reset has nothing to do). */
export const isDefaultOverview = (conf: StoredOverview) => cleanOverview(conf) === null

/** `list` with `id` one place up (-1) or down (1); unchanged at either end. */
export function moveItem<T>(list: readonly T[], id: T, dir: -1 | 1): T[] {
  const i = list.indexOf(id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= list.length) return [...list]
  const out = [...list]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

/**
 * Columns of the overview grid: up to three goals sit in one row (as always); with more, two
 * columns and the rest flows into new rows, so a 375 px phone with large text never cuts a number.
 */
export const overviewColumns = (n: number) => (n <= 3 ? Math.max(1, n) : 2)

/** in the compact card: how many goals fit next to the rings; the rest go in the grid below */
export const COMPACT_ROWS = 4

/** compact unless the person switched it off */
export const isCompact = (conf: StoredOverview) => conf?.compact !== false
