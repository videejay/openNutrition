'use client'
// Live camera barcode scanner. In the iPhone app it opens the phone's own scanner (ML Kit,
// lib/client/nativeScan.ts); in a browser it uses BarcodeDetector where it exists (Chrome on
// Android, Safari 17+) and ZXing everywhere else. The camera is requested only while this
// component is mounted and is released on unmount. Errors are shown in place; the parent
// always offers manual entry as well.
import { useEffect, useRef, useState } from 'react'
import { useApp } from './AppProvider'
import Icon from './Icon'
import type { BarcodeFormat } from '@/lib/barcode'
import { haptic } from '@/lib/client/haptics'
import { useHasPlugin } from '@/lib/client/native'
import { scanCancelled, scanNative } from '@/lib/client/nativeScan'

type ScanError = 'denied' | 'unavailable' | 'insecure'

interface DetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string; format: string }[]>
}

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** `rearm` changes when the user asks to scan again; until then a code that was already reported is ignored. */
export function BarcodeScanner(props: { onDetected: (code: string, format: BarcodeFormat) => void; paused: boolean; rearm?: number }) {
  const native = useHasPlugin('BarcodeScanner')
  return native ? <NativeScanner {...props} /> : <WebScanner {...props} />
}

/** The iPhone app: the native scanner opens by itself, and again after "Scan another" (`rearm`). */
function NativeScanner({ onDetected, paused, rearm = 0 }: { onDetected: (code: string, format: BarcodeFormat) => void; paused: boolean; rearm?: number }) {
  const { t } = useApp()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const cb = useRef(onDetected)
  const pausedRef = useRef(paused)
  useEffect(() => {
    cb.current = onDetected
    pausedRef.current = paused
  }, [onDetected, paused])
  const open = useRef(async () => {
    if (pausedRef.current) return
    setBusy(true)
    setError(false)
    try {
      const found = await scanNative()
      if (found && !pausedRef.current) {
        haptic(30)
        cb.current(found.code, found.format)
      }
    } catch (e) {
      if (!scanCancelled(e)) setError(true)
    } finally {
      setBusy(false)
    }
  })
  useEffect(() => {
    void open.current()
  }, [rearm])
  return (
    <div className="card flex flex-col items-center gap-3 text-center mb-3">
      <span className="text-[2.125rem] dim"><Icon name="camera" /></span>
      {error && <p>{t('scan.deniedApp')}</p>}
      <button className="btn tinted sm" disabled={busy || paused} onClick={() => void open.current()}>
        {t('scan.start')}
      </button>
    </div>
  )
}

function WebScanner({ onDetected, paused, rearm = 0 }: { onDetected: (code: string, format: BarcodeFormat) => void; paused: boolean; rearm?: number }) {
  const { t } = useApp()
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<ScanError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const pausedRef = useRef(paused)
  const cb = useRef(onDetected)
  const last = useRef('')
  useEffect(() => {
    last.current = ''
  }, [rearm])
  useEffect(() => {
    pausedRef.current = paused
    cb.current = onDetected
  }, [paused, onDetected])

  useEffect(() => {
    let stream: MediaStream | null = null
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let zxingStop: (() => void) | null = null
    const emit = (code: string, format: string) => {
      // the same code is seen many times a second while the camera rests on it: report it
      // once, and not while paused; it becomes reportable again only after `rearm` changes
      if (pausedRef.current || code === last.current) return
      last.current = code
      haptic(30)
      cb.current(code, (NATIVE_FORMATS.includes(format) ? format : 'unknown') as BarcodeFormat)
    }

    ;(async () => {
      if (!window.isSecureContext) return setError('insecure')
      if (!navigator.mediaDevices?.getUserMedia) return setError('unavailable')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      } catch (e) {
        const name = (e as DOMException).name
        return setError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      }
      if (stopped || !video.current) return stream.getTracks().forEach((tr) => tr.stop())
      const v = video.current
      v.srcObject = stream
      await v.play().catch(() => {})

      const Native = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): DetectorLike; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector
      const supported = Native?.getSupportedFormats ? await Native.getSupportedFormats().catch(() => []) : []
      if (Native && NATIVE_FORMATS.some((f) => supported.includes(f))) {
        const detector = new Native({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) })
        const tick = async () => {
          if (stopped) return
          if (v.readyState >= 2) {
            try {
              const found = await detector.detect(v)
              if (found[0]) emit(found[0].rawValue, found[0].format)
            } catch {
              /* a frame that cannot be read; try the next one */
            }
          }
          timer = setTimeout(tick, 120)
        }
        void tick()
        return
      }
      const { BrowserMultiFormatReader } = await import('@zxing/browser')
      const { BarcodeFormat: F, DecodeHintType } = await import('@zxing/library')
      const hints = new Map()
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E])
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 })
      const names: Record<number, string> = { [F.EAN_13]: 'ean_13', [F.EAN_8]: 'ean_8', [F.UPC_A]: 'upc_a', [F.UPC_E]: 'upc_e' }
      if (stopped) return
      const controls = await reader.decodeFromStream(stream, v, (result) => {
        if (result) emit(result.getText(), names[result.getBarcodeFormat()] ?? 'unknown')
      })
      zxingStop = () => controls.stop()
      if (stopped) zxingStop()
    })()

    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      zxingStop?.()
      stream?.getTracks().forEach((tr) => tr.stop())
    }
  }, [attempt])

  if (error) {
    const msg = error === 'denied' ? t('scan.denied') : error === 'insecure' ? t('scan.insecure') : t('scan.unavailable')
    return (
      <div className="card flex flex-col items-center gap-3 text-center">
        <span className="text-[2.125rem] dim"><Icon name="camera" /></span>
        <p>{msg}</p>
        {error === 'denied' && (
          <button className="btn tinted sm" onClick={() => { setError(null); setAttempt((a) => a + 1) }}>
            {t('common.retry')}
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="relative overflow-hidden rounded-[var(--r-card)] bg-black mb-3" style={{ aspectRatio: '4 / 3' }}>
      <video ref={video} className="w-full h-full object-cover" playsInline muted aria-label={t('scan.title')} />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-[78%] h-[38%] rounded-2xl" style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,.45)', border: '2px solid var(--acc)' }} />
      </div>
      <p className="absolute bottom-2 inset-x-0 text-center text-[0.8125rem] text-white/80">{t('scan.hold')}</p>
    </div>
  )
}
