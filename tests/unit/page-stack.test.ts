import { describe, expect, it } from 'vitest'
import { createHistoryTracker, pageMotion, pathOf, SnapStore, tabOf } from '@/lib/client/pageStack'
import { COMMIT_FRACTION, detectPlatform, edgeSwipeEnabled, lockOf, progressOf, releaseOf, startsAtEdge } from '@/lib/client/edgeSwipeBack'

/** A browser history in miniature: entries, a cursor, popstate on traversal. */
function fakeWindow(start = '/') {
  const entries: { state: unknown; url: string }[] = [{ state: null, url: 'http://x.test' + start }]
  let at = 0
  const listeners: ((e: { state: unknown }) => void)[] = []
  const location = {
    get href() {
      return entries[at].url
    },
    get pathname() {
      return new URL(entries[at].url).pathname
    },
  }
  const history = {
    get state() {
      return entries[at].state
    },
    get length() {
      return entries.length
    },
    scrollRestoration: 'auto',
    pushState(state: unknown, _u: string, url?: string) {
      entries.splice(at + 1)
      entries.push({ state, url: new URL(url ?? location.href, location.href).href })
      at++
    },
    replaceState(state: unknown, _u: string, url?: string) {
      entries[at] = { state, url: new URL(url ?? location.href, location.href).href }
    },
    go(n: number) {
      at += n
      listeners.forEach((f) => f({ state: entries[at].state }))
    },
    silent(n: number) {
      at += n
    },
  }
  const win = {
    history,
    location,
    scrollY: 0,
    addEventListener: (type: string, f: (e: { state: unknown }) => void) => {
      if (type === 'popstate') listeners.push(f)
    },
  }
  return win as unknown as Parameters<typeof createHistoryTracker>[0] & { history: typeof history }
}

describe('page motion', () => {
  it('pushes into a deeper page, pops back out, fades between tabs and on load', () => {
    expect(pageMotion('/settings', '/settings/targets', 'push')).toBe('push')
    expect(pageMotion('/stats', '/nutrients', 'push')).toBe('push')
    expect(pageMotion('/nutrients', '/stats', 'pop')).toBe('pop')
    expect(pageMotion('/', '/stats', 'replace')).toBe('fade')
    expect(pageMotion('/stats', '/foods', 'push')).toBe('fade')
    expect(pageMotion('/stats', '/foods', 'pop')).toBe('fade')
    expect(pageMotion(null, '/stats', 'load')).toBe('fade')
    expect(pageMotion('/stats', '/stats', 'push')).toBe('fade')
  })
  it('lights the tab a screen is opened from', () => {
    expect(tabOf('/')).toBe('/')
    expect(tabOf('/settings/targets')).toBe('/')
    expect(tabOf('/nutrients/iron')).toBe('/stats')
    expect(tabOf('/supplements/new')).toBe('/supplements')
    expect(tabOf('/recipes/12')).toBe('/foods')
    expect(tabOf('/somewhere')).toBeNull()
  })
  it('reads the pathname of relative and absolute URLs', () => {
    expect(pathOf('/a/b?c=1', 'http://x.test/z')).toBe('/a/b')
    expect(pathOf(null, 'http://x.test/z?q')).toBe('/z')
    expect(pathOf(new URL('http://x.test/y'), 'http://x.test/z')).toBe('/y')
  })
})

describe('snapshot store', () => {
  it('keeps the most recent copies only, one per path', () => {
    const s = new SnapStore(2)
    const node = {} as HTMLElement
    s.set({ path: '/a', node, y: 1 })
    s.set({ path: '/b', node, y: 2 })
    s.set({ path: '/a', node, y: 3 })
    s.set({ path: '/c', node, y: 4 })
    expect(s.size).toBe(2)
    expect(s.get('/b')).toBeUndefined()
    expect(s.get('/a')?.y).toBe(3)
  })
})

