'use client'
// Shared UI primitives in the openGym idiom.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { goBack } from '@/lib/client/format'
import { haptic } from '@/lib/client/haptics'
import Icon from './Icon'
import { ApiError } from '@/lib/client/api'
import { TipQueue } from '@/lib/client/tips'
import { translator } from '@/i18n'

/**
 * The page title, openGym style. `back` is the way up: a tap goes back where the user came from
 * (or to `back.to` when the page was opened directly), and its `data-back` lets the edge swipe
 * (lib/client/edgeSwipeBack.ts) do the same from the screen's edge.
 */
export function Header({ title, sub, right, back }: { title: string; sub?: ReactNode; right?: ReactNode; back?: { label: string; to: string; onClick?: () => void } }) {
  const router = useRouter()
  return (
    <header className="hdr">
      <div>
        {back && (
          <button type="button" className="btn plain sm hdr-back" data-back={back.to} onClick={back.onClick ?? (() => goBack(router, back.to))}>
            <Icon name="chevronLeft" />
            <span>{back.label}</span>
          </button>
        )}
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {right}
    </header>
  )
}

export function Section({ title, footer, children, className = '', tour }: { title?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string; tour?: string }) {
  return (
    <section className={'sect ' + className} data-tour={tour}>
      {title && <span className="sect-t">{title}</span>}
      <div className="sect-b">{children}</div>
      {footer && <div className="sect-f">{footer}</div>}
    </section>
  )
}

export function Row({
  icon,
  tint,
  title,
  subtitle,
  value,
  chevron,
  onClick,
  danger,
  children,
  href,
}: {
  icon?: string
  tint?: string
  title: ReactNode
  subtitle?: ReactNode
  value?: ReactNode
  chevron?: boolean
  onClick?: () => void
  danger?: boolean
  children?: ReactNode
  href?: string
}) {
  const inner = (
    <>
      {icon && (
        <span className="lrow-i" style={tint ? ({ '--tint': tint } as React.CSSProperties) : undefined}>
          <Icon name={icon} />
        </span>
      )}
      <span className="lrow-m">
        <span className="lrow-t">{title}</span>
        {subtitle && <span className="lrow-s">{subtitle}</span>}
      </span>
      {value !== undefined && <span className="lrow-v">{value}</span>}
      {children}
      {chevron && (
        <span className="lrow-c">
          <Icon name="chevronRight" />
        </span>
      )}
    </>
  )
  const cls = 'lrow' + (onClick || href ? ' tap' : '') + (danger ? ' danger' : '')
  if (href)
    return (
      <a className={cls} href={href}>
        {inner}
      </a>
    )
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick}>
        {inner}
      </button>
    )
  return <div className={cls}>{inner}</div>
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!checked)} />
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div style={{ marginBottom: 12 }}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <div className="small muted" style={{ margin: '6px 2px 0' }}>{hint}</div>}
    </div>
  )
}

