'use client'
// Settings root: the account card and one row per page, each showing its current value so
// most questions are answered without opening anything.
import Link from 'next/link'
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Header, Row, Section } from '@/components/ui'
import { LOCALES } from '@/i18n'
import { pendingOps } from '@/lib/client/outbox'
import { api, useApi } from '@/lib/client/api'
import type { Targets } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import { SettingsLink } from './sections'
import { searchSettings } from './search'
import { remindersOn } from './personal'
import { accentId } from '@/lib/accent'
import { IphoneSection } from './IphoneSection'
import { IS_LOCAL } from '@/lib/client/local'
import { ringColor, userRings } from '@/lib/client/rings'
import { countryName, offCountryTag } from '@/lib/off-countries'
import { intlLocale } from '@/i18n/locales'

export default function SettingsPage() {
  const { t, user } = useApp()
  const targets = useApi<{ current: Targets | null }>('/api/v1/me/targets')
  const ai = useApi<{ enabled: boolean }>('/api/v1/ai/status')
  const og = useApi<{ linked: boolean }>('/api/v1/integration/opengym')
  const server = useApi<{ login: boolean }>('/api/v1/auth/config')
  const cur = targets.data?.current
  async function signOut() {
    const waiting = pendingOps().length
    if (waiting && !window.confirm(t('sync.logoutPending', { n: waiting }))) return
    await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {})
    // the next person on this phone must not see this account's days offline
    try {
      const reg = await navigator.serviceWorker?.getRegistration()
      reg?.active?.postMessage({ type: 'forget' })
      for (const k of await caches.keys()) if (k.endsWith('-api')) await caches.delete(k)
    } catch {
      // no worker or no cache API: nothing cached to forget
    }
    // a full load: nothing of this account stays in memory, and no late request can send the
    // next sign-in back to this page
    window.location.replace('/login')
  }
  const [q, setQ] = useState('')
  const hits = searchSettings(q, t, { local: IS_LOCAL, admin: user.role === 'admin' })
  const searching = q.trim().length > 0
  return (
    <>
      <Header title={t('settings.title')} back={{ label: t('tab.today'), to: '/' }} />
      <div className="fb-search mb-4" role="search">
        <span className="fb-search-i"><Icon name="magnifier" /></span>
        <input className="field" type="search" inputMode="search" enterKeyHint="search" autoCapitalize="off" placeholder={t('settings.search')} aria-label={t('settings.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="fb-clear" onClick={() => setQ('')} aria-label={t('common.clear')}>
            <Icon name="xmark" />
          </button>
        )}
      </div>
      {searching && (
        <Section>
          {hits.map((h) => (
            <Row key={h.href + h.key} title={t(h.key)} subtitle={h.page ? t(h.page) : undefined} chevron href={h.href} />
          ))}
          {hits.length === 0 && <p className="p-4 muted text-center">{t('settings.searchNone', { q: q.trim() })}</p>}
        </Section>
      )}
      {!searching && <SettingsRoot cur={cur} ai={ai.data} og={og.data} login={server.data?.login !== false} signOut={signOut} />}
    </>
  )
}

function SettingsRoot({ cur, ai, og, login, signOut }: { cur: Targets | null | undefined; ai: { enabled: boolean } | undefined; og: { linked: boolean } | undefined; login: boolean; signOut: () => void }) {
  const { t, fmt, user } = useApp()
  return (
    <>
      <Link href="/settings/account" className="acct press">
        <span className="acct-av" aria-hidden="true">{user.displayName.trim().charAt(0).toUpperCase() || '?'}</span>
        <span className="lrow-m">
          <span className="acct-n">{user.displayName}</span>
          <span className="lrow-s">{IS_LOCAL ? t('local.onThisPhone') : user.email}</span>
        </span>
        <span className="lrow-c"><Icon name="chevronRight" /></span>
      </Link>

      <Section>
        <SettingsLink id="targets" value={cur?.energy !== undefined ? fmt.energy(cur.energy) : t('settings.notSet')} />
        <SettingsLink id="rings" value={<RingDots />} />
        <SettingsLink id="drinks" value={cur?.water ? fmt.litres(cur.water) : t('settings.notSet')} />
        <SettingsLink id="meals" value={String(user.settings.mealSlots.length)} />
        <Row icon="pill" tint="var(--green)" title={t('tab.supplements')} chevron href="/supplements" />
        <SettingsLink id="insulin" value={user.settings.insulin?.enabled ? t('settings.on') : t('settings.off')} />
      </Section>
      <Section>
        <SettingsLink id="notifications" value={remindersOn(user.settings) ? t('notif.count', { n: remindersOn(user.settings) }) : t('notif.none')} />
      </Section>
      <Section>
        <SettingsLink id="general" value={`${LOCALES.find((l) => l.id === user.locale)?.name ?? user.locale} · ${user.energyUnit === 'kj' ? 'kJ' : 'kcal'}`} />
        <SettingsLink id="look" value={`${t(`settings.theme.${user.theme}` as MessageKey)} · ${t(`accent.${accentId(user.settings.accent)}` as MessageKey)}`} />
        <SettingsLink id="photos" value={ai ? (ai.enabled ? t('settings.on') : t('settings.off')) : undefined} />
        <SettingsLink id="off" value={offCountryTag(user.settings.offCountry) ? countryName(user.settings.offCountry!, intlLocale(user.locale)) : undefined} />
      </Section>
      <IphoneSection />
      <Section>
        <SettingsLink id="data" value={og?.linked ? 'openGym' : undefined} />
        <SettingsLink id="import" subtitle="MyFitnessPal · Cronometer · Lose It!" />
        <Row icon="sparkles" tint="var(--pink, #ff375f)" title={t('settings.rerunSetup')} chevron href="/welcome?from=settings" />
        <Row icon="info" tint="var(--grey)" title={t('settings.about')} chevron href="/about" />
        {user.role === 'admin' && !IS_LOCAL && <Row icon="checkCircle" tint="var(--orange)" title={t('settings.moderation')} chevron href="/admin" />}
      </Section>
      {login && (
        <Section>
          <Row title={<span className="text-[var(--red-t)]">{t('auth.signOut')}</span>} onClick={signOut} />
        </Section>
      )}
      <p className="text-center small dim mb-6">openNutrition · {t('settings.version', { v: process.env.NEXT_PUBLIC_APP_VERSION ?? '0.1.0' })}</p>
    </>
  )
}

function RingDots() {
  const { user } = useApp()
  return (
    <span className="inline-flex gap-1 align-middle">
      {userRings(user).map((r) => (
        <i key={r.metric} className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: ringColor(r.color) }} />
      ))}
    </span>
  )
}
