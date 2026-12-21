'use client'
// The on-phone app, while its database starts: on the very first start the food catalogue is
// unpacked, which takes a few seconds, and a blank skeleton alone would look stuck.
import { useEffect, useState } from 'react'
import { useT } from '@/i18n/client'
import { pickLocale } from '@/i18n/locales'
import { hideBoot, holdBoot } from '@/lib/client/boot'

export function LocalBoot() {
  const [step, setStep] = useState('opening')
  useEffect(() => {
    let off = () => {}
    let gone = false
    void import('@local/client').then((m) => {
      if (gone) return
      m.warmUp()
      setStep(m.bootState().step)
      off = m.onBoot(setStep)
    })
    return () => {
      gone = true
      off()
    }
  }, [])
  const t = useT(pickLocale(typeof navigator === 'undefined' ? null : navigator.language))
  const text = step === 'error' ? t('local.boot.failed') : step === 'catalogue' ? t('local.boot.catalogue') : t('local.boot.opening')
  // the first start can take a while: the boot screen stays and says what is happening
  useEffect(() => {
    if (step === 'error') hideBoot(true)
    else holdBoot(text)
  }, [step, text])
  return <p className="text-center small muted" style={{ marginTop: 20 }} role="status">{text}</p>
}