/** Decimal input that accepts both "1.5" and "1,5" and reports null for empty. */
export function NumberInput({
  value,
  onChange,
  id,
  placeholder,
  className = 'field',
  min = 0,
  ariaLabel,
  autoFocus,
}: {
  value: number | null
  onChange: (v: number | null) => void
  id?: string
  placeholder?: string
  className?: string
  min?: number
  ariaLabel?: string
  autoFocus?: boolean
}) {
  const [text, setText] = useState(value === null || Number.isNaN(value) ? '' : String(value))
  const last = useRef(value)
  const fresh = useRef(false)
  // a press on a field that has no focus yet: the focus that follows comes from it
  const pressed = useRef(false)
  useEffect(() => {
    if (value !== last.current) {
      setText(value === null ? '' : String(value))
      last.current = value
    }
  }, [value])
  return (
    <input
      id={id}
      className={className}
      inputMode="decimal"
      autoComplete="off"
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={text}
      // the old amount is selected, so the first digit replaces it (and a tap away without typing loses nothing). The tap
      // that gives the focus also places the caret when it ends, which would undo the selection, so it is made again on the
      // click that follows; Safari on iPhone also drops a select() made inside the focus event itself
      onPointerDown={(e) => {
        pressed.current = document.activeElement !== e.currentTarget
      }}
      onFocus={(e) => {
        const el = e.currentTarget
        // only for the tap that gave the focus: after Tab, a later click places the caret as usual
        fresh.current = pressed.current
        pressed.current = false
        // unless something was typed in the meantime: selecting then would make the next digit replace that one
        const was = el.value
        window.setTimeout(() => {
          if (document.activeElement === el && el.value === was) el.select()
        }, 0)
      }}
      onClick={(e) => {
        if (!fresh.current) return
        fresh.current = false
        e.currentTarget.select()
      }}
      onBlur={() => {
        fresh.current = false
      }}
      onChange={(e) => {
        const s = e.target.value.replace(',', '.')
        if (!/^\d*\.?\d*$/.test(s)) return
        setText(e.target.value)
        const n = s === '' || s === '.' ? null : Number(s)
        const v = n !== null && n >= min ? n : n === null ? null : min
        last.current = v
        onChange(v)
      }}
    />
  )
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/**
 * Bottom sheet. Swipe it down to close (from the grab bar, the title, or anywhere once the
 * content is scrolled to the top). It rides above the on-screen keyboard: the visual viewport
 * tells how much of the screen the keyboard covers. `full` gives it a fixed tall height, for
 * search sheets whose results must appear right under the field instead of below the keyboard.
 */
export function Sheet({ open, onClose, title, children, labelledBy, full }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; labelledBy?: string; full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    // Escape closes and Tab stays inside, but only for the sheet on top: a drink sheet opened from
    // Track closes alone, and the keyboard cannot wander into the page behind the scrim
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current
      const sheets = document.querySelectorAll('.sheet[role=dialog]')
      if (!el || sheets[sheets.length - 1] !== el) return
      if (e.key === 'Escape') return close.current()
      if (e.key !== 'Tab') return
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0)
      const active = document.activeElement
      if (!items.length) {
        e.preventDefault()
        return el.focus()
      }
      const [first, last] = [items[0], items[items.length - 1]]
      if (!el.contains(active)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && (active === first || active === el)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    const prev = document.activeElement as HTMLElement | null
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
    document.body.style.overflow = 'hidden'

    // keyboard: lift the sheet by the part of the layout viewport the keyboard hides
    const vv = window.visualViewport
    const fit = () => {
      const el = ref.current
      if (!el || !vv) return
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      el.style.setProperty('--kb', kb > 60 ? `${kb}px` : '0px')
      el.style.setProperty('--vvh', `${vv.height}px`)
      el.classList.toggle('kb', kb > 60)
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)

    // swipe down to dismiss
    const el = ref.current
    let y0 = 0
    let t0 = 0
    let dy = 0
    let tracking = false
    let dragging = false
    const fromHandle = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('.grab, .sheet-hd')
    const setY = (y: number) => {
      if (!el) return
      el.style.transform = y ? `translateY(${y}px)` : ''
      if (scrimRef.current) scrimRef.current.style.opacity = String(Math.max(0, 1 - y / 400))
    }
    const start = (e: TouchEvent) => {
      if (!el || e.touches.length !== 1) return
      tracking = fromHandle(e.target) || el.scrollTop <= 0
      y0 = e.touches[0].clientY
      t0 = performance.now()
      dy = 0
      dragging = false
    }
    const move = (e: TouchEvent) => {
      if (!tracking || !el) return
      const d = e.touches[0].clientY - y0
      if (!dragging) {
        if (d < 6) {
          if (d < -6) tracking = false
          return
        }
        if (!fromHandle(e.target) && el.scrollTop > 0) {
          tracking = false
          return
        }
        dragging = true
        el.classList.remove('settle')
        el.classList.add('dragging')
        ;(document.activeElement as HTMLElement | null)?.blur?.()
      }
      e.preventDefault()
      dy = Math.max(0, d)
      setY(dy)
    }
    const end = () => {
      if (!el || !dragging) {
        tracking = false
        return
      }
      const v = dy / Math.max(1, performance.now() - t0)
      el.classList.remove('dragging')
      el.classList.add('settle')
      tracking = dragging = false
      if (dy > 120 || (v > 0.5 && dy > 30)) {
        haptic(8)
        setY(el.offsetHeight + 40)
        setTimeout(() => close.current(), 200)
      } else setY(0)
    }
    el?.addEventListener('touchstart', start, { passive: true })
    el?.addEventListener('touchmove', move, { passive: false })
    el?.addEventListener('touchend', end)
    el?.addEventListener('touchcancel', end)
    return () => {
      document.removeEventListener('keydown', onKey)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      el?.removeEventListener('touchstart', start)
      el?.removeEventListener('touchmove', move)
      el?.removeEventListener('touchend', end)
      el?.removeEventListener('touchcancel', end)
      document.body.style.overflow = ''
      prev?.focus?.({ preventScroll: true })
    }
  }, [open])
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <>
      <div className="scrim" ref={scrimRef} onClick={onClose} />
      <div className={'sheet' + (full ? ' full' : '')} role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? (title ? titleId : undefined)} tabIndex={-1} ref={ref}>
        <div className="sheet-hd">
          <div className="grab" />
          {title && <h3 id={titleId}>{title}</h3>}
        </div>
        {children}
      </div>
    </>,
    document.body,
  )
}

