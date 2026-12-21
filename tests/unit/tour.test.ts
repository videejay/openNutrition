import { describe, expect, it } from 'vitest'
import en from '@/i18n/en'
import {
  FLOWS, TOUR, TUTORIALS, aboveBar, anchorsOf, indexOfStep, markOffered, markPeeked, markSetupDone, markTourDone, markTutorialDone, noteStep,
  peekDue, placeCard, readTour, shouldOffer, stepFrom, tutorialDone, unionRect, visiblePart,
} from '@/lib/client/tour'

/** A localStorage stand-in. */
const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('app tour: the stops', () => {
  it('the tour has 8 to 12 stops and every flow ends on a card in the middle', () => {
    expect(TOUR.length).toBeGreaterThanOrEqual(8)
    expect(TOUR.length).toBeLessThanOrEqual(12)
    for (const steps of Object.values(FLOWS)) {
      expect(steps.at(-1)!.anchor).toBeNull()
      expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length)
    }
  })
  it('every stop and tutorial has its words in English', () => {
    const keys = en as Record<string, string>
    for (const steps of Object.values(FLOWS))
      for (const s of steps) {
        expect(keys[`tour.${s.id}.t`], s.id).toBeTruthy()
        expect(keys[`tour.${s.id}.b`], s.id).toBeTruthy()
      }
    for (const f of ['tour', ...TUTORIALS]) {
      expect(keys[`tour.flow.${f}`]).toBeTruthy()
      expect(keys[`tour.flow.${f}Sub`]).toBeTruthy()
    }
  })
  it('a stop that goes back somewhere names a stop of its own flow', () => {
    for (const steps of Object.values(FLOWS)) for (const s of steps) if (s.back) expect(steps.some((x) => x.id === s.back)).toBe(true)
  })
  it('the meal tutorial never logs by itself: its Log stop is the user\'s own tap', () => {
    const log = FLOWS.meal.find((s) => s.anchor === 'food-log')!
    expect(log.open).toBe(true)
    expect(log.until!({ path: '/add', sheets: 1, has: () => true })).toBe(false)
    expect(log.until!({ path: '/add', sheets: 0, has: () => false })).toBe(true)
  })
  it('walks forward and back, and stops at either end', () => {
    expect(stepFrom(TOUR, 0, 1)).toBe(1)
    expect(stepFrom(TOUR, 0, -1)).toBe(-1)
    expect(stepFrom(TOUR, TOUR.length - 1, 1)).toBe(-1)
    expect(indexOfStep(TOUR, 'stats')).toBe(TOUR.findIndex((s) => s.id === 'stats'))
    expect(indexOfStep(TOUR, 'gone')).toBe(0)
    expect(indexOfStep(TOUR, null)).toBe(0)
  })
  it('a stop can point at several elements, and the spotlight covers them all', () => {
    expect(anchorsOf({ id: 'x', anchor: ['a', 'b'] })).toEqual(['a', 'b'])
    expect(anchorsOf({ id: 'x', anchor: 'a' })).toEqual(['a'])
    expect(anchorsOf({ id: 'x', anchor: null })).toEqual([])
    expect(unionRect([{ top: 10, left: 20, width: 100, height: 30 }, { top: 50, left: 10, width: 50, height: 10 }])).toEqual({ top: 10, left: 10, width: 110, height: 50 })
    expect(unionRect([])).toBeNull()
  })
})

describe('app tour: placing the card', () => {
  const vp = { vw: 390, vh: 844, top: 47, bottom: 34 }
  it('goes under the spotlight when it fits, else over it, never off screen', () => {
    const card = { w: 340, h: 200 }
    const under = placeCard({ top: 100, left: 20, width: 350, height: 100 }, card, vp)
    expect(under.side).toBe('below')
    expect(under.top).toBe(212)
    const over = placeCard({ top: 600, left: 20, width: 350, height: 100 }, card, vp)
    expect(over.side).toBe('above')
    expect(over.top + card.h).toBeLessThanOrEqual(600)
    // a hole filling the screen: the card stays inside the insets
    const tall = placeCard({ top: 60, left: 0, width: 390, height: 700 }, card, vp)
    expect(tall.top).toBeGreaterThanOrEqual(vp.top + 16)
    expect(tall.top + card.h).toBeLessThanOrEqual(vp.vh - vp.bottom - 16)
    expect(tall.arrow).toBeNull()
    // a hole at the screen's edge: the card is clamped, its arrow still points at the hole
    const edge = placeCard({ top: 700, left: 340, width: 40, height: 40 }, card, vp)
    expect(edge.left).toBe(390 - 16 - 340)
    expect(edge.arrow).toBeGreaterThan(card.w / 2)
  })
  it('no hole: in the middle', () => {
    const c = placeCard(null, { w: 300, h: 200 }, vp)
    expect(c.side).toBe('center')
    expect(c.left).toBe(45)
  })
  it('only points at what shows: a sliver is nothing, the tab bar hides what is under it', () => {
    const band = { top: 47, bottom: 810, vw: 390 }
    expect(visiblePart({ top: 100, left: 0, width: 100, height: 50 }, band)).toEqual({ top: 100, left: 0, width: 100, height: 50 })
    expect(visiblePart({ top: 800, left: 0, width: 100, height: 50 }, band)).toBeNull()
    expect(visiblePart({ top: 0, left: 0, width: 0, height: 50 }, band)).toBeNull()
    expect(aboveBar(band, 760)).toEqual({ ...band, bottom: 760 })
    expect(aboveBar(band, null)).toBe(band)
  })
})

describe('app tour: the record on this device', () => {
  it('is offered once after the first setup, and never again whatever the answer', () => {
    const s = mem()
    expect(shouldOffer(readTour(s))).toBe(false)
    markSetupDone(s)
    expect(shouldOffer(readTour(s))).toBe(true)
    markOffered(s)
    expect(shouldOffer(readTour(s))).toBe(false)
    markSetupDone(s)
    expect(shouldOffer(readTour(s))).toBe(false)
  })
  it('a tour seen or skipped is done; a tutorial seen is ticked off', () => {
    const s = mem()
    markSetupDone(s)
    noteStep('week', s)
    expect(readTour(s).at).toBe('week')
    markTourDone(s)
    const r = readTour(s)
    expect(r.done).toBeGreaterThan(0)
    expect(r.at).toBeNull()
    expect(shouldOffer(r)).toBe(false)
    expect(tutorialDone('meal', r)).toBe(false)
    markTutorialDone('meal', s)
    markTutorialDone('recipe', s)
    expect(tutorialDone('meal', readTour(s))).toBe(true)
    expect(tutorialDone('recipe', readTour(s))).toBe(true)
    expect(tutorialDone('supps', readTour(s))).toBe(false)
  })
  it('survives junk and a missing storage', () => {
    const s = mem()
    s.setItem('on-tour', '{nope')
    expect(readTour(s)).toEqual({})
    s.setItem('on-tour', '42')
    expect(readTour(s)).toEqual({})
    expect(readTour(null)).toEqual({})
    expect(peekDue('entry', null)).toBe(false)
  })
  it('each motion hint plays once per kind', () => {
    const s = mem()
    expect(peekDue('entry', s)).toBe(true)
    markPeeked('entry', s)
    expect(peekDue('entry', s)).toBe(false)
    expect(peekDue('food', s)).toBe(true)
    expect([...s.m.keys()]).toEqual(['on-peek:entry'])
  })
})
