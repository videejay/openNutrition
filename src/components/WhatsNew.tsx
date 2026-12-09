'use client'
// Once per release: what is new, with a way straight to it. Gone for good after "Got it".
import Link from 'next/link'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { api } from '@/lib/client/api'
import { localISO, addDays } from '@/lib/client/format'
import type { User } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'

export const NEWS_ID = '2026-12-07'
const ITEMS: { icon: string; tint?: string; key: MessageKey; href: string }[] = [
  { icon: 'calendar', tint: 'var(--green)', key: 'news.mealPlan', href: '/settings/plan' },
  { icon: 'chartLine', tint: 'var(--teal)', key: 'news.statsCustom', href: '/settings/stats' },
  { icon: 'sparkles', tint: 'var(--purple)', key: 'news.pasteAi', href: '/add' },
  // no tint: this tile wears the accent itself
  { icon: 'copy', key: 'news.copyDay', href: '/' },
]

export function WhatsNew() {
  const { t, user, setUser } = useApp()
  // a new account gets "Getting started" first; the news waits until that is done
  if (user.settings.seenNews === NEWS_ID || !user.settings.gettingStartedDone) return null
  async function done() {
    try {
      const r = await api<{ user: User }>('/api/v1/me', { method: 'PATCH', body: { settings: { seenNews: NEWS_ID } } })
      setUser(r.user)
    } catch {
      // offline: it simply shows again next time
    }
  }
  return (
    <section className="card" aria-labelledby="news-h">
      <div className="row-between mb-1">
        <h2 id="news-h" className="h-ic !m-0"><Icon name="star" />{t('news.title')}</h2>
        <button className="iconbtn" aria-label={t('common.close')} onClick={() => void done()}><Icon name="xmark" /></button>
      </div>
      <div className="sect-b">
        {ITEMS.map((i) => (
          <Link key={i.key} href={i.href === 'tomorrow' ? `/?date=${addDays(localISO(), 1)}` : i.href} className="lrow tap">
            <span className="lrow-i" style={i.tint ? ({ '--tint': i.tint } as React.CSSProperties) : undefined}><Icon name={i.icon} /></span>
            <span className="lrow-m"><span className="lrow-t">{t(i.key)}</span><span className="lrow-s">{t(`${i.key}Sub` as MessageKey)}</span></span>
            <span className="lrow-c"><Icon name="chevronRight" /></span>
          </Link>
        ))}
      </div>
      <button className="btn tinted sm mt-3" onClick={() => void done()}>{t('news.ok')}</button>
    </section>
  )
}
