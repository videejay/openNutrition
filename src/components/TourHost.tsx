'use client'
// Where the app tour lives in the main bundle: a few lines. The overlay itself (Tour.tsx, with
// its stylesheet) is its own chunk, fetched only when the tour or its question opens. Once after
// the first setup (lib/client/tour.ts markSetupDone), Today asks whether a tour is wanted.
import { lazy, Suspense, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { openTour, readTour, shouldOffer, tourState, useTour } from '@/lib/client/tour'

const Tour = lazy(() => import('./Tour'))

export function TourHost() {
  const st = useTour()
  const path = usePathname()
  useEffect(() => {
    if (path !== '/' || tourState() || !shouldOffer(readTour())) return
    // Today first, then the question: a card over a blank screen says nothing
    const id = setTimeout(() => {
      if (!tourState() && shouldOffer(readTour())) openTour({ kind: 'offer' })
    }, 800)
    return () => clearTimeout(id)
  }, [path])
  if (!st) return null
  return (
    <Suspense fallback={null}>
      <Tour />
    </Suspense>
  )
}
