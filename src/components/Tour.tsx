'use client'
// The app tour and its tutorials: coach marks on the real screens (lib/client/tour.ts has the
// stops and the record). Its own chunk, loaded by TourHost only while the tour or its question is
// open, so a normal start pays nothing for it. After openGym's components/Tour.jsx.
//
// A spotlight is cut out over one element (data-tour="..."), the rest of the screen is dimmed and
// takes no taps or scrolling, and a small card says what it is. The spotlight follows its element
// (a scroll, a keyboard, a turned phone, a card that grows) and brings it back on screen when it
// slips off. A stop whose element is missing and marked optional is passed over; any other one
// speaks from the middle. The tutorials use the real screens and the real buttons: nothing is
// logged or saved by the tour itself, only by the user's own tap.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useApp } from './AppProvider'
import Icon from './Icon'
import type { MessageKey } from '@/i18n'
import {
  FLOWS, TUTORIALS, aboveBar, anchorsOf, closeTour, indexOfStep, markOffered, markPeeked, markTourDone, markTutorialDone, noteStep, openTour,
  placeCard, stepFrom, unionRect, useTour, visiblePart, type Band, type Box, type Flow, type TourCtx,
} from '@/lib/client/tour'
import { nudgeSideways } from '@/lib/client/peek'
import { reducedMotion } from '@/lib/client/display'
import './tour.css'

// How long a stop waits for its element to appear (a screen still loading).
const ANCHOR_WAIT = 2500

/** The elements a stop points at: the first of each name on screen, never one in an inert copy of
 *  a page (components/PageStack.tsx) or a hidden one. */
export function findAnchor(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    if (el.closest('[inert]') || el.closest('[hidden]') || el.closest('.page-layer')) continue
    if (!el.getClientRects().length) continue
    return el
  }
  return null
}
const findAll = (names: string[]) => names.map(findAnchor).filter((x): x is HTMLElement => !!x)
const sheetCount = () => document.querySelectorAll('.sheet[role=dialog]').length

// Sheets close on Escape (components/ui.tsx Sheet, the top one only); the tour's own Escape
// listener ignores these, they are not the user's.
function closeSheets() {
  for (let n = sheetCount(); n > 0; n--) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

// What a screen reader hears the spotlight is on: the element's own name, kept short.
const nameOf = (el: HTMLElement | null) => {
  if (!el) return ''
  const own = el.getAttribute('aria-label') || el.querySelector('[aria-label]')?.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || ''
  const s = own.replace(/\s+/g, ' ').trim()
  return s.length > 60 ? s.slice(0, 57) + '…' : s
}

// The insets the phone keeps for itself (globals.css --sat / --sab), read once through a probe.
function safeInsets() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:var(--sat,0px);padding-bottom:var(--sab,0px)'
  document.body.appendChild(probe)
  const cs = getComputedStyle(probe)
  const out = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 }
  probe.remove()
  return out
}

interface View { vw: number; vh: number; top: number; bottom: number }
// The band of the screen a spotlight can be in: between the phone's insets, above the keyboard.
function viewBand(insets: { top: number; bottom: number }): View {
  const vw = window.innerWidth, ih = window.innerHeight
  const vv = window.visualViewport && window.visualViewport.height > 0 ? window.visualViewport : null
  const vTop = vv ? vv.offsetTop || 0 : 0
  const vH = vv ? vv.height : ih
  const keyboard = !!vv && ih - vH > 120
  return { vw, vh: Math.min(ih, vTop + vH), top: Math.max(insets.top, vTop), bottom: keyboard ? 0 : insets.bottom }
}
const bandBox = (b: View): Band => ({ top: b.top, bottom: b.vh - b.bottom, vw: b.vw })
// For a page element the band ends where the tab bar starts (a row behind it is hidden).
function bandFor(el: HTMLElement, b: View): Band {
  const bar = document.getElementById('tabbar')
  if (!bar || bar.contains(el) || el.closest('.sheet')) return bandBox(b)
  const r = bar.getBoundingClientRect()
  return aboveBar(bandBox(b), r.height > 0 ? r.top : null)
}
/** The on-screen part of all of a stop's elements together. */
function visibleOf(els: HTMLElement[], b: View): Box | null {
  const parts = els.map((el) => visiblePart(el.getBoundingClientRect(), bandFor(el, b))).filter((x): x is Box => !!x)
  return unionRect(parts)
}

