'use client'
// openGym's SwipeRow (frontend/src/components/SwipeRow.jsx): a row you swipe toward the start
// of the line to delete and toward the end to copy. Two panes sit behind the row, each growing
// with the swipe and holding a real button; at rest they are zero wide and inert.
import { useEffect, useRef, type ReactNode } from 'react'
import { useSwipeRow } from '@/lib/client/swipeRow'
import { markPeeked, peekDue, tourOpen, useTour } from '@/lib/client/tour'
import Icon from './Icon'

// The kinds whose peek has been claimed by a row in this page load (the one row that plays it).
const claimed = new Set<string>()

/**
 * The two sides default to delete (red, trash) and copy (accent); `deleteIcon`/`copyIcon` and the
 * tones let a list use them for other pairs, e.g. "favourite" and "log again", or "remove" and "take".
 */
export function SwipeRow({
  children,
  onDelete,
  onCopy,
  deleteLabel,
  copyLabel,
  closeKey,
  className,
  deleteIcon = 'trash',
  copyIcon = 'copy',
  deleteTone,
  copyTone,
  peek,
}: {
  children: ReactNode
  onDelete?: () => void
  onCopy?: () => void
  deleteLabel?: string
  copyLabel?: string
  closeKey?: unknown
  className?: string
  deleteIcon?: string
  copyIcon?: string
  deleteTone?: 'yellow' | 'orange' | 'blue'
  copyTone?: 'yellow' | 'orange' | 'blue'
  /** One row of a list (the first) names a kind ('entry', 'food', 'supp'): the first time such a
   *  row is on screen it slides a little each way and springs back, showing the swipe's colours
   *  underneath, so the gesture is seen. Once per kind per device (localStorage), never while the
   *  tour is up, never with reduced motion. */
  peek?: string
}) {
  const canCopy = typeof onCopy === 'function'
  const canDelete = typeof onDelete === 'function'
  const sw = useSwipeRow({ canCopy, canDelete, onCommit: (kind) => (kind === 'delete' ? onDelete?.() : onCopy?.()), closeKey })
  const { outerRef, frontRef, delRef, cpRef, openSide, pressDelete, pressCopy, handlers } = sw
  const shut = (side: 'delete' | 'copy') => openSide !== side
  const tourUp = useTour() !== null
  const playRef = useRef(sw.peek)
  useEffect(() => {
    playRef.current = sw.peek
  })
  useEffect(() => {
    const el = outerRef.current
    if (!peek || tourUp || !el || claimed.has(peek) || !peekDue(peek) || typeof IntersectionObserver === 'undefined') return
    let tm: ReturnType<typeof setTimeout> | undefined
    // well on screen for a moment first: a peek half under the tab bar or mid-scroll is missed
    const io = new IntersectionObserver(
      ([e]) => {
        clearTimeout(tm)
        if (!e.isIntersecting) return
        tm = setTimeout(() => {
          if (tourOpen() || claimed.has(peek) || !peekDue(peek)) return
          if (playRef.current()) {
            claimed.add(peek)
            markPeeked(peek)
          }
        }, 900)
      },
      { threshold: 0.9, rootMargin: '0px 0px -90px 0px' },
    )
    io.observe(el)
    return () => {
      clearTimeout(tm)
      io.disconnect()
    }
  }, [peek, tourUp, outerRef])
  return (
    <div ref={outerRef} className={'swrow' + (className ? ' ' + className : '')} onPointerDown={handlers.onPointerDown} onPointerMove={handlers.onPointerMove} onPointerUp={handlers.onPointerUp} onPointerCancel={handlers.onPointerCancel}>
      {canCopy && (
        <div ref={cpRef} className={'swpane cp' + (copyTone ? ' t-' + copyTone : '')} aria-hidden={shut('copy') || undefined} inert={shut('copy') || undefined}>
          <button type="button" tabIndex={shut('copy') ? -1 : 0} onClick={pressCopy}>
            <span className="lab"><Icon name={copyIcon} /><b>{copyLabel}</b></span>
          </button>
        </div>
      )}
      {canDelete && (
        <div ref={delRef} className={'swpane del' + (deleteTone ? ' t-' + deleteTone : '')} aria-hidden={shut('delete') || undefined} inert={shut('delete') || undefined}>
          <button type="button" tabIndex={shut('delete') ? -1 : 0} onClick={pressDelete}>
            <span className="lab"><Icon name={deleteIcon} /><b>{deleteLabel}</b></span>
          </button>
        </div>
      )}
      <div ref={frontRef} className="swfront">{children}</div>
    </div>
  )
}
