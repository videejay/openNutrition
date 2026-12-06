'use client'
// Text size and Motion (Settings, Look) for every screen, the sign-in ones too. The script in
// <head> already set the size before the first paint; this installs the rest (the matchMedia
// answer for Motion "Less") once the bundle runs.
import { useEffect } from 'react'
import { applyDisplay, readDisplay, stopIosFocusZoom } from '@/lib/client/display'

if (typeof window !== 'undefined') {
  applyDisplay(readDisplay())
  stopIosFocusZoom()
}

export function DisplayBoot() {
  useEffect(() => {
    // the phone's text size may have changed while the app was in the background
    const again = () => {
      if (document.visibilityState === 'visible') applyDisplay(readDisplay())
    }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [])
  return null
}
