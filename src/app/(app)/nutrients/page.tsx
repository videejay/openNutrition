'use client'
// Vitamins and minerals: your average over a week or a month against the reference for someone of
// your sex and age. Where most of your food does not say, we say "not enough data", not "low".
import Link from 'next/link'
import { Fragment, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Bar, ErrorBox, Header, NumberInput, Section, Segmented, Skeleton, errorText, toast } from '@/components/ui'
import { api, useApi } from '@/lib/client/api'
import type { User } from '@/lib/client/types'
import { addDays, localISO } from '@/lib/client/format'
import type { MessageKey } from '@/i18n'
import type { NutrientCode } from '@/lib/nutrients/registry'

type Status = 'low' | 'close' | 'good' | 'high' | 'unknown'
interface Item {
  code: NutrientCode
  unit: string
  avg: number
  avgFood: number
  avgSupp: number
  reference: number
  standard: number
  own: boolean
  ul: number | null
  limit: boolean
  pct: number
  coverage: number
  status: Status
  sources: { name: string; share: number }[]
}

const ORDER: Status[] = ['low', 'high', 'close', 'good', 'unknown']
const COLOR: Record<Status, string> = { low: 'var(--orange)', close: 'var(--yellow)', good: 'var(--green)', high: 'var(--red)', unknown: 'var(--grey)' }

export default function NutrientsPage() {
  const { t, fmt } = useApp()
  const [range, setRange] = useState<'7' | '30'>('7')
  // today is not over yet, so the average stops at yesterday
  const to = addDays(localISO(), -1)
  const from = addDays(to, -(Number(range) - 1))
  const r = useApi<{ days: number; items: Item[] }>(`/api/v1/analytics/nutrients?from=${from}&to=${to}`)
  const [open, setOpen] = useState<string | null>(null)
  const groups = ORDER.map((s) => ({ s, items: (r.data?.items ?? []).filter((i) => i.status === s) })).filter((g) => g.items.length)
  const amount = (v: number, unit: string) => `${fmt.num(v, v < 10 ? 1 : 0)} ${unit === 'µg' ? 'µg' : unit}`

  return (
    <>
      <Header title={t('nutr.title')} back={{ label: t('tab.insights'), to: '/stats' }} />
      <div className="seg-range mb-3">
        <Segmented value={range} onChange={setRange} options={[{ value: '7', label: t('nutr.week') }, { value: '30', label: t('nutr.month') }]} />
      </div>
      {r.error && <ErrorBox error={r.error} onRetry={r.reload} t={t} />}
      {!r.data && !r.error && <><Skeleton h={80} /><Skeleton h={200} /></>}
      {r.data && r.data.days === 0 && <p className="muted small px-1">{t('nutr.noDays')}</p>}
      {r.data && r.data.days > 0 && (
        <>
          <p className="small muted px-1 mb-3">{t('nutr.intro', { n: r.data.days })}</p>
          {groups.map((g) => (
            <Section key={g.s} title={t(`nutr.status.${g.s}` as MessageKey)} footer={g.s === 'unknown' ? t('nutr.unknownFoot') : undefined}>
              {g.items.map((i) => (
                <Fragment key={i.code}>
                <button className="lrow tap nutr-row" aria-expanded={open === i.code} onClick={() => setOpen(open === i.code ? null : i.code)}>
                  <span className="lrow-m">
                    <span className="lrow-t">{t(`nutrient.${i.code}` as MessageKey)}</span>
                    {g.s !== 'unknown' ? (
                      <Bar value={i.avg} max={i.status === 'good' ? Math.max(i.reference, i.avg) : i.reference} color={COLOR[i.status]} label={t(`nutrient.${i.code}` as MessageKey)} />
                    ) : (
                      <span className="lrow-s">{t('nutr.coverage', { pct: Math.round(i.coverage * 100) })}</span>
                    )}
                    {open === i.code && (
                      <span className="lrow-s nutr-more">
                        {i.limit ? t('nutr.limit', { ref: amount(i.reference, i.unit) }) : t('nutr.ref', { ref: amount(i.reference, i.unit) })}
                        {i.own && ` (${t('nutr.ownShort')})`}
                        {i.ul !== null && ` · ${t('nutr.ul', { ul: amount(i.ul, i.unit) })}`}
                        {i.avgSupp > 0 && ` · ${t('nutr.fromSupp', { v: amount(i.avgSupp, i.unit) })}`}
                        {i.sources.length > 0 && <><br />{t('nutr.sources')}: {i.sources.map((s) => `${s.name} ${Math.round(s.share * 100)} %`).join(', ')}</>}
                      </span>
                    )}
                  </span>
                  <span className="lrow-v num">
                    {/* no food stated it: unknown, not zero (a "0 µg" read like you ate none) */}
                    {g.s === 'unknown' && i.coverage === 0 && i.avgSupp <= 0 ? <span className="dim">–</span> : amount(i.avg, i.unit)}
                    <span className="block small dim">{g.s === 'unknown' ? '' : `${i.pct} %`}</span>
                  </span>
                </button>
                {open === i.code && <OwnReference key={`${i.code}-${i.reference}`} item={i} amount={amount} onSaved={r.reload} />}
                {open === i.code && !i.limit && (g.s === 'low' || g.s === 'close' || g.s === 'unknown') && (
                  <Link href={`/nutrients/${i.code}`} className="lrow tap text-acc-ink">
                    <span className="lrow-m"><span className="lrow-t">{t('nutr.findSources', { name: t(`nutrient.${i.code}` as MessageKey) })}</span></span>
                    <span className="lrow-c"><Icon name="chevronRight" /></span>
                  </Link>
                )}
                </Fragment>
              ))}
            </Section>
          ))}
          <p className="small dim px-1 mt-2"><Icon name="info" /> {t('nutr.disclaimer')}</p>
        </>
      )}
    </>
  )
}

/** Your own number for one nutrient (from a doctor or a dietitian), or back to the reference. */
function OwnReference({ item, amount, onSaved }: { item: Item; amount: (v: number, unit: string) => string; onSaved: () => void }) {
  const { t, user, setUser } = useApp()
  const [v, setV] = useState<number | null>(item.own ? item.reference : null)
  async function save(value: number | null) {
    const next = { ...(user.settings.nutrientRefs ?? {}) }
    if (value) next[item.code] = value
    else delete next[item.code]
    try {
      const r = await api<{ user: User }>('/api/v1/me', { method: 'PATCH', body: { settings: { nutrientRefs: next } } })
      setUser(r.user)
      onSaved()
      toast(t('common.saved'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <div className="lrow">
      <span className="lrow-m">
        <span className="lrow-t">{item.limit ? t('nutr.ownLimit') : t('nutr.own')}</span>
        <span className="lrow-s">{t('nutr.ownHint', { ref: amount(item.standard, item.unit) })}</span>
      </span>
      <span className="flex items-center gap-2">
        <NumberInput className="field on2 !w-20 text-right" value={v} onChange={setV} placeholder={amount(item.standard, item.unit).split(' ')[0]} ariaLabel={item.limit ? t('nutr.ownLimit') : t('nutr.own')} />
        <span className="small dim">{item.unit}</span>
        {item.own && v === item.reference ? (
          <button className="btn sm" onClick={() => save(null)}>{t('nutr.ownReset')}</button>
        ) : (
          <button className="btn sm tinted" disabled={!v || v === item.reference} onClick={() => save(v)}>{t('common.save')}</button>
        )}
      </span>
    </div>
  )
}
