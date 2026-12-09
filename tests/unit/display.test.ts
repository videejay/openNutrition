// Text size and Motion (Settings, Look): what is stored is never trusted, the six sizes are
// openGym's, and the script that runs before the first paint agrees with applyDisplay.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { BOOT_SCRIPT, SYSTEM_MAX, SYSTEM_MIN, TEXT_ORDER, TEXT_SIZES, _resetDisplay, applyDisplay, clampSystemScale, parseDisplay, reducedMotion, stopIosFocusZoom, systemTextScale, textScaleFor } from '@/lib/client/display'

afterEach(() => _resetDisplay())

/** a window with just enough of a document for applyDisplay and the boot script */
function fakeWindow(opts: { reduce?: boolean; applePx?: number } = {}) {
  const style = new Map<string, string>()
  const classes = new Set<string>()
  const attrs = new Map<string, string>()
  let font = ''
  const el = {
    style: {
      // like a real style: writing the `font` shorthand resets the font-size longhand too
      get font() { return font },
      set font(v: string) { font = v; style.delete('font-size') },
      get fontSize() { return style.get('font-size') ?? '' },
      set fontSize(v: string) { style.set('font-size', v) },
      setProperty: (k: string, v: unknown) => void style.set(k, String(v)),
      removeProperty: (k: string) => void style.delete(k),
    },
    classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)), add: (c: string) => classes.add(c) },
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    appendChild: (c: unknown) => c,
  }
  const win = {
    document: { documentElement: el, createElement: () => ({ style: {} as Record<string, string>, remove() {} }) },
    matchMedia: (q: string) => ({ media: q, matches: /reduce/.test(q) ? !!opts.reduce : false, addEventListener() {} }),
    getComputedStyle: (e: { style: { font?: string } }) => ({ fontSize: `${e.style.font === '-apple-system-body' ? opts.applePx : 16}px` }),
    CSS: { supports: (p: string, v: string) => opts.applePx !== undefined && p === 'font' && v === '-apple-system-body' },
  }
  return { win: win as unknown as Window, style, classes, attrs, el }
}

describe('display preferences', () => {
  it('parses what is stored and falls back to following the device for anything else', () => {
    expect(parseDisplay(null)).toEqual({ text: 'default', motion: 'system' })
    expect(parseDisplay('{"text":"largest","motion":"less"}')).toEqual({ text: 'largest', motion: 'less' })
    expect(parseDisplay({ text: 'small' })).toEqual({ text: 'small', motion: 'system' })
    for (const junk of ['', 'not json', '[]', '{"text":"huge","motion":"none"}', '{"text":7,"motion":true}', '{"text":"__proto__"}', 42]) expect(parseDisplay(junk), String(junk)).toEqual({ text: 'default', motion: 'system' })
  })

  it('has the same six steps as openGym, smallest to largest', () => {
    expect(TEXT_ORDER).toEqual(['smallest', 'small', 'default', 'large', 'larger', 'largest'])
    expect(TEXT_ORDER.map((k) => TEXT_SIZES[k])).toEqual([0.82, 0.9, 1, 1.12, 1.25, 1.4])
  })

  it('reads the phone size from a measured body size and keeps it inside the audited span', () => {
    expect(clampSystemScale(17)).toBe(1)
    expect(clampSystemScale(20)).toBe(1.18)
    expect(clampSystemScale(53)).toBe(SYSTEM_MAX)
    expect(clampSystemScale(10)).toBe(SYSTEM_MIN)
    for (const junk of [0, -4, NaN, undefined, 'x']) expect(clampSystemScale(junk)).toBe(1)
  })

  it('scales the root font size, and a pick does not multiply with the phone', () => {
    const { win, style } = fakeWindow({ applePx: 23 })
    expect(textScaleFor('default', win)).toBe(1.35)
    applyDisplay({ text: 'default', motion: 'system' }, { win })
    expect(style.get('font-size')).toBe('135%')
    applyDisplay({ text: 'large', motion: 'system' }, { win })
    expect(style.get('font-size')).toBe('112%')
    expect(style.get('--text-k')).toBe('1.12')
  })

  it('reading the phone size leaves a picked size in place (#17)', () => {
    const f = fakeWindow({ applePx: 20 })
    applyDisplay({ text: 'larger', motion: 'system' }, { win: f.win })
    expect(systemTextScale(f.win)).toBe(1.18)
    expect(f.style.get('font-size')).toBe('125%')
  })

  it('leaves the root alone at the default size where no phone setting is known', () => {
    const { win, style } = fakeWindow()
    applyDisplay({ text: 'largest', motion: 'system' }, { win })
    expect(style.get('font-size')).toBe('140%')
    applyDisplay({ text: 'default', motion: 'system' }, { win })
    expect(style.has('font-size')).toBe(false)
  })

  it('Motion "Less" stops animations and answers every reduced-motion question with yes', () => {
    const { win, classes } = fakeWindow()
    applyDisplay({ text: 'default', motion: 'system' }, { win })
    expect(classes.has('reduce-motion')).toBe(false)
    expect(win.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false)
    applyDisplay({ text: 'default', motion: 'less' }, { win })
    expect(classes.has('reduce-motion')).toBe(true)
    expect(win.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true)
    expect(win.matchMedia('(prefers-reduced-motion: reduce)').media).toBe('(prefers-reduced-motion: reduce)')
    expect(win.matchMedia('(display-mode: standalone)').matches).toBe(false)
    expect(reducedMotion(win)).toBe(true)
    applyDisplay({ text: 'default', motion: 'system' }, { win })
    expect(win.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false)
  })

  it('honours the phone\'s own Reduce Motion with the switch on "Like the phone"', () => {
    const { win } = fakeWindow({ reduce: true })
    applyDisplay({ text: 'default', motion: 'system' }, { win })
    expect(reducedMotion(win)).toBe(true)
    const css = readFileSync(new URL('../../src/app/globals.css', import.meta.url), 'utf8')
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \* \{ animation: none !important; transition: none !important; \} \}/)
    expect(css).toMatch(/\.reduce-motion \*[^{]*\{ animation: none !important; transition: none !important;/)
  })
})