export function Empty({ icon = 'leaf', title, children, action }: { icon?: string; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <b>{title}</b>
      {children && <div className="small">{children}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  )
}

type AiErr = 'unavailable' | 'timeout' | 'bad_response' | 'auth' | 'billing' | 'rate_limit' | 'overloaded' | 'too_large' | 'refused' | 'model'
const AI_ERRS: AiErr[] = ['unavailable', 'timeout', 'bad_response', 'auth', 'billing', 'rate_limit', 'overloaded', 'too_large', 'refused', 'model']
type ErrT = (k: 'common.offline' | 'common.error' | 'common.retry' | 'error.provider' | 'error.rateLimited' | 'error.notFound' | 'error.invalid' | 'error.ai' | `error.ai.${AiErr}`) => string

/**
 * A message people can read: server texts are English and technical ("Open Food Facts answered
 * HTTP 503"), so known kinds of failure get our own words; only specific, user-facing reasons
 * (e.g. "This analysis was already saved") pass through, and only in English.
 */
export function errorText(e: unknown, t: ErrT, locale?: string): string {
  // our own client-side errors already carry a message in the user's language
  if (!(e instanceof ApiError)) return e instanceof Error && e.name === 'Error' && e.message ? e.message : t('common.error')
  if (e.offline) return t('common.offline')
  // photo analysis says what went wrong (a bad key, no credit, a busy provider), not just "failed"
  const ai = e.code.startsWith('ai_') ? (e.code.slice(3) as AiErr) : null
  if (ai && AI_ERRS.includes(ai)) return t(`error.ai.${ai}`)
  if (e.status === 429 || e.code.endsWith('rate_limited')) return t('error.rateLimited')
  if (e.code.startsWith('provider_') || e.code === 'opengym_unreachable' || e.code.startsWith('off_') || e.code === 'upstream') return t('error.provider')
  if (e.code.startsWith('ai_')) return t('error.ai')
  if (e.status >= 500) return t('common.error')
  if (e.status === 404) return t('error.notFound')
  if (e.code === 'invalid_input') return t('error.invalid')
  return locale === 'en' && e.message ? e.message : t('common.error')
}

/** `stale`: older data is still on screen, so being offline needs no box (the pill says it). */
export function ErrorBox({ error, onRetry, t, stale }: { error: ApiError; onRetry?: () => void; t: ErrT; stale?: boolean }) {
  if (stale && error.offline) return null
  return (
    <div className={'banner ' + (error.offline ? '' : 'bad')} role="alert">
      <Icon name={error.offline ? 'cloudSlash' : 'warning'} />
      <div style={{ flex: 1 }}>
        {errorText(error, t)}
        {onRetry && (
          <div>
            <button className="btn plain xs" style={{ paddingInline: 0 }} onClick={onRetry}>
              {t('common.retry')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function Skeleton({ h = 60, w, mb = 10 }: { h?: number; w?: string | number; mb?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, marginBottom: mb }} aria-hidden="true" />
}

export function Bar({ value, max, color, label }: { value: number; max: number | null | undefined; color?: string; label?: string }) {
  const pct = max && max > 0 ? Math.min(100, (value / max) * 100) : 0
  const over = !!max && value > max * 1.02
  return (
    <div className={'bar' + (over ? ' over' : '')} role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max ?? undefined}>
      <i style={{ width: `${pct}%`, ...(color && !over ? ({ '--fill': color } as React.CSSProperties) : {}) }} />
    </div>
  )
}

// -------------------------------------------------------------------- toast --

type ToastMsg = { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } }
let toasts: ToastMsg[] = []
const toastSubs = new Set<() => void>()
const toastTimers = new Map<number, { timer: number | undefined; ms: number }>()
let tid = 0
const emitToasts = () => toastSubs.forEach((f) => f())
const removeToast = (id: number) => {
  window.clearTimeout(toastTimers.get(id)?.timer)
  toastTimers.delete(id)
  toasts = toasts.filter((x) => x.id !== id)
  emitToasts()
}
const armToast = (id: number) => {
  const t = toastTimers.get(id)
  if (!t) return
  window.clearTimeout(t.timer)
  t.timer = window.setTimeout(() => removeToast(id), t.ms)
}
/** A short message at the bottom; with `action`, a button (Undo) and a little more time. */
export function toast(text: string, bad = false, action?: { label: string; run: () => void }) {
  const t = { id: ++tid, text, bad, action }
  toasts = [...toasts, t]
  toastTimers.set(t.id, { timer: undefined, ms: action ? 5000 : 2600 })
  armToast(t.id)
  emitToasts()
}
/**
 * The one toast, as openGym draws it. With an action (Undo) it takes taps, holds still while a
 * finger or the mouse rests on it, and has a × at the far end from the action, so a thumb aiming
 * for one never lands on the other.
 */
export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      toastSubs.add(cb)
      return () => toastSubs.delete(cb)
    },
    () => toasts,
    () => toasts,
  )
  const last = list.at(-1)
  if (!last) return null
  const live = !!last.action
  const hold = () => window.clearTimeout(toastTimers.get(last.id)?.timer)
  const resume = () => armToast(last.id)
  return (
    <div
      key={last.id}
      className={'toast' + (last.bad ? ' bad' : '') + (live ? ' has-action' : '')}
      role="status"
      aria-live="polite"
      onPointerEnter={live ? hold : undefined}
      onPointerDown={live ? hold : undefined}
      onPointerLeave={live ? resume : undefined}
      onPointerCancel={live ? resume : undefined}
      onPointerUp={live ? (e) => e.pointerType !== 'mouse' && resume() : undefined}
    >
      {live ? (
        <button type="button" className="toast-x" aria-label={closeLabel()} onClick={() => removeToast(last.id)}>
          <Icon name="xmark" />
        </button>
      ) : (
        <Icon name={last.bad ? 'warning' : 'checkCircle'} />
      )}
      <span className="toast-msg">{last.text}</span>
      {last.action && (
        <button
          type="button"
          className="toast-act"
          onClick={() => {
            last.action!.run()
            removeToast(last.id)
          }}
        >
          <Icon name="undo" />
          {last.action.label}
        </button>
      )}
    </div>
  )
}

