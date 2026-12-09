// Settings, Look: Text size and Motion, the app's own switches on top of the phone's. Ported from
// openGym's lib/display-prefs.js. Kept per device (localStorage), since a phone and a laptop want
// different sizes, and applied before the first paint (the script in app/layout.tsx does the same
// maths as applyDisplay), so nothing jumps.
//
// Text size scales the root font size: every font size in globals.css is in rem, and so is
// Tailwind's scale. "Default" follows the device: a browser's own font size setting already moves
// the root size, and on an iPhone the page asks for Dynamic Type's body size (systemTextScale).
// The other five are fixed picks: a pick is a pick, it does not multiply with the phone's.
//
// Motion 'less' does what the system's "Reduce motion" does: every animation and transition ends
// at once (.reduce-motion in globals.css), and every place that asks
// matchMedia('(prefers-reduced-motion: reduce)') hears yes. One switch, no second code path.
export const DISPLAY_STORAGE_KEY = 'on-display'
export const TEXT_SIZES = { smallest: 0.82, small: 0.9, default: 1, large: 1.12, larger: 1.25, largest: 1.4 } as const
export type TextSize = keyof typeof TEXT_SIZES
export const TEXT_ORDER: TextSize[] = ['smallest', 'small', 'default', 'large', 'larger', 'largest']
export const MOTIONS = ['system', 'less'] as const
export type Motion = (typeof MOTIONS)[number]
export interface Display {
  text: TextSize
  motion: Motion
}
/** what "Default" may become from the phone: the same span as the picks, so the audited layouts hold */
export const SYSTEM_MIN = 0.82
export const SYSTEM_MAX = 1.4

const QUERY = /prefers-reduced-motion\s*:\s*reduce/

/** A stored value made safe: anything unknown falls back to following the device. */
export function parseDisplay(raw: unknown): Display {
  let v: unknown = raw
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw)
    } catch {
      v = null
    }
  }
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return {
    text: typeof o.text === 'string' && Object.hasOwn(TEXT_SIZES, o.text) ? (o.text as TextSize) : 'default',
    motion: (MOTIONS as readonly unknown[]).includes(o.motion) ? (o.motion as Motion) : 'system',
  }
}

export function readDisplay(): Display {
  try {
    return parseDisplay(localStorage.getItem(DISPLAY_STORAGE_KEY))
  } catch {
    return parseDisplay(null) // no storage (private mode)
  }
}

/** A measured body size in px (17 is the platform default) as a factor inside the allowed span; 1 when unknown. */
export function clampSystemScale(bodyPx: unknown): number {
  const k = Number(bodyPx) / 17
  if (!Number.isFinite(k) || k <= 0) return 1
  return Math.min(SYSTEM_MAX, Math.max(SYSTEM_MIN, Math.round(k * 100) / 100))
}

function supportsAppleBody(win: Window | undefined): boolean {
  try {
    return !!(win as (Window & { CSS?: typeof CSS }) | undefined)?.CSS?.supports?.('font', '-apple-system-body')
  } catch {
    return false
  }
}

/**
 * The phone's text size as a factor (1 = the platform's default). iOS only: Safari and a home-screen
 * app resolve `font: -apple-system-body` to Dynamic Type's body size. Everywhere else 1, and the
 * browser's own font size setting does the work through the root size.
 */
export function systemTextScale(win: Window | undefined = typeof window === 'undefined' ? undefined : window): number {
  try {
    const doc = win?.document
    const root = doc?.documentElement
    if (!doc || !root || !supportsAppleBody(win)) return 1
    // measured on a throwaway element: setting and restoring `font` on the root itself also wiped the
    // root's font-size, the very size the user had just picked (#17, it only showed after a restart)
    const probe = doc.createElement('span')
    probe.style.font = '-apple-system-body'
    probe.style.position = 'absolute'
    probe.style.visibility = 'hidden'
    root.appendChild(probe)
    const px = parseFloat(win.getComputedStyle(probe).fontSize)
    probe.remove()
    return clampSystemScale(px)
  } catch {
    return 1
  }
}

/** Whether "Default" follows a phone setting here (then it reads "Like the phone"). */
export function followsSystemText(win: Window | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  return supportsAppleBody(win)
}

/** The factor a choice comes to on this device. */
export function textScaleFor(text: TextSize, win?: Window): number {
  return text === 'default' ? systemTextScale(win) : TEXT_SIZES[text]
}

/** iPhone or iPad, in Safari, a home-screen app or the app's WKWebView. */
function isIos(win: Window): boolean {
  if (supportsAppleBody(win)) return true
  const nav = win.navigator as Navigator | undefined
  return !!nav && (/iPhone|iPad|iPod/.test(nav.userAgent ?? '') || (/Macintosh/.test(nav.userAgent ?? '') && (nav.maxTouchPoints ?? 0) > 1))
}

