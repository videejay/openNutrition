// The app tour and its tutorials (components/Tour.tsx): coach marks on the real screens, after
// openGym's (frontend/src/lib/tour.js). The tour is offered once after the first setup; it and
// three short tutorials run again from Settings, Tutorials. This file is what the main bundle
// carries: the stops, the record of where this device stands, and a tiny store saying whether one
// is open. The overlay itself is its own chunk (components/TourHost.tsx loads it on demand).
//
// The record lives on this device only (localStorage). Nothing about it leaves the device: a tour
// seen on the phone says nothing about the laptop, and that is fine.
import { useSyncExternalStore } from 'react'

const KEY = 'on-tour'
const PEEK_KEY = 'on-peek:'

/** What a stop's rules can read. */
export interface TourCtx {
  /** the pathname on screen */
  path: string
  /** how many bottom sheets are open */
  sheets: number
  /** whether an element with this data-tour is on screen */
  has: (anchor: string) => boolean
}

/**
 * One stop.
 * `route`: the screen it is on; the tour goes there itself (null: wherever the user is).
 * `anchor`: the data-tour="..." of the element it points at, or several (the spotlight covers all
 *   of them); null: a card in the middle.
 * `open`: the element takes taps and typing while the stop shows (a field, a button to press).
 * `free`: the screen is the user's: no dimming, a slim bar instead of a card (a sheet to use).
 * `sheet`: the element lives in a bottom sheet; the sheet stays open for it. Any other stop closes
 *   what sheets are open, so the next spotlight is not under one.
 * `until(ctx)`: the stop moves on by itself once this holds.
 * `lost(ctx)` + `back`: the stop no longer makes sense (its sheet was closed): go back to `back`.
 * `optional`: an element that may not be there (a card hidden in the layout, no targets yet) is
 *   passed over rather than pointed at from nowhere.
 * `nudge`: the anchor shows its own little motion hint while the stop is up (the day swipe).
 */
export interface TourStep {
  id: string
  route?: string | null
  anchor?: string | string[] | null
  open?: boolean
  free?: boolean
  sheet?: boolean
  optional?: boolean
  until?: (c: TourCtx) => boolean
  lost?: (c: TourCtx) => boolean
  back?: string
  nudge?: boolean
}

/** The tour: Today, Add food, the other tabs, Settings. 12 stops at most, fewer when optional ones
 *  have nothing to show. */
export const TOUR: TourStep[] = [
  { id: 'rings', route: '/', anchor: 'ov-rings' },
  { id: 'week', route: '/', anchor: 'week', optional: true },
  { id: 'swipe', route: '/', anchor: 'overview', nudge: true },
  { id: 'meal', route: '/', anchor: 'meal-more', optional: true },
  { id: 'track', route: '/', anchor: 'tab-add' },
  { id: 'where', route: '/add', anchor: ['add-where', 'add-left'] },
  { id: 'search', route: '/add', anchor: ['add-search', 'add-actions'] },
  { id: 'tabs', route: '/add', anchor: 'add-tabs' },
  { id: 'supps', route: '/supplements', anchor: 'tab-supps' },
  { id: 'stats', route: '/stats', anchor: 'tab-stats' },
  { id: 'look', route: '/settings/look', anchor: 'look-today' },
  { id: 'done', route: null, anchor: null },
]

const sheetOpen = (c: TourCtx) => c.sheets > 0

// Log your first meal: the real screen and the real Log button, pressed by the user only. Nothing
// is ever logged by the tour itself; "Next" on the last stop just moves on.
const MEAL: TourStep[] = [
  { id: 'm-intro', route: null, anchor: null },
  { id: 'm-search', route: '/add', anchor: 'add-search', free: true, until: (c) => c.has('food-amount') },
  { id: 'm-amount', route: '/add', anchor: ['food-amount', 'food-quick'], open: true, sheet: true, lost: (c) => !c.has('food-amount'), back: 'm-search' },
  { id: 'm-log', route: '/add', anchor: 'food-log', open: true, sheet: true, until: (c) => !c.has('food-log') },
  { id: 'm-done', route: null, anchor: null },
]

// Make a recipe: the real form. Nothing exists until its own Save.
const RECIPE: TourStep[] = [
  { id: 'r-intro', route: null, anchor: null },
  { id: 'r-name', route: '/recipes/new', anchor: 'recipe-name', open: true },
  { id: 'r-servings', route: '/recipes/new', anchor: 'recipe-servings', open: true },
  { id: 'r-link', route: '/recipes/new', anchor: 'recipe-link', open: true, optional: true },
  { id: 'r-add', route: '/recipes/new', anchor: 'recipe-add', open: true, until: sheetOpen },
  { id: 'r-pick', route: '/recipes/new', anchor: null, free: true, sheet: true, until: (c) => !sheetOpen(c), lost: (c) => !sheetOpen(c), back: 'r-add' },
  { id: 'r-save', route: '/recipes/new', anchor: 'recipe-save', open: true, until: (c) => c.path !== '/recipes/new' },
  { id: 'r-done', route: null, anchor: null },
]