describe('history tracker', () => {
  it('numbers entries through pushes, replaces and traversals, and knows the page before', () => {
    const win = fakeWindow('/stats')
    const t = createHistoryTracker(win)
    expect(t.idx()).toBe(0)
    expect((win.history.state as { __onIdx: number }).__onIdx).toBe(0)
    win.history.pushState({ __NA: true }, '', '/nutrients')
    expect(t.idx()).toBe(1)
    expect(t.last()).toEqual({ kind: 'push', path: '/nutrients' })
    expect(t.pathAt(0)).toBe('/stats')
    // a page writing its own query keeps the entry's index and Next's state
    win.history.replaceState({ __NA: true, tree: 1 }, '', '/nutrients?days=30')
    expect(win.history.state).toEqual({ __NA: true, tree: 1, __onIdx: 1 })
    expect(t.last().kind).toBe('push')
    t.setScroll(0, 480)
    const pops: number[] = []
    t.onPop((e) => pops.push(e.idx))
    win.history.go(-1)
    expect(t.idx()).toBe(0)
    expect(t.prevIdx()).toBe(1)
    expect(t.last()).toEqual({ kind: 'pop', path: '/stats' })
    expect(t.scrollAt(0)).toBe(480)
    expect(pops).toEqual([0])
  })
  it('catches a traversal that Next wrote over before popstate came', () => {
    const win = fakeWindow('/stats')
    const t = createHistoryTracker(win)
    win.history.pushState(null, '', '/checkin')
    const pops: string[] = []
    t.onPop((e) => pops.push(e.path))
    // Back, and Next renders and writes the entry before the popstate event reaches us
    win.history.silent(-1)
    win.history.replaceState({ __NA: true }, '')
    expect(t.idx()).toBe(0)
    expect((win.history.state as { __onIdx: number }).__onIdx).toBe(0)
    expect(t.last()).toEqual({ kind: 'pop', path: '/stats' })
    // the late popstate changes nothing and says nothing twice
    win.history.go(0)
    expect(pops).toEqual(['/stats'])
  })
  it('a back with nothing before it (opened directly) is still a pop', () => {
    const win = fakeWindow('/checkin')
    const t = createHistoryTracker(win)
    t.expectBack()
    win.history.replaceState(null, '', '/stats')
    expect(t.idx()).toBe(0)
    expect(t.last()).toEqual({ kind: 'pop', path: '/stats' })
  })
  it('a push drops the forward entries', () => {
    const win = fakeWindow('/')
    const t = createHistoryTracker(win)
    win.history.pushState(null, '', '/settings')
    win.history.pushState(null, '', '/settings/rings')
    win.history.go(-1)
    win.history.pushState(null, '', '/settings/meals')
    expect(t.idx()).toBe(2)
    expect(t.pathAt(2)).toBe('/settings/meals')
    expect(t.scrollAt(2)).toBe(0)
  })
})

describe('edge swipe back', () => {
  it('only on Android and on the iOS home-screen app', () => {
    expect(edgeSwipeEnabled({ ios: false, android: true, standalone: false })).toBe(true)
    expect(edgeSwipeEnabled({ ios: true, android: false, standalone: true })).toBe(true)
    expect(edgeSwipeEnabled({ ios: true, android: false, standalone: false })).toBe(false)
    expect(edgeSwipeEnabled({ ios: false, android: false, standalone: true })).toBe(false)
    expect(edgeSwipeEnabled({ ios: true, android: false, standalone: false, native: true })).toBe(true) // #44
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7)', maxTouchPoints: 5 })).toEqual({ ios: false, android: true })
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }).ios).toBe(true) // iPadOS
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }).ios).toBe(false)
  })
  it('starts at the edge only, and mirrors for right-to-left', () => {
    expect(startsAtEdge(8, 390)).toBe(true)
    expect(startsAtEdge(40, 390)).toBe(false)
    expect(startsAtEdge(385, 390, true)).toBe(true)
    expect(progressOf(10, 110)).toBe(100)
    expect(progressOf(380, 280, true)).toBe(100)
  })
  it('a scroll or a swipe the wrong way is not a back swipe', () => {
    expect(lockOf(4, 3)).toBeNull()
    expect(lockOf(30, 5)).toBe('go')
    expect(lockOf(8, 30)).toBe('abort')
    expect(lockOf(-30, 2)).toBe('abort')
  })
  it('goes past a third of the width or on a flick, springs back otherwise', () => {
    expect(releaseOf({ dx: 390 * COMMIT_FRACTION, width: 390, vx: 0 })).toBe('back')
    expect(releaseOf({ dx: 80, width: 390, vx: 0.1 })).toBe('cancel')
    expect(releaseOf({ dx: 40, width: 390, vx: 0.9 })).toBe('back')
    expect(releaseOf({ dx: 6, width: 390, vx: 2 })).toBe('cancel')
    expect(releaseOf({ dx: -50, width: 390, vx: 2 })).toBe('cancel')
  })
})
