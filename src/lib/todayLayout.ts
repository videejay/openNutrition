// Which cards Today shows and in which order (Settings, Look & Today). Stored per account in
// settings.today = { order, hidden }; nothing stored means today's order as it always was.
// The rules (unknown ids ignored, new cards at their default place) are in lib/cardLayout.ts.
import { makeLayout, type LayoutConf } from './cardLayout'

/** every block of Today that can be moved, in the default order */
export const TODAY_CARDS = ['week', 'overview', 'fits', 'drinks', 'fasting', 'meals', 'supplements', 'insulin', 'note'] as const
/** cards that exist only while their feature is switched on (fasting timer, insulin log) */
export const optionalCardOn = (id: TodayCard, s: { fasting?: { enabled: boolean }; insulin?: { enabled: boolean } }) =>
  id === 'fasting' ? !!s.fasting?.enabled : id === 'insulin' ? !!s.insulin?.enabled : true
export type TodayCard = (typeof TODAY_CARDS)[number]
/** cards that can be moved but never switched off: without them Today is not Today */
export const TODAY_ALWAYS: readonly TodayCard[] = ['overview', 'meals']
/** things on Today that can be switched off but have no place of their own in the order: the openGym
 *  chips in the header row, and the protein-meals dots inside the overview card */
export const TODAY_EXTRAS = ['training', 'pmeals'] as const
export type TodayExtra = (typeof TODAY_EXTRAS)[number]
export type TodayId = TodayCard | TodayExtra
export type TodayConf = LayoutConf

const L = makeLayout<TodayCard, TodayExtra>(TODAY_CARDS, TODAY_ALWAYS, TODAY_EXTRAS)

export const todayOrder = L.order
export const todayHidden = L.hidden
export const todayVisible = L.visible
export const moveCard = L.move
export const cleanToday = L.clean
export const isDefaultToday = L.isDefault
