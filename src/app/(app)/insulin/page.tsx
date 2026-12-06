'use client'
// The insulin log: every dose a day at a time, and its export (Settings, Insulin switches it on).
import { useApp } from '@/components/AppProvider'
import { InsulinHistory } from '@/components/Insulin'
import { Header } from '@/components/ui'

export default function InsulinPage() {
  const { t } = useApp()
  return (
    <>
      <Header title={t('insulin.title')} back={{ label: t('tab.supplements'), to: '/supplements' }} />
      <InsulinHistory />
    </>
  )
}
