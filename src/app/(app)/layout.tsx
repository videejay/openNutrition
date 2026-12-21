import { Suspense } from 'react'
import { AppProvider } from '@/components/AppProvider'
import { TabBar } from '@/components/TabBar'
import { Toaster } from '@/components/ui'
import { OfflineBanner } from '@/components/OfflineBanner'
import { OnboardGate } from '@/components/OnboardGate'
import { PullRefresh } from '@/components/PullRefresh'
import { DocTitle } from '@/components/DocTitle'
import { PageStack } from '@/components/PageStack'
import { TourHost } from '@/components/TourHost'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <Suspense>
        <OfflineBanner />
        <OnboardGate>
          <PullRefresh />
          <PageStack>{children}</PageStack>
          <TabBar />
          <TourHost />
        </OnboardGate>
        <Toaster />
        <DocTitle />
      </Suspense>
    </AppProvider>
  )
}
