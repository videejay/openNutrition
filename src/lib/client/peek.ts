// The little motion hints: a control that can be swiped moves by itself once, for about a second,
// so the gesture is seen rather than read about (openGym's set rows "peek" the same way). The
// rows' own peek lives in the swipe gesture (swipeRow.ts); this is the one for whole cards, the
// Today overview that swipes to the day before. Nothing moves when the phone or the app asks for
// less motion.
import { reducedMotion } from './display'
import { lineDir } from './swipeRow'

/**
 * Slides `el` a little toward the end of the line (where the day before comes from) and springs
 * it back. True when it played. While it plays the element carries data-nudging (the e2e reads it).
 */
export function nudgeSideways(el: HTMLElement | null, px = 26): boolean {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return false
  const x = px * lineDir()
  el.dataset.nudging = '1'
  const a = el.animate(
    [
      { transform: 'translateX(0)', opacity: 1 },
      { transform: `translateX(${x}px)`, opacity: 0.82, offset: 0.38 },
      { transform: `translateX(${-x * 0.18}px)`, opacity: 1, offset: 0.72 },
      { transform: 'translateX(0)', opacity: 1 },
    ],
    { duration: 1000, easing: 'cubic-bezier(.32,.72,0,1)' },
  )
  const end = () => delete el.dataset.nudging
  a.onfinish = end
  a.oncancel = end
  return true
}
