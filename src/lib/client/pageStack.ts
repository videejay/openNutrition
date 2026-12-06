// The page stack behind the edge swipe back and the push/pop transitions (components/PageStack.tsx).
//
// Next's app router renders one route at a time, so the page a back swipe returns to is gone by
// the time the finger touches the edge. iOS solves the same problem with a picture of the page you
// left; so do we: when a page leaves, a copy of its DOM (inert, never interactive) is kept with
// the scroll position it was left at. A back swipe shows that copy underneath, and as it lands the
// copy covers the screen until the real page has rendered and is scrolled back to the same spot,
// so the swap is invisible. The browser's back (Android, a tap on a back button) gets the same cover.
//
// To know which page is "before" this one, every history entry carries its index (`__onIdx`,
// like react-router's `idx`): pushState and replaceState are wrapped, popstate reads it back.
// Next keeps any extra keys in history.state that it finds (it copies them on restore), and our
// wrapper sees every write, Next's own included, because Next calls window.history at call time.

export type NavKind = 'push' | 'replace' | 'pop' | 'load'
export type Snap = { path: string; node: HTMLElement; y: number }

const MAX_SNAPS = 8

/* ---------- pure helpers (tests/unit/page-stack.test.ts) ---------- */

/** The tab roots: going between them is a fade, never a push or a pop. */
export const TAB_ROOTS = ['/', '/supplements', '/stats', '/foods']
export const isRoot = (p: string) => TAB_ROOTS.includes(p)

// screens without a tab of their own, by the tab they are opened from
const PARENT_TAB: [string, string][] = [
  ['/settings', '/'],
  ['/calendar', '/'],
  ['/shopping', '/'],
  ['/insulin', '/supplements'],
  ['/add', '/'],
  ['/scan', '/'],
  ['/photo', '/'],
  ['/recipes', '/foods'],
  ['/contribute', '/foods'],
  ['/checkin', '/stats'],
  ['/nutrients', '/stats'],
  ['/admin', '/'],
]
/** The tab a path belongs to, for the tab bar's highlight. */
export function tabOf(path: string): string | null {
  if (isRoot(path)) return path
  for (const root of TAB_ROOTS) if (root !== '/' && path.startsWith(root + '/')) return root
  for (const [pre, tab] of PARENT_TAB) if (path === pre || path.startsWith(pre + '/')) return tab
  return null
}

/** How a page arrives: slid in from the side like an iPhone push, slid back for a pop, else a fade. */
export function pageMotion(from: string | null, to: string, kind: NavKind): 'push' | 'pop' | 'fade' {
  if (!from || from === to || kind === 'load' || kind === 'replace') return 'fade'
  if (kind === 'push') return isRoot(to) ? 'fade' : 'push'
  // a pop back out of a page that is not a tab root (Settings → Today, Nutrients → Stats)
  return isRoot(from) && isRoot(to) ? 'fade' : 'pop'
}

/** The pathname of a URL given to pushState, relative to `base`. */
export function pathOf(url: string | URL | null | undefined, base: string): string {
  try {
    return new URL(String(url ?? base), base).pathname
  } catch {
    return new URL(base).pathname
  }
}

/** A small most-recently-used map: the page stack never holds more than a handful of copies. */
export class SnapStore {
  private m = new Map<string, Snap>()
  constructor(private max = MAX_SNAPS) {}
  set(s: Snap) {
    this.m.delete(s.path)
    this.m.set(s.path, s)
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value as string)
  }
  get(path: string) {
    return this.m.get(path)
  }
  get size() {
    return this.m.size
  }
}

/* ---------- history tracking ---------- */

type Win = Pick<Window, 'history' | 'location' | 'addEventListener' | 'scrollY'> & { navigation?: EventTarget }

export type HistoryTracker = {
  idx: () => number
  /** Catch up with a traversal already under way (Next may render before popstate reaches us). */
  sync: () => void
  /** The entry the last traversal came from: below idx() for a Back, above it for a Forward. */
  prevIdx: () => number
  pathAt: (i: number) => string | undefined
  /** The last navigation that changed the pathname: how it happened, and to where. */
  last: () => { kind: NavKind; path: string }
  /** Where the page at entry `i` was scrolled to when it was left. */
  scrollAt: (i: number) => number | undefined
  setScroll: (i: number, y: number) => void
  /** The next navigation is a step back (goBack with no history before it: a replace to the parent). */
  expectBack: () => void
  /** Android's own back preview already animated this traversal: no slide of ours on top. */
  uaTransition: () => boolean
  onPop: (fn: (e: { path: string; idx: number; prev: number }) => void) => () => void
}

