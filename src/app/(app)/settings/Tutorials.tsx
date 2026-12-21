'use client'
// Settings, Tutorials: the app tour and the short tutorials, each run again on the real screens
// (components/Tour.tsx). A tick marks the ones seen to their end on this device.
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Row, Section } from '@/components/ui'
import type { MessageKey } from '@/i18n'
import { TUTORIALS, readTour, startTour, tutorialDone, type Flow, type TourRecord } from '@/lib/client/tour'

const ICON: Record<Flow, [string, string]> = {
  tour: ['sparkles', 'var(--purple)'],
  meal: ['utensils', 'var(--orange)'],
  recipe: ['book', 'var(--indigo)'],
  supps: ['pill', 'var(--green)'],
}

export function TutorialsPage() {
  const { t } = useApp()
  // this device's record (the screen only renders once the account has loaded, in the browser)
  const [rec] = useState<TourRecord>(() => readTour())
  const row = (f: Flow) => {
    const seen = f === 'tour' ? !!rec.done : tutorialDone(f, rec)
    return (
      <Row
        key={f}
        icon={ICON[f][0]}
        tint={ICON[f][1]}
        title={t(`tour.flow.${f}` as MessageKey)}
        subtitle={t(`tour.flow.${f}Sub` as MessageKey)}
        value={seen ? <Icon name="checkCircle" label={t('tour.seen')} className="text-acc-ink" /> : undefined}
        chevron
        onClick={() => startTour(f)}
      />
    )
  }
  return (
    <>
      <Section>{row('tour')}</Section>
      <Section title={t('tour.tutorials')} footer={t('tour.tutorialsHint')}>
        {TUTORIALS.map(row)}
      </Section>
    </>
  )
}
