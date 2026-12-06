// Which cards Today shows and in which order (Settings, Look & Today). Stored per account in
// settings.today = { order, hidden }; nothing stored means today's order as it always was.
// Nothing here trusts the stored value: ids this version does not know are ignored, and a card
// added in a later version turns up at its default place for people who saved an order before it.

/** every block of Today that can be moved, in the default order */
export const TODAY_CARDS = ['week', 'overview', 'fits', 'drinks', 'fasting', 'meals', 'supplements', 'insulin', 'note'] as const
/** cards that exist only while their feature is switched on (fasting timer, insulin log) */
export const optionalCardOn = (id: TodayCard, s: { fasting?: { enabled: boolean }; insulin?: { enabled: boolean } }) =>
  id === 'fasting' ? !!s.fasting?.enabled : id === 'insulin' ? !!s.insulin?.enabled : true
export type TodayCard = (typeof TODAY_CARDS)[number]
/** cards that can be moved but never switched off: without them Today is not Today */
export const TODAY_ALWAYS: readonly TodayCard[] = ['overview', 'meals']
/** things on Today that can be switched off but have no place of their own in the order (chips in the header row) */
export const TODAY_EXTRAS = ['training'] as const
export type TodayExtra = (typeof TODAY_EXTRAS)[number]
export type TodayId = TodayCard | TodayExtra

export interface TodayConf {
  order: string[]
  hidden: string[]
}

const isCard = (id: unknown): id is TodayCard => typeof id === 'string' && (TODAY_CARDS as readonly string[]).includes(id)
const isHideable = (id: unknown): id is TodayId =>
  typeof id === 'string' && ((TODAY_EXTRAS as readonly string[]).includes(id) || (isCard(id) && !TODAY_ALWAYS.includes(id)))

/**
 * The cards in the person's order. Unknown ids and repeats are dropped; a card missing from the
 * saved order goes right after the card that precedes it by default (or first, if none of those is there).
 */
export function todayOrder(conf?: Partial<TodayConf> | null): TodayCard[] {
  const out: TodayCard[] = []
  for (const id of Array.isArray(conf?.order) ? conf.order : []) if (isCard(id) && !out.includes(id)) out.push(id)
  TODAY_CARDS.forEach((id, i) => {
    if (out.includes(id)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(TODAY_CARDS[j])
      if (k >= 0) {
        at = k + 1
        break
      }
    }
    out.splice(at, 0, id)
  })
  return out
}

/** What is switched off: known ids only, and never one of the always-on cards. */
export function todayHidden(conf?: Partial<TodayConf> | null): Set<TodayId> {
  const out = new Set<TodayId>()
  for (const id of Array.isArray(conf?.hidden) ? conf.hidden : []) if (isHideable(id)) out.add(id)
  return out
}

/** The cards Today draws, in order. */
export function todayVisible(conf?: Partial<TodayConf> | null): TodayCard[] {
  const hidden = todayHidden(conf)
  return todayOrder(conf).filter((id) => !hidden.has(id))
}

/**
 * `order` with `id` moved one place up (-1) or down (1) among the cards in `among` (the ones the list
 * shows: a card that is not on offer right now, like fasting with the timer off, is stepped over).
 * Unchanged at either end.
 */
export function moveCard(order: TodayCard[], id: TodayCard, dir: -1 | 1, among: readonly TodayCard[] = order): TodayCard[] {
  const listed = order.filter((x) => among.includes(x))
  const other = listed[listed.indexOf(id) + dir]
  const i = order.indexOf(id)
  if (i < 0 || !listed.includes(id) || other === undefined) return order
  const j = order.indexOf(other)
  const out = [...order]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

/** A stored value made safe for saving: the resolved order and the known hidden ids. */
export function cleanToday(conf?: Partial<TodayConf> | null): TodayConf {
  return { order: todayOrder(conf), hidden: [...todayHidden(conf)] }
}

/** Whether a setting is the default (then Reset has nothing to do). */
export function isDefaultToday(conf?: Partial<TodayConf> | null): boolean {
  return todayHidden(conf).size === 0 && todayOrder(conf).every((id, i) => id === TODAY_CARDS[i])
}