// Set up supplements: the real stack; whatever is added is added by the user's own taps.
const SUPPS: TourStep[] = [
  { id: 's-intro', route: null, anchor: null },
  { id: 's-add', route: '/supplements', anchor: 'supp-add', open: true, until: sheetOpen },
  { id: 's-find', route: '/supplements', anchor: null, free: true, sheet: true, until: (c) => !sheetOpen(c), lost: (c) => !sheetOpen(c), back: 's-add' },
  { id: 's-stack', route: '/supplements', anchor: 'supp-stack', optional: true },
  { id: 's-today', route: '/', anchor: 'today-supps', optional: true },
  { id: 's-done', route: null, anchor: null },
]

export type Flow = 'tour' | 'meal' | 'recipe' | 'supps'
export const FLOWS: Record<Flow, TourStep[]> = { tour: TOUR, meal: MEAL, recipe: RECIPE, supps: SUPPS }
/** The tutorials, in the order Settings and the tour's last card list them. */
export const TUTORIALS: Exclude<Flow, 'tour'>[] = ['meal', 'recipe', 'supps']

/** The anchors of a stop as a list (none for a card in the middle). */
export const anchorsOf = (s: TourStep): string[] => (s.anchor == null ? [] : Array.isArray(s.anchor) ? s.anchor : [s.anchor])

/** Where to go from `i` in direction `dir` (+1 / -1): the index, or -1 past either end. */
export function stepFrom(steps: TourStep[], i: number, dir: 1 | -1): number {
  const j = i + dir
  return j >= 0 && j < steps.length ? j : -1
}

/** The index of a stop by id, or 0 when it is not (or no longer) in the list. */
export function indexOfStep(steps: TourStep[], id: string | null | undefined): number {
  const i = id ? steps.findIndex((s) => s.id === id) : -1
  return i < 0 ? 0 : i
}

/** The box around several boxes (a stop pointing at two neighbours), or null when there are none. */
export function unionRect(rs: { top: number; left: number; width: number; height: number }[]) {
  if (!rs.length) return null
  const top = Math.min(...rs.map((r) => r.top)), left = Math.min(...rs.map((r) => r.left))
  const bottom = Math.max(...rs.map((r) => r.top + r.height)), right = Math.max(...rs.map((r) => r.left + r.width))
  return { top, left, width: right - left, height: bottom - top }
}

export interface Box { top: number; left: number; width: number; height: number }
export interface Band { top: number; bottom: number; vw: number }

const GAP = 12, EDGE = 16
/**
 * Where the card goes beside a spotlight `hole` (null: the middle): under it when it fits, else
 * over it, else wherever there is more room, never past the screen's edges or the phone's own
 * insets (`top`, `bottom`). Centred on the hole sideways. `arrow`: how far in from the card's left
 * edge it points at the hole's middle (null: the card had to sit on the hole and points at nothing).
 */
export function placeCard(hole: Box | null, card: { w: number; h: number }, { vw, vh, top = 0, bottom = 0 }: { vw: number; vh: number; top?: number; bottom?: number }) {
  const minTop = top + EDGE, maxTop = Math.max(minTop, vh - bottom - EDGE - card.h)
  const clampTop = (y: number) => Math.min(maxTop, Math.max(minTop, y))
  const left = Math.round(Math.min(Math.max(EDGE, vw - EDGE - card.w), Math.max(EDGE, hole ? hole.left + hole.width / 2 - card.w / 2 : (vw - card.w) / 2)))
  if (!hole) return { top: Math.round(clampTop((vh - card.h) / 2)), left, side: 'center' as const, arrow: null }
  const arrow = Math.round(Math.min(card.w - 22, Math.max(22, hole.left + hole.width / 2 - left)))
  const below = vh - bottom - EDGE - (hole.top + hole.height + GAP)
  const above = hole.top - GAP - minTop
  if (below >= card.h) return { top: Math.round(hole.top + hole.height + GAP), left, side: 'below' as const, arrow }
  if (above >= card.h) return { top: Math.round(hole.top - GAP - card.h), left, side: 'above' as const, arrow }
  return below >= above
    ? { top: Math.round(clampTop(hole.top + hole.height + GAP)), left, side: 'below' as const, arrow: null }
    : { top: Math.round(clampTop(hole.top - GAP - card.h)), left, side: 'above' as const, arrow: null }
}

