// Swipe from the left edge to go back, the iPhone way. Ported from openGym
// (frontend/src/lib/edge-swipe-back.js), with one difference: the page underneath is real here.
//
// Only where the screen shows its own back button: the Header's back button carries `data-back`
// (its fallback parent), and the gesture does exactly what that button does, by clicking it. No
// button, no gesture: a tab root, anything behind an open sheet. So it never leaves the app.
//
// Only where nothing else does it: the iPhone app and the home-screen web app on iOS (standalone, where Safari's
// edge swipe is gone) and Android (where Chrome has no in-page back swipe; with gesture navigation
// the system takes the edge first, and its back lands on the same page stack). A Safari tab has
// its own swipe, which this would fight.
//
// Only from the edge (EDGE_PX), so swipe rows, chip strips and the day pager keep every touch that
// starts anywhere else. A touch that does start at the edge is claimed before any of them sees it
// (a capture listener on the window).
//
// The page follows the finger; the page it goes back to (a copy kept by lib/client/pageStack.ts)
// slides in underneath with a shade over it. Past a third of the width, or flicked, it goes;
// otherwise it springs back. With reduced motion nothing moves: the same decision, then just the
// navigation. Right-to-left mirrors all of it.

import { isNativeApp } from './native'

export const EDGE_PX = 20 // how close to the edge a back swipe must start
export const SLOP_PX = 10 // movement before the gesture decides sideways or not
export const COMMIT_FRACTION = 1 / 3
export const FLICK_PX_PER_MS = 0.5 // a flick this fast goes back from any distance past the slop
export const SETTLE_MS = 260
const PARALLAX = 0.3 // the page underneath starts this far to the left, and slides in
const SHADE = 0.35 // its dimming at the start of the swipe

/* ---------- pure decisions ---------- */

/** Whether this device gets the gesture at all. */
export function edgeSwipeEnabled({ ios, android, standalone, native = false }: { ios: boolean; android: boolean; standalone: boolean; native?: boolean }) {
  // the iPhone app's web view has no back swipe of its own either (#44)
  return android || (ios && (standalone || native))
}

export function detectPlatform(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>) {
  const ua = nav.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1) // iPadOS
  return { ios, android: /Android/.test(ua) }
}

/** Whether a touch at clientX starts in the back edge (the right one in RTL). */
export function startsAtEdge(x: number, width: number, rtl = false, edge = EDGE_PX) {
  return rtl ? x >= width - edge : x <= edge
}

/** The distance travelled towards "back": positive to the right, or to the left in RTL. */
export const progressOf = (x0: number, x: number, rtl = false) => (rtl ? x0 - x : x - x0)

/** Sideways or not, once past the slop: 'go' for a back swipe, 'abort' for a scroll or the wrong way. */
export function lockOf(dx: number, dy: number, slop = SLOP_PX): 'go' | 'abort' | null {
  if (Math.abs(dx) < slop && Math.abs(dy) < slop) return null
  if (Math.abs(dy) >= Math.abs(dx) || dx <= 0) return 'abort'
  return 'go'
}

/** On release: 'back' past COMMIT_FRACTION of the width or with a flick, 'cancel' otherwise. */
export function releaseOf({ dx, width, vx }: { dx: number; width: number; vx: number }): 'back' | 'cancel' {
  if (dx <= 0) return 'cancel'
  if (dx >= width * COMMIT_FRACTION) return 'back'
  if (vx >= FLICK_PX_PER_MS && dx > SLOP_PX) return 'back'
  return 'cancel'
}

/* ---------- where the gesture acts ---------- */

/** The page's own back button, or null: present, enabled, and not behind an open sheet. */
export function backTarget(doc: Document = document): HTMLElement | null {
  if (doc.querySelector('.sheet[role=dialog]')) return null
  const el = doc.querySelector<HTMLElement>('.app-stack > .page [data-back]')
  if (!el || (el as HTMLButtonElement).disabled) return null
  return el
}