// the toast is a module-level store with no context of its own: the page's language says which word
function closeLabel() {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'en'
  return translator(lang)('common.close')
}

/** A compact date button ("Today", "Yesterday", "3 Oct 2026") that opens the native date picker. */
export function DatePill({ value, onChange, label, max, format }: { value: string; onChange: (v: string) => void; label: string; max?: string; format: (iso: string) => string }) {
  return (
    <span className="pill-date">
      {format(value)}
      <input
        type="date"
        value={value}
        max={max}
        aria-label={label}
        onClick={(e) => {
          try {
            ;(e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.()
          } catch {}
        }}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
    </span>
  )
}

/**
 * openGym's stepper (components/ui.jsx Stepper): minus, a typed value, plus. Holding a button
 * repeats the step and speeds up after a while; the click that follows a held press adds nothing.
 */
export function Stepper({ value, onChange, step = 1, min = 0, max = Infinity, unit, label, ariaLabel }: { value: number | null; onChange: (v: number | null) => void; step?: number; min?: number; max?: number; unit?: string; label?: string; ariaLabel?: string }) {
  const live = useRef({ value, step, onChange })
  useEffect(() => {
    live.current = { value, step, onChange }
  })
  const hold = useRef<{ delay: number | undefined; tick: number | undefined; count: number; repeated: boolean }>({ delay: undefined, tick: undefined, count: 0, repeated: false })
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100))
  const bump = (dir: number) => {
    const { value: v, step: s, onChange: set } = live.current
    set(clamp((v ?? 0) + dir * s))
  }
  const stop = () => {
    window.clearTimeout(hold.current.delay)
    window.clearInterval(hold.current.tick)
  }
  const start = (dir: number) => {
    stop()
    const h = hold.current
    h.repeated = false
    h.count = 0
    h.delay = window.setTimeout(() => {
      const run = () => {
        h.repeated = true
        h.count++
        bump(dir)
        if (h.count === 15) {
          window.clearInterval(h.tick)
          h.tick = window.setInterval(run, 40)
        }
      }
      h.tick = window.setInterval(run, 80)
    }, 400)
  }
  useEffect(() => stop, [])
  const click = (dir: number) => {
    if (hold.current.repeated) {
      hold.current.repeated = false
      return
    }
    bump(dir)
  }
  const btn = (dir: number) => (
    <button
      type="button"
      onPointerDown={(e) => (e.button === 0 || e.button == null) && start(dir)}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onClick={() => click(dir)}
      aria-label={`${dir < 0 ? '−' : '+'} ${ariaLabel ?? label ?? ''}`.trim()}
    >
      <Icon name={dir < 0 ? 'minus' : 'plus'} />
    </button>
  )
  const inner = (
    <div className="stp">
      {btn(-1)}
      <span className="val">
        <NumberInput className="num" value={value} onChange={onChange} ariaLabel={ariaLabel ?? label} />
        {unit && <i>{unit}</i>}
      </span>
      {btn(1)}
    </div>
  )
  if (!label) return inner
  return <div className="stp-w"><span className="stp-l">{label}</span>{inner}</div>
}