/** Adds maximum-scale=1 to every viewport tag that lacks it; true when one changed. */
function capViewport(doc: Document): boolean {
  let changed = false
  for (const meta of Array.from(doc.querySelectorAll('meta[name="viewport"]'))) {
    const content = meta.getAttribute('content') ?? ''
    if (/maximum-scale/.test(content)) continue
    meta.setAttribute('content', content ? `${content}, maximum-scale=1` : 'width=device-width, initial-scale=1, maximum-scale=1')
    changed = true
  }
  return changed
}

let watching = false
/**
 * iOS zooms the whole page in when a text field under 16px gets focus, and leaves it zoomed: the
 * title slid under the status bar and the page was cut on the right (#9, #65, TestFlight). With
 * Text size below "Default" every field is under 16px. On iOS only, `maximum-scale=1` stops that
 * zoom; Safari still lets people pinch-zoom (it ignores the limit for pinching since iOS 10).
 * Elsewhere nothing changes, so pinch-zoom on Android stays as it is.
 *
 * It has to keep watching: React matches the tags in <head> by their content, so once this edits
 * the viewport tag before hydration React no longer recognises it and adds its own copy without
 * the limit, and iOS goes by the last one. The iPhone app injects the same rule natively
 * (MainViewController.swift), for servers that run an older version of this.
 */
export function stopIosFocusZoom(win: Window | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  try {
    if (!win || !isIos(win)) return false
    const doc = win.document
    const changed = capViewport(doc)
    const MO = (win as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver
    if (!watching && MO && doc.head) {
      watching = true
      new MO(() => capViewport(doc)).observe(doc.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] })
    }
    return changed
  } catch {
    return false
  }
}

let less = false
let patched = false
function patchMatchMedia(win: Window) {
  if (patched || typeof win.matchMedia !== 'function') return
  patched = true
  const orig = win.matchMedia
  win.matchMedia = function (q: string) {
    const real = orig.call(win, q)
    if (!less || !QUERY.test(String(q))) return real
    // the same object with `matches` saying yes: listeners still work on the real one
    return new Proxy(real, {
      get: (o, k) => {
        if (k === 'matches') return true
        const v = Reflect.get(o, k)
        return typeof v === 'function' ? v.bind(o) : v
      },
    })
  }
}

/** Applies a display choice to the page (and remembers it when `save`). */
export function applyDisplay(d: Display = readDisplay(), { save = false, win = typeof window === 'undefined' ? undefined : window }: { save?: boolean; win?: Window } = {}): Display {
  less = d.motion === 'less'
  if (win) {
    patchMatchMedia(win)
    const root = win.document?.documentElement
    if (root) {
      root.classList.toggle('reduce-motion', less)
      const k = textScaleFor(d.text, win)
      if (k === 1) root.style.removeProperty('font-size')
      else root.style.fontSize = Math.round(k * 100) + '%'
      // for the few things that size themselves in px (the charts): the same factor
      root.style.setProperty('--text-k', String(k))
    }
  }
  if (save) {
    try {
      localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify({ text: d.text, motion: d.motion }))
    } catch {
      // private mode: it holds until the page is closed
    }
  }
  return d
}

/** Whether motion should be kept to a minimum: the phone says so, or the app's own switch does. */
export function reducedMotion(win: Window | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  if (less) return true
  try {
    return !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * The script for <head>: the same result as applyAccent and applyDisplay, from localStorage, before
 * the first paint. Kept as a string because it has to run before any bundle loads.
 */
export const BOOT_SCRIPT =
  "try{var d=document.documentElement,s=localStorage;" +
  "var t=s.getItem('on-theme');if(t==='dark'||t==='light')d.setAttribute('data-theme',t);" +
  "var a=s.getItem('on-accent');if(a&&/^[a-z]{3,10}$/.test(a)&&a!=='lime')d.setAttribute('data-accent',a);" +
  "var p=JSON.parse(s.getItem('on-display')||'{}')||{};" +
  "if(p.motion==='less')d.classList.add('reduce-motion');" +
  "var z={smallest:.82,small:.9,large:1.12,larger:1.25,largest:1.4},k=z[p.text]||0;" +
  "if(!k&&window.CSS&&CSS.supports&&CSS.supports('font','-apple-system-body')){d.style.font='-apple-system-body';k=parseFloat(getComputedStyle(d).fontSize)/17;d.style.font='';k=k>0&&isFinite(k)?Math.min(1.4,Math.max(.82,Math.round(k*100)/100)):0}" +
  "if(k&&k!==1){d.style.fontSize=Math.round(k*100)+'%';d.style.setProperty('--text-k',k)}" +
  "}catch(e){}"

/** For the tests. */
export function _resetDisplay() {
  less = false
  patched = false
  watching = false
}