export function createHistoryTracker(win: Win): HistoryTracker {
  const h = win.history
  const readIdx = (st: unknown) => {
    const n = (st as { __onIdx?: unknown } | null)?.__onIdx
    return typeof n === 'number' && n >= 0 ? n : 0
  }
  let idx = readIdx(h.state)
  const paths = new Map<number, string>([[idx, win.location.pathname]])
  const scrolls = new Map<number, number>()
  let last: { kind: NavKind; path: string } = { kind: 'load', path: win.location.pathname }
  let backNext = false
  let ua = false
  const pops = new Set<(e: { path: string; idx: number; prev: number }) => void>()

  const stamp = (data: unknown, n: number) => (data && typeof data === 'object' ? { ...(data as object), __onIdx: n } : { __onIdx: n })
  const push = h.pushState.bind(h)
  const replace = h.replaceState.bind(h)
  h.pushState = function (data: unknown, unused: string, url?: string | URL | null) {
    sync()
    const before = win.location.pathname
    const n = idx + 1
    push(stamp(data, n), unused, url)
    idx = n
    // a new entry: whatever lay after the old one is gone
    for (const k of [...paths.keys()]) if (k > idx) paths.delete(k)
    const path = pathOf(url, win.location.href)
    paths.set(idx, path)
    scrolls.set(idx, 0)
    if (path !== before) {
      last = { kind: backNext ? 'pop' : 'push', path }
      backNext = false
    }
  }
  // A traversal (Back, Forward) moves history.state to the entry it lands on. Next may render that
  // page, and write its state again, before the popstate event reaches us, so every write and the
  // page stack itself catch up first: the entry's own index says where we are now.
  let prev = idx
  const sync = (): boolean => {
    const n = readIdx(h.state)
    const path = win.location.pathname
    if (n === idx && paths.get(idx) === path) return false
    prev = idx
    idx = n
    paths.set(idx, path)
    last = { kind: 'pop', path }
    pops.forEach((f) => f({ path, idx, prev }))
    return true
  }
  h.replaceState = function (data: unknown, unused: string, url?: string | URL | null) {
    sync()
    const before = win.location.pathname
    replace(stamp(data, idx), unused, url)
    const path = pathOf(url, win.location.href)
    paths.set(idx, path)
    if (path !== before) {
      last = { kind: backNext ? 'pop' : 'replace', path }
      backNext = false
    }
  }
  // the entry we start on gets its index too (Next stamps it after hydration, through the wrapper
  // only if it has not done so yet)
  try {
    replace(stamp(h.state, idx), '')
  } catch {
    // a sandboxed frame without history: nothing to track
  }
  try {
    h.scrollRestoration = 'manual'
  } catch {}

  win.addEventListener(
    'popstate',
    () => {
      sync()
      ua = false
    },
    true,
  )
  // Chrome on Android draws its own preview of the page behind for a system back gesture and
  // says so on the navigate event; our slide would come on top of it.
  win.navigation?.addEventListener('navigate', (e) => {
    ua = !!(e as Event & { hasUAVisualTransition?: boolean }).hasUAVisualTransition
  })

  return {
    idx: () => idx,
    sync: () => void sync(),
    prevIdx: () => prev,
    pathAt: (i) => paths.get(i),
    last: () => last,
    scrollAt: (i) => scrolls.get(i),
    setScroll: (i, y) => void scrolls.set(i, y),
    expectBack: () => {
      backNext = true
    },
    uaTransition: () => ua,
    onPop: (fn) => {
      pops.add(fn)
      return () => pops.delete(fn)
    },
  }
}

/* ---------- the one tracker and store of this tab ---------- */

let tracker: HistoryTracker | null = null
export const snaps = new SnapStore()

/** Installed once per page load, the first time the app shell mounts; never removed. */
export function historyTracker(): HistoryTracker | null {
  if (!tracker && typeof window !== 'undefined') tracker = createHistoryTracker(window as unknown as Win)
  return tracker
}

/** Whether a back press stays in the app: there is an entry of ours before this one. */
export function canGoBack(): boolean {
  const t = historyTracker()
  if (t) return t.idx() > 0
  return typeof window !== 'undefined' && window.history.length > 1
}

/** The page a back press lands on: the entry before this one, or `fallback` when there is none. */
export function backPath(fallback: string | null): string | null {
  const t = historyTracker()
  if (t && t.idx() > 0) return t.pathAt(t.idx() - 1) ?? null
  return fallback || null
}