/** openGym's SelectRow: a row showing the current choice; tapping it opens a sheet with the options (and a search when there are many). */
export function SelectRow<T extends string | number>({ icon, tint, title, value, options, onChange, sheetTitle, searchPlaceholder }: { icon?: string; tint?: string; title: ReactNode; value: T; options: { value: T; label: string; subtitle?: string }[]; onChange: (v: T) => void; sheetTitle?: string; searchPlaceholder?: string }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const cur = options.find((o) => o.value === value)
  const shown = q.trim() ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options
  return (
    <>
      <Row icon={icon} tint={tint} title={title} value={cur?.label ?? String(value)} chevron onClick={() => { setQ(''); setOpen(true) }} />
      <Sheet open={open} onClose={() => setOpen(false)} title={sheetTitle ?? (typeof title === 'string' ? title : undefined)} full={!!searchPlaceholder && options.length > 8}>
        {searchPlaceholder && options.length > 8 && <input className="field on2 mb-3" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} />}
        <div className="sect-b mb-2">
          {shown.map((o) => (
            <button key={String(o.value)} type="button" className="lrow tap" onClick={() => { setOpen(false); onChange(o.value) }}>
              <span className="lrow-m"><span className="lrow-t">{o.label}</span>{o.subtitle && <span className="lrow-s">{o.subtitle}</span>}</span>
              {o.value === value && <span className="text-acc-ink text-[1.125rem]"><Icon name="check" /></span>}
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}

// ------------------------------------------------------------------ tips --
// A one-line hint about a gesture or feature, shown until it is closed once (per device).

function tipDone(id: string): boolean {
  try {
    return localStorage.getItem('on-tip:' + id) === '1'
  } catch {
    return false
  }
}
const tips = new TipQueue(tipDone)

export function Tip({ id, icon = 'info', children }: { id: string; icon?: string; children: ReactNode }) {
  useEffect(() => tips.mount(id), [id])
  const active = useSyncExternalStore(
    (cb) => tips.subscribe(cb),
    () => tips.active() === id,
    () => false,
  )
  if (!active) return null
  const close = () => {
    try {
      localStorage.setItem('on-tip:' + id, '1')
    } catch {
      // private mode: it comes back next time, that is all
    }
    tips.notify()
  }
  return (
    <div className="tip" role="note">
      <Icon name={icon} />
      <span>{children}</span>
      <button onClick={close} aria-label="OK"><Icon name="xmark" /></button>
    </div>
  )
}