/**
 * The part of an element's box that is on screen (`view`: the band between the phone's insets and
 * the keyboard), or null when too little of it shows to point at.
 */
export function visiblePart(r: Box | null, view: Band, min = 16): Box | null {
  if (!r || !(r.width > 0) || !(r.height > 0)) return null
  const top = Math.max(r.top, view.top), bottom = Math.min(r.top + r.height, view.bottom)
  const left = Math.max(r.left, 0), right = Math.min(r.left + r.width, view.vw)
  if (bottom - top < Math.min(min, r.height) || right - left < Math.min(min, r.width)) return null
  return { top, left, width: right - left, height: bottom - top }
}

/** The band less the bottom tab bar (`barTop`: its top edge, null when there is none). */
export function aboveBar(view: Band, barTop: number | null): Band {
  return barTop != null && barTop > view.top && barTop < view.bottom ? { ...view, bottom: barTop } : view
}

/* ---------------- the record ---------------- */

/**
 * `pending`: a first setup just finished, the question is due on Today. `offered`: it was asked.
 * `done`: the tour was seen, skipped or closed. `at`: the stop a tour closed halfway was on.
 * `tutorials`: the ones seen to their end.
 */
export interface TourRecord {
  pending?: number
  offered?: number
  done?: number
  at?: string | null
  tutorials?: Partial<Record<Flow, number>>
}

type Store = Pick<Storage, 'getItem' | 'setItem'>
const ls = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readTour(store: Store | null = ls()): TourRecord {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? 'null')
    return v && typeof v === 'object' ? (v as TourRecord) : {}
  } catch {
    return {}
  }
}
function writeTour(patch: Partial<TourRecord>, store: Store | null = ls()): TourRecord {
  const next = { ...readTour(store), ...patch }
  try {
    store?.setItem(KEY, JSON.stringify(next))
  } catch {
    // private mode: asked again next time, no harm
  }
  return next
}

/** The first setup just finished: Today asks once. */
export const markSetupDone = (store?: Store | null) => writeTour({ pending: Date.now() }, store)
/** The question was asked; whatever the answer, it is not asked twice. */
export const markOffered = (store?: Store | null) => writeTour({ offered: Date.now(), pending: undefined }, store)
/** A stop of the tour reached. */
export const noteStep = (id: string, store?: Store | null) => writeTour({ at: id }, store)
/** Seen to the end, skipped or closed. Settings can still run it. */
export const markTourDone = (store?: Store | null) => writeTour({ done: Date.now(), at: null, pending: undefined }, store)
/** A tutorial seen to its end: Settings ticks it off (it can still run again). */
export const markTutorialDone = (flow: Flow, store: Store | null = ls()) => writeTour({ tutorials: { ...(readTour(store).tutorials ?? {}), [flow]: Date.now() } }, store)
export const tutorialDone = (flow: Flow, record: TourRecord = readTour()) => !!record.tutorials?.[flow]

/** Whether to ask "Want a 1-minute tour?" now: a setup just finished and nothing was asked yet. */
export function shouldOffer(record: TourRecord): boolean {
  return !!record.pending && !record.offered && !record.done
}

/* ---------------- motion hints (the row peek, the day nudge) ---------------- */

/** Whether the one-time motion hint of `kind` is still to come on this device. */
export function peekDue(kind: string, store: Store | null = ls()): boolean {
  try {
    return !!store && store.getItem(PEEK_KEY + kind) !== '1'
  } catch {
    return false
  }
}
/** The hint of `kind` has played: never again on this device. */
export function markPeeked(kind: string, store: Store | null = ls()) {
  try {
    store?.setItem(PEEK_KEY + kind, '1')
  } catch {
    // private mode: it may play once more next time
  }
}

/* ---------------- open or not ---------------- */

export type TourState = null | { kind: 'offer' } | { kind: 'run'; flow: Flow; at?: string | null }

let state: TourState = null
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}

export const tourState = () => state
export function openTour(next: TourState) {
  state = next
  emit()
}
export function closeTour() {
  if (state) {
    state = null
    emit()
  }
}
/** From Settings or the last card: the tour from the top, or one tutorial. */
export const startTour = (flow: Flow = 'tour', at: string | null = null) => openTour({ kind: 'run', flow, at })
export const useTour = () => useSyncExternalStore(subscribe, tourState, () => null)
/** Motion hints wait while a tour or its question is up: one thing at a time. */
export const tourOpen = () => state !== null