describe('iOS focus zoom (#9)', () => {
  const page = (apple: boolean, content = 'width=device-width, initial-scale=1, viewport-fit=cover') => {
    const attrs = new Map([['content', content]])
    const meta = { getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => void attrs.set(k, v) }
    const win = { document: { querySelectorAll: () => [meta] }, CSS: { supports: () => apple }, navigator: { userAgent: 'test', maxTouchPoints: 0 } } as unknown as Window
    return { win, attrs }
  }
  it('on iOS, the viewport stops zooming in on a small text field', () => {
    const p = page(true)
    expect(stopIosFocusZoom(p.win)).toBe(true)
    expect(p.attrs.get('content')).toBe('width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1')
    expect(stopIosFocusZoom(p.win)).toBe(false)
  })
  it('leaves every other platform alone (pinch-zoom on Android stays)', () => {
    const p = page(false)
    expect(stopIosFocusZoom(p.win)).toBe(false)
    expect(p.attrs.get('content')).not.toContain('maximum-scale')
  })
  it('caps the copy React adds after hydration too', () => {
    const mk = (content: string) => {
      const attrs = new Map([['content', content]])
      return { attrs, getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => void attrs.set(k, v) }
    }
    const metas = [mk('width=device-width, initial-scale=1')]
    let onChange = () => {}
    class MO {
      constructor(cb: () => void) { onChange = cb }
      observe() {}
    }
    const win = { document: { head: {}, querySelectorAll: () => metas }, CSS: { supports: () => false }, navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 }, MutationObserver: MO } as unknown as Window
    expect(stopIosFocusZoom(win)).toBe(true)
    metas.push(mk('width=device-width, initial-scale=1'))
    onChange()
    expect(metas.map((m) => m.attrs.get('content'))).toEqual(['width=device-width, initial-scale=1, maximum-scale=1', 'width=device-width, initial-scale=1, maximum-scale=1'])
  })
})

describe('the script before the first paint', () => {
  function boot(stored: Record<string, string>, applePx?: number) {
    const f = fakeWindow({ applePx })
    const w = f.win as unknown as Record<string, unknown>
    vm.runInNewContext(BOOT_SCRIPT, { document: w.document, window: w, CSS: w.CSS, getComputedStyle: w.getComputedStyle, localStorage: { getItem: (k: string) => stored[k] ?? null }, JSON, Math, parseFloat, isFinite })
    return f
  }

  it('applies theme, accent, text size and motion from this device', () => {
    const f = boot({ 'on-theme': 'light', 'on-accent': 'sky', 'on-display': '{"text":"largest","motion":"less"}' })
    expect(f.attrs.get('data-theme')).toBe('light')
    expect(f.attrs.get('data-accent')).toBe('sky')
    expect(f.style.get('font-size')).toBe('140%')
    expect(f.style.get('--text-k')).toBe('1.4')
    expect(f.classes.has('reduce-motion')).toBe(true)
  })

  it('does nothing for a fresh device, the default accent or junk', () => {
    for (const stored of [{}, { 'on-accent': 'lime', 'on-theme': 'system', 'on-display': '{"text":"default"}' }, { 'on-accent': '"><script>', 'on-display': 'oops', 'on-theme': 'pink' }, { 'on-display': 'null' }]) {
      const f = boot(stored as Record<string, string>)
      expect(f.attrs.size, JSON.stringify(stored)).toBe(0)
      expect(f.style.size).toBe(0)
      expect(f.classes.size).toBe(0)
    }
  })

  it('agrees with applyDisplay for every size, and follows the iPhone at "Default"', () => {
    for (const text of TEXT_ORDER) {
      const a = boot({ 'on-display': JSON.stringify({ text }) }, 20)
      const b = fakeWindow({ applePx: 20 })
      applyDisplay({ text, motion: 'system' }, { win: b.win })
      _resetDisplay()
      expect(a.style.get('font-size'), text).toBe(b.style.get('font-size'))
    }
    expect(boot({}, 20).style.get('font-size')).toBe('118%')
  })
})

describe('every font size scales', () => {
  it('globals.css sets font sizes in rem (a px size would ignore Text size)', () => {
    const css = readFileSync(new URL('../../src/app/globals.css', import.meta.url), 'utf8')
    const px = [...css.matchAll(/font-size:\s*[\d.]+px/g)].map((m) => m[0])
    // the one exception: the heatmap's weekday letters sit in an 11 px grid row
    expect(px).toEqual(['font-size: 10px'])
    expect(css).toMatch(/body \{[^}]*font-size: 1\.0625rem;/)
  })
})