// Tab stays inside the card unless the stop hands the screen over; Escape closes.
function useCardKeys(cardRef: React.RefObject<HTMLDivElement | null>, onEscape: () => void, trap: boolean) {
  const esc = useRef(onEscape)
  useEffect(() => {
    esc.current = onEscape
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.isTrusted) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        esc.current()
        return
      }
      if (e.key !== 'Tab' || !cardRef.current || !trap) return
      const f = [...cardRef.current.querySelectorAll<HTMLElement>('button:not([disabled])')]
      if (!f.length) return
      const first = f[0], last = f[f.length - 1]
      const inside = cardRef.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [cardRef, trap])
}

/* "Want a 1-minute tour?" once after the first setup: a small card in the middle. */
function Offer() {
  const { t } = useApp()
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    markOffered()
    cardRef.current?.focus()
  }, [])
  const no = () => {
    markTourDone()
    closeTour()
  }
  useCardKeys(cardRef, no, true)
  return (
    <div className="tour tour-ask" data-tour-offer>
      <div className="tour-block tour-dim" />
      <div className="tour-card tour-center" ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-t" aria-describedby="tour-b">
        <span className="tour-badge" aria-hidden="true"><Icon name="sparkles" /></span>
        <h2 id="tour-t">{t('tour.offer.title')}</h2>
        <p id="tour-b">{t('tour.offer.body')}</p>
        <div className="tour-acts">
          <button type="button" className="btn sm" onClick={no}>{t('tour.offer.no')}</button>
          <button type="button" className="btn sm primary" onClick={() => openTour({ kind: 'run', flow: 'tour' })}>{t('tour.offer.yes')}</button>
        </div>
      </div>
    </div>
  )
}

const copyOf = (t: (k: MessageKey) => string, id: string): [string, string] => [t(`tour.${id}.t` as MessageKey), t(`tour.${id}.b` as MessageKey)]