const reducedMotion = (win: Window) => {
  try {
    return !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
const isRtl = (doc: Document) => (doc.documentElement.dir || '').toLowerCase() === 'rtl'

/* ---------- the gesture ---------- */

export type EdgeSwipeHooks = {
  /** The page a back from here lands on (`fallback`: the button's own parent). */
  backPath: (fallback: string | null) => string | null
  /** A hidden copy of that page, laid under the current one, or null when none is kept. */
  preview: (path: string) => HTMLElement | null
  /** Cancelled: the copy goes. */
  drop: (layer: HTMLElement) => void
  /** Landed: the copy covers the screen until the real page is there (PageStack). */
  land: (layer: HTMLElement | null, path: string | null) => void
  haptic?: (ms: number) => void
}

type Gesture = {
  id: number
  x0: number
  y0: number
  lastX: number
  lastT: number
  vx: number
  rtl: boolean
  width: number
  target: HTMLElement
  path: string | null
  lock: 'go' | 'abort' | null
  page?: HTMLElement
  under?: HTMLElement | null
  shade?: HTMLElement
}

/** Installs the listeners; `enabled` forces the platform answer (tests). Returns the uninstaller. */
export function installEdgeSwipeBack(win: Window, hooks: EdgeSwipeHooks, opts: { enabled?: boolean } = {}) {
  const doc = win.document
  let enabled = opts.enabled
  if (enabled === undefined) {
    let standalone = false
    try {
      standalone = !!(win.matchMedia?.('(display-mode: standalone)').matches || (win.navigator as Navigator & { standalone?: boolean }).standalone === true)
    } catch {}
    enabled = edgeSwipeEnabled({ ...detectPlatform(win.navigator), standalone, native: isNativeApp() })
  }

  let g: Gesture | null = null

  // transform and opacity only, so the frames stay on the compositor
  const paint = (gs: Gesture, dx: number, ms = 0) => {
    if (!gs.page) return
    const p = Math.min(1, Math.max(0, dx) / gs.width)
    const dir = gs.rtl ? -1 : 1
    const tr = (prop: string) => (ms ? `${prop} ${ms}ms cubic-bezier(.32,.72,0,1)` : 'none')
    gs.page.style.transition = tr('transform')
    gs.page.style.transform = p ? `translateX(${p * gs.width * dir}px)` : ''
    if (gs.under) {
      gs.under.style.visibility = 'visible'
      gs.under.style.transition = tr('transform')
      gs.under.style.transform = `translateX(${-PARALLAX * (1 - p) * gs.width * dir}px)`
    }
    if (gs.shade) {
      gs.shade.style.transition = ms ? `opacity ${ms}ms linear` : 'none'
      gs.shade.style.opacity = String((1 - p) * SHADE)
    }
  }
  const startVisual = (gs: Gesture) => {
    if (reducedMotion(win)) return
    const page = doc.querySelector<HTMLElement>('.app-stack > .page')
    if (!page) return
    gs.page = page
    page.classList.add('edge-back-page')
    const shade = doc.createElement('div')
    shade.className = 'edge-back-shade'
    ;(gs.under?.parentNode ?? doc.body).appendChild(shade)
    gs.shade = shade
  }
  const endVisual = (gs: Gesture) => {
    if (gs.page) {
      gs.page.style.transition = ''
      gs.page.style.transform = ''
      gs.page.classList.remove('edge-back-page')
    }
    gs.shade?.remove()
    if (gs.under) hooks.drop(gs.under)
  }
  // Landed: the copy underneath is the page now (PageStack keeps it on top until the real one is
  // ready); the page that slid out stays where it went until React has taken it away.
  const landed = (gs: Gesture) => {
    gs.shade?.remove()
    hooks.haptic?.(10)
    hooks.land(gs.under ?? null, gs.path)
    gs.target.click()
  }

  const onDown = (e: PointerEvent) => {
    if (!enabled || g || (e.pointerType && e.pointerType !== 'touch' && e.pointerType !== 'pen')) return
    const rtl = isRtl(doc)
    const width = win.innerWidth || doc.documentElement.clientWidth
    if (!startsAtEdge(e.clientX, width, rtl)) return
    const target = backTarget(doc)
    if (!target) return
    // claimed: nothing under the edge (a swipe row, the day pager) starts its own swipe from this touch
    e.stopPropagation()
    const path = hooks.backPath(target.getAttribute('data-back') || null)
    // the copy goes in now, hidden, so it is there by the time the finger has moved far enough
    const under = path && !reducedMotion(win) ? hooks.preview(path) : null
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lastX: e.clientX, lastT: e.timeStamp || Date.now(), vx: 0, rtl, width, target, path, lock: null, under }
  }
  const onMove = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return
    e.stopPropagation()
    const dx = progressOf(g.x0, e.clientX, g.rtl)
    const now = e.timeStamp || Date.now()
    const dt = now - g.lastT
    if (dt > 0) g.vx = progressOf(g.lastX, e.clientX, g.rtl) / dt
    g.lastX = e.clientX
    g.lastT = now
    if (!g.lock) {
      g.lock = lockOf(dx, e.clientY - g.y0)
      if (g.lock === 'abort') {
        const done = g
        g = null
        endVisual(done)
        return
      }
      if (g.lock === 'go') startVisual(g)
      else return
    }
    paint(g, dx)
  }
  const onUp = (e: PointerEvent) => {
    if (!g || e.pointerId !== g.id) return
    e.stopPropagation()
    const done = g
    g = null
    if (done.lock !== 'go') return endVisual(done)
    const dx = progressOf(done.x0, e.clientX, done.rtl)
    const go = releaseOf({ dx, width: done.width, vx: done.vx }) === 'back' && e.type !== 'pointercancel'
    if (!done.page) return go ? landed(done) : endVisual(done)
    paint(done, go ? done.width : 0, SETTLE_MS)
    win.setTimeout(() => (go ? landed(done) : endVisual(done)), SETTLE_MS)
  }
  // A claimed touch must not scroll the page under it: pointer events alone do not stop a WebKit
  // scroll, and a scroll that starts in the slop cancels the pointer.
  const onTouchMove = (e: TouchEvent) => {
    if (g && e.cancelable) e.preventDefault()
  }
  // the click a touch would end with must not land on whatever slid under the finger
  const onClick = (e: MouseEvent) => {
    if (g?.lock === 'go') {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  win.addEventListener('pointerdown', onDown, true)
  win.addEventListener('pointermove', onMove, true)
  win.addEventListener('pointerup', onUp, true)
  win.addEventListener('pointercancel', onUp, true)
  win.addEventListener('click', onClick, true)
  doc.addEventListener('touchmove', onTouchMove, { passive: false })
  return () => {
    win.removeEventListener('pointerdown', onDown, true)
    win.removeEventListener('pointermove', onMove, true)
    win.removeEventListener('pointerup', onUp, true)
    win.removeEventListener('pointercancel', onUp, true)
    win.removeEventListener('click', onClick, true)
    doc.removeEventListener('touchmove', onTouchMove)
    if (g) {
      endVisual(g)
      g = null
    }
  }
}