function Run({ flow, at }: { flow: Flow; at?: string | null }) {
  const { t } = useApp()
  const router = useRouter()
  const pathname = usePathname()
  const steps = FLOWS[flow]
  const [i, setI] = useState(() => indexOfStep(steps, at))
  const [rect, setRect] = useState<Box | null>(null)
  // the stop the spotlight is ready for: a stale true from the stop before never counts
  const [readyAt, setReadyAt] = useState(-1)
  const ready = readyAt === i
  const [card, setCard] = useState({ w: 320, h: 180 })
  const [band, setBand] = useState<View | null>(null)
  const [sheetTop, setSheetTop] = useState<number | null>(null)
  // the stop whose card may show even though its element is not (yet) on screen
  const [lateAt, setLateAt] = useState(-1)
  // what the spotlight is on, for screen readers
  const [what, setWhat] = useState('')
  const cardRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLElement[]>([])
  const dirRef = useRef<1 | -1>(1)
  const pathRef = useRef(pathname)
  useEffect(() => {
    pathRef.current = pathname
  }, [pathname])
  const insets = useMemo(() => safeInsets(), [])
  const reduced = useMemo(() => reducedMotion(), [])
  const step = steps[i]
  const [title, body] = copyOf(t, step.id)
  const tutorial = flow !== 'tour'
  const names = anchorsOf(step)

  const ctxNow = (): TourCtx => ({ path: pathRef.current, sheets: sheetCount(), has: (n) => !!findAnchor(n) })

  const finish = (completed = false) => {
    if (!tutorial) markTourDone()
    else if (completed) markTutorialDone(flow)
    closeSheets()
    closeTour()
    if (!tutorial && completed && pathRef.current !== '/') router.replace('/')
  }
  const go = (dir: 1 | -1) => {
    dirRef.current = dir
    const j = stepFrom(steps, i, dir)
    if (j < 0) {
      if (dir > 0) finish(true)
      return
    }
    setI(j)
  }
  const jump = (id: string) => {
    const j = steps.findIndex((s) => s.id === id)
    if (j >= 0) {
      dirRef.current = -1
      setI(j)
    }
  }
  const goRef = useRef(go)
  const jumpRef = useRef(jump)
  useEffect(() => {
    goRef.current = go
    jumpRef.current = jump
  })

  // Each stop: the right screen, then the element.
  useEffect(() => {
    let gone = false
    let tm: ReturnType<typeof setTimeout> | undefined
    anchorRef.current = []
    if (!tutorial) noteStep(step.id)
    if (!step.sheet && sheetCount()) closeSheets()
    const route = step.route ?? null
    if (route && pathRef.current !== route) router.replace(route)
    const started = Date.now()
    const look = () => {
      if (gone) return
      // the screen first: an element of the same name on the screen being left is not this one
      if (route && pathRef.current !== route && Date.now() - started < ANCHOR_WAIT) {
        tm = setTimeout(look, 40)
        return
      }
      const els = findAll(names)
      if (names.length && !els.length && Date.now() - started < ANCHOR_WAIT) {
        tm = setTimeout(look, 60)
        return
      }
      // not there after all: an optional stop is passed over, any other speaks from the middle
      if (names.length && !els.length && step.optional) {
        goRef.current(dirRef.current)
        return
      }
      anchorRef.current = els
      const first = els[0]
      if (first && !visibleOf(els, viewBand(insets))) first.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      setWhat(nameOf(first ?? null))
      setReadyAt(i)
      // the day swipe shows itself: the card slides a little and comes back
      if (step.nudge && first) {
        tm = setTimeout(() => {
          if (!gone && nudgeSideways(first)) markPeeked('day')
        }, reduced ? 0 : 650)
      }
    }
    look()
    return () => {
      gone = true
      clearTimeout(tm)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i])

  // The spotlight follows its elements. Off screen, they are brought back once the scrolling stops.
  useEffect(() => {
    if (!ready) return
    let raf = 0, last = '', lastFix = 0, lastScroll = 0
    const onScroll = () => {
      lastScroll = Date.now()
    }
    document.addEventListener('scroll', onScroll, true)
    const tick = () => {
      let els = anchorRef.current
      if (names.length && (!els.length || els.some((e) => !e.isConnected))) els = anchorRef.current = findAll(names)
      // the day swipe's nudge moves the card: the spotlight stays put meanwhile
      if (els.some((e) => e.dataset.nudging)) {
        raf = requestAnimationFrame(tick)
        return
      }
      const view = viewBand(insets)
      const vis = els.length ? visibleOf(els, view) : null
      const now = Date.now()
      if (els.length && !vis && now - lastScroll > 350 && now - lastFix > 700) {
        lastFix = now
        els[0].scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      }
      const sheets = document.querySelectorAll<HTMLElement>('.sheet[role=dialog]')
      const sh = step.free && sheets.length ? sheets[sheets.length - 1].getBoundingClientRect().top : null
      const key = [vis?.top, vis?.left, vis?.width, vis?.height, view.vw, view.vh, view.top, view.bottom, sh].map((v) => (v == null ? '-' : Math.round(v))).join(',')
      if (key !== last) {
        last = key
        setRect(vis ? { ...vis } : null)
        setBand(view)
        setSheetTop(sh)
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    // the card waits unseen while its element scrolls in; then it shows anyway
    const late = setTimeout(() => setLateAt(i), 750)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(late)
      document.removeEventListener('scroll', onScroll, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, i])

  // The dimmed screen does not scroll: a drag or a wheel on it would carry the element away.
  useEffect(() => {
    if (!ready || step.free) return
    const stop = (e: Event) => {
      const tgt = e.target as HTMLElement | null
      if (!tgt?.closest) return
      const inCard = tgt.closest<HTMLElement>('.tour-card')
      if (inCard && inCard.scrollHeight > inCard.clientHeight + 1) return
      if (tgt.closest('.tour-block') || inCard) e.preventDefault()
    }
    document.addEventListener('touchmove', stop, { passive: false, capture: true })
    document.addEventListener('wheel', stop, { passive: false, capture: true })
    return () => {
      document.removeEventListener('touchmove', stop, { capture: true })
      document.removeEventListener('wheel', stop, { capture: true })
    }
  }, [ready, i, step.free])

  // The card reads first: focus goes to it at every stop (not on a stop that hands over a field).
  useEffect(() => {
    if (ready && !step.free) cardRef.current?.focus({ preventScroll: true })
  }, [ready, i, step.free])
  // measured after every render: the card's size follows its words
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = cardRef.current
    if (el && el.offsetWidth && (el.offsetWidth !== card.w || el.offsetHeight !== card.h)) setCard({ w: el.offsetWidth, h: el.offsetHeight })
  })

  // Stops that wait for something (a sheet opened, a food logged) look now and then; one that no
  // longer makes sense (its sheet was closed) goes back to where it does.
  useEffect(() => {
    if (!ready || !(step.until || step.lost)) return
    let lostFor = 0
    const iv = setInterval(() => {
      const c = ctxNow()
      if (step.until?.(c)) {
        clearInterval(iv)
        goRef.current(1)
        return
      }
      if (step.lost?.(c) && step.back) {
        if (++lostFor >= 3) {
          clearInterval(iv)
          jumpRef.current(step.back)
        }
      } else lostFor = 0
    }, 150)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, i])

  // The browser's back closes the tour (the tour's own moves replace, they never pop).
  useEffect(() => {
    const onPop = () => {
      if (flow === 'tour') markTourDone()
      closeTour()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [flow])
  useCardKeys(cardRef, () => finish(false), !(step.open || step.free))

  const view = band ?? viewBand(insets)
  const pad = 6
  const hole = rect && ready
    ? (() => {
        const top = Math.max(view.top - 2, rect.top - pad), left = Math.max(0, rect.left - pad)
        const bottom = Math.min(view.vh - view.bottom + 2, rect.top + rect.height + pad), right = Math.min(view.vw, rect.left + rect.width + pad)
        return { top, left, width: right - left, height: bottom - top }
      })()
    : null
  const pos = placeCard(hole, card, { vw: view.vw, vh: view.vh, top: view.top, bottom: view.bottom })
  const motion = reduced ? 'none' : undefined
  // The card has no room beside the spotlight (a tall element, a small phone, large text): the page
  // scrolls once so the element sits at the top with the card under it, rather than the card
  // covering what it talks about.
  const fitTried = useRef(-1)
  const crowded = !!hole && pos.arrow == null && !step.free
  useEffect(() => {
    if (!ready || !crowded || !hole || fitTried.current === i) return
    const el = anchorRef.current[0]
    if (!el || el.closest('.sheet') || document.getElementById('tabbar')?.contains(el)) return
    fitTried.current = i
    const want = view.top + 16
    if (hole.height + 12 + card.h > view.vh - view.bottom - 16 - want) return
    window.scrollBy({ top: hole.top - want, behavior: reduced ? 'auto' : 'smooth' })
  }, [ready, crowded, hole, i, view, card.h, reduced])
  const last = i === steps.length - 1
  // between stops, and for a moment while the element scrolls into view, the card waits unseen
  const settling = !ready || (names.length > 0 && !rect && lateAt !== i)
  const counter = <span className="tour-count">{t('tour.step', { n: i + 1, total: steps.length })}</span>
  const skip = !last && (
    <button type="button" className="tour-skip" onClick={() => finish(false)}>
      {tutorial ? t('tour.skipShort') : t('tour.skip')}
    </button>
  )
  const runTutorial = (f: Flow) => {
    markTourDone()
    openTour({ kind: 'run', flow: f })
  }

  // The screen is the user's: a slim bar out of the way, and a ring, not a dimmer.
  if (step.free) {
    const atBottom = (sheetTop != null && sheetTop < view.top + 140) || (sheetTop == null && !!rect && rect.top < view.vh / 2)
    return (
      <div className="tour tour-free" data-step={step.id} data-flow={flow}>
        {rect && ready && sheetTop == null && <div className="tour-ring" style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8, transition: motion }} />}
        <div className={'tour-card tour-bar' + (atBottom ? ' at-bottom' : '')} ref={cardRef} tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby="tour-t" aria-describedby="tour-b" style={{ visibility: ready ? undefined : 'hidden' }}>
          <div className="tour-top">{counter}{skip}</div>
          <h2 id="tour-t">{title}</h2>
          <p id="tour-b">{body}</p>
          <div className="tour-acts">
            {i > 0 && <button type="button" className="btn sm" onClick={() => go(-1)}>{t('common.back')}</button>}
            <button type="button" className="btn sm primary" onClick={() => go(1)}>{t('tour.next')}</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="tour" data-step={step.id} data-flow={flow}>
      {hole ? (
        <>
          <div className="tour-hole" data-testid="tour-hole" style={{ ...hole, transition: motion }} />
          {/* four panes around the hole take the taps the dimmed screen should not get */}
          <div className="tour-block" style={{ top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }} />
          <div className="tour-block" style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} />
          <div className="tour-block" style={{ top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height }} />
          <div className="tour-block" style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }} />
          {!step.open && <div className="tour-block" style={hole} />}
        </>
      ) : (
        <div className="tour-block tour-dim" />
      )}
      <div
        className={'tour-card' + (hole ? '' : ' tour-center') + (last && !tutorial ? ' tour-wide' : '')}
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-t"
        aria-describedby="tour-b"
        data-side={hole ? pos.side : 'center'}
        style={{ ...(hole ? { top: pos.top, left: pos.left, transition: motion } : null), visibility: settling ? 'hidden' : undefined }}
      >
        {hole && pos.arrow != null && <span className={'tour-arrow ' + pos.side} aria-hidden="true" style={{ left: pos.arrow }} />}
        <div className="tour-top">{counter}{skip}</div>
        <h2 id="tour-t">{title}</h2>
        <p id="tour-b">
          {body}
          {what && <span className="tour-sr"> {t('tour.pointing', { name: what })}</span>}
        </p>
        {last && !tutorial && (
          <div className="tour-list" role="group" aria-label={t('tour.tutorials')}>
            {TUTORIALS.map((f) => (
              <button key={f} type="button" className="tour-tut" onClick={() => runTutorial(f)}>
                <span className="tour-tut-m">
                  <span className="tour-tut-t">{t(`tour.flow.${f}` as MessageKey)}</span>
                  <span className="tour-tut-s">{t(`tour.flow.${f}Sub` as MessageKey)}</span>
                </span>
                <Icon name="chevronRight" />
              </button>
            ))}
          </div>
        )}
        <div className="tour-acts">
          {i > 0 && <button type="button" className="btn sm" onClick={() => go(-1)}>{t('common.back')}</button>}
          <button type="button" className="btn sm primary" onClick={() => go(1)}>
            {last ? (tutorial ? t('common.done') : t('tour.letsGo')) : t('tour.next')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Tour() {
  const st = useTour()
  if (!st) return null
  if (st.kind === 'run') return <Run key={'run-' + st.flow + (st.at ?? '')} flow={st.flow} at={st.at} />
  return <Offer />
}
