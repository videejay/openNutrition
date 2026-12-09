'use client'
// History from logged data only, laid out like openGym's Stats screen: stat tiles, the goal
// heatmap of the last twelve months, then curves drawn by openGym's line chart. Averages count
// logged days; incomplete days say so in the tooltip and the table.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useMemo, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { DataTable } from '@/components/charts'
import { Heatmap, type HeatDay } from '@/components/Heatmap'
import Icon from '@/components/Icon'
import { weightTrend } from '@/lib/client/weightTrend'
import { consecutiveDays, trendWeights } from '@/lib/expenditure'
import { SwipeRow } from '@/components/SwipeRow'
import { MeasurementsCard } from '@/components/MeasurementsCard'
import { PatternsCard } from '@/components/PatternsCard'
import { LineChart, type ChartPoint } from '@/components/LineChart'
import { DatePill, Empty, ErrorBox, Header, Segmented, SelectRow, Sheet, Skeleton, Stepper, toast, errorText } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addDays, localISO, relDay } from '@/lib/client/format'
import { ringColor, userRings, type RingMetric, type RingValues } from '@/lib/client/rings'
import type { User } from '@/lib/client/types'
import { lbToKg } from '@/lib/nutrients/units'
import type { NutrientCode, NutrientMap } from '@/lib/nutrients/registry'
import type { MessageKey } from '@/i18n'
import { intlLocale } from '@/i18n/locales'
import { STATS_RANGED, statsVisible, type StatsCard } from '@/lib/statsLayout'

interface DayRow {
  date: string
  logged: boolean
  entries: number
  meals: number
  food: NutrientMap
  supplements: NutrientMap
  partial: string[]
  incomplete: boolean
  targets: Record<string, number> | null
  water: number
}
interface Avg {
  period: string
  days: number
  loggedDays: number
  incompleteDays: number
  average: NutrientMap
}
interface History {
  days: DayRow[]
  weeks: Avg[]
  months: Avg[]
  consistency: { days: number; loggedDays: number; share: number; averageMealsPerLoggedDay: number; currentStreak: number; longestStreak: number; incompleteDays: number }
  supplements: { name: string; unit: string; byDate: Record<string, number> }[]
  bodyWeights: { date: string; weightKg: number }[]
  weightGoal: { kg: number; source: 'opengym' | 'manual' } | null
}

const RANGES = ['7', '30', '90', '365', 'all'] as const
const MICROS: NutrientCode[] = ['fibre', 'sugars', 'sodium', 'potassium', 'calcium', 'magnesium', 'iron', 'zinc', 'vitamin_c', 'vitamin_d', 'vitamin_b12', 'caffeine', 'saturated_fat']
const MACRO_FALLBACK: Record<string, string> = { protein: 'var(--protein)', carbohydrate: 'var(--carbs)', fat: 'var(--fat)' }
const ms = (iso: string) => Date.parse(iso + 'T12:00:00Z')

export default function StatsPage() {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const [range, setRange] = useState<(typeof RANGES)[number]>('30')
  const to = localISO()
  // "all" starts at the first entry or weigh-in; the server knows where that is
  const from = range === 'all' ? 'all' : addDays(to, -(Number(range) - 1))
  const long = range === 'all' || Number(range) > 90
  const h = useApi<History>(`/api/v1/analytics/history?from=${from}&to=${to}`)
  const year = useApi<{ days: (RingValues & { date: string; logged: boolean })[] }>(`/api/v1/analytics/rings?from=${addDays(to, -370)}&to=${to}`)
  const rings = userRings(user)
  const [heatMetric, setHeatMetric] = useState<RingMetric>(rings[0]?.metric ?? 'energy')
  const [micro, setMicro] = useState<NutrientCode>('fibre')
  const [drinkMetric, setDrinkMetric] = useState<'water' | 'alcohol' | 'caffeine'>('water')
  const [supp, setSupp] = useState(0)
  const data = h.data
  const locale = intlLocale(user.locale)
  const monthName = (m: number) => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m, 15)))
  const dayName = (i: number) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 9, 5 + i)))
  const short = (d: string) => fmt.date(d, { weekday: 'short', day: 'numeric', month: 'short' })
  const metricName = (m: RingMetric) => (m === 'supplements' ? t('tab.supplements') : t(`nutrient.${m}` as MessageKey))
  const colorOf = (m: string, fallback = 'var(--acc)') => {
    const r = rings.find((x) => x.metric === m)
    return r ? ringColor(r.color) : (MACRO_FALLBACK[m] ?? fallback)
  }

  // today is not over yet: it would show as a dip at the end of every curve and pull averages down
  // (a brand-new account with only today keeps it, so the charts are not empty)
  const before = (data?.days ?? []).filter((d) => d.date < to)
  const past = before.some((d) => d.logged) ? before : (data?.days ?? [])
  const logged = past.filter((d) => d.logged)
  const energyDays = logged.filter((d) => d.food.energy !== undefined)
  const avgEnergy = energyDays.length ? energyDays.reduce((a, d) => a + d.food.energy!, 0) / energyDays.length : null
  const weights = data?.bodyWeights ?? []
  const wDelta = weights.length > 1 ? weights[weights.length - 1].weightKg - weights[0].weightKg : null
  const lastTargets = [...(data?.days ?? [])].reverse().find((d) => d.targets)?.targets ?? null

  // ...but on the calorie chart today does show, as a dashed "so far" tail instead of a cliff
  const todaySoFar = past === before ? (data?.days ?? []).find((d) => d.date === to && d.logged && d.food.energy !== undefined) : undefined
  const calPts: ChartPoint[] = [...energyDays, ...(todaySoFar ? [todaySoFar] : [])].map((d) => ({
    t: ms(d.date),
    y: fmt.energyValue(d.food.energy!),
    d: d.date,
    open: d === todaySoFar,
    note: d === todaySoFar ? t('insights.soFar') : d.incomplete ? t('insights.incomplete') : undefined,
  }))
  const macroAnchors: ChartPoint[] = logged.map((d) => ({
    t: ms(d.date),
    y: 0,
    d: d.date,
    note: (['protein', 'carbohydrate', 'fat'] as const).map((c) => `${t(`nutrient.${c}` as MessageKey).slice(0, 1)} ${d.food[c] !== undefined ? fmt.num(d.food[c]!, 0) : '?'}`).join(' · ') + ' g',
  }))
  const macroSeries = (['protein', 'carbohydrate', 'fat'] as const).map((c) => ({
    color: colorOf(c),
    points: logged.filter((d) => d.food[c] !== undefined).map((d) => ({ t: ms(d.date), y: d.food[c]!, d: d.date })),
  }))
  const microPts: ChartPoint[] = past.flatMap((d) => {
    const f = d.food[micro]
    const s = d.supplements[micro]
    if (f === undefined && s === undefined) return []
    return [{ t: ms(d.date), y: (f ?? 0) + (s ?? 0), d: d.date, note: d.partial.includes(micro) ? t('insights.incomplete') : undefined }]
  })
  const drinkPts: ChartPoint[] = past.flatMap((d) => {
    const v = drinkMetric === 'water' ? (d.water || undefined) : d.food[drinkMetric]
    return v === undefined ? [] : [{ t: ms(d.date), y: drinkMetric === 'water' ? v / 1000 : v, d: d.date }]
  })
  const suppSel = data?.supplements[supp]
  const suppPts: ChartPoint[] = suppSel ? Object.entries(suppSel.byDate).sort().map(([d, v]) => ({ t: ms(d), y: v, d })) : []
  const heatDays: HeatDay[] = (year.data?.days ?? []).map((d) => ({ date: d.date, value: d.values[heatMetric], goal: d.targets[heatMetric], logged: d.logged }))
  const avgs = data ? (long ? data.months : data.weeks) : []
  const nothing = data && data.consistency.loggedDays === 0 && data.bodyWeights.length === 0
  const chart = { formatDate: short, monthName, empty: t('insights.noData') }
  // "2026-W37" -> "KW 37", "2026-10" -> "Okt. 2026"
  const periodName = (p: string) => {
    const w = /^(\d{4})-W(\d{1,2})$/.exec(p)
    if (w) return t('insights.week', { n: Number(w[2]) })
    const m = /^(\d{4})-(\d{2})$/.exec(p)
    return m ? `${monthName(Number(m[2]) - 1)} ${m[1]}` : p
  }

  return (
    <>
      <Header
        title={t('insights.title')}
        right={
          <Link href="/calendar" className="iconbtn" aria-label={t('cal.title')}>
            <Icon name="calendar" />
          </Link>
        }
      />
      {h.error && <ErrorBox error={h.error} onRetry={h.reload} t={t} stale={!!h.data} />}
      {!data && !h.error && <><Skeleton h={180} /><Skeleton h={160} /><Skeleton h={220} /></>}

      {(() => {
        const ranged = !!data && !nothing
        const cards: Record<StatsCard, React.ReactNode> = {
          tiles: data && (
            <div className="tiles">
              <div className="tile"><div className="l"><Icon name="calendar" />{t('insights.tile.logged')}</div><div className="v">{data.consistency.loggedDays}<small> / {data.consistency.days}</small></div></div>
              <div className="tile"><div className="l"><Icon name="flame" />{t('insights.tile.streak')}</div><div className="v">{data.consistency.currentStreak}<small> {t('insights.tile.days')}</small></div>{data.consistency.longestStreak > data.consistency.currentStreak && <div className="s">{t('insights.tile.longest', { n: data.consistency.longestStreak })}</div>}</div>
              <div className="tile"><div className="l"><Icon name="chartLine" />{t('insights.tile.avgEnergy')}</div><div className="v">{avgEnergy !== null ? fmt.energyNum(avgEnergy) : '–'}<small> {fmt.energyUnit}</small></div></div>
              <div className="tile"><div className="l"><Icon name="scale" />{t('insights.tile.weight')}</div><div className="v" style={{ fontSize: '1.375rem' }}>{wDelta === null ? '–' : `${wDelta > 0 ? '+' : ''}${fmt.num(fmt.weightValue(wDelta), 1)} ${fmt.weightUnit}`}</div></div>
            </div>
          ),
          links: (
            <section className="sect">
              <div className="sect-b">
                <ExpenditureRow />
                <Link href="/nutrients" className="lrow tap">
                  <span className="lrow-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="leaf" /></span>
                  <span className="lrow-m"><span className="lrow-t">{t('nutr.statsRow')}</span><span className="lrow-s">{t('nutr.statsSub')}</span></span>
                  <span className="lrow-c"><Icon name="chevronRight" /></span>
                </Link>
              </div>
            </section>
          ),
          heatmap: (
            <section className="card" aria-labelledby="hm-h">
              <h2 id="hm-h" className="h-ic"><Icon name="target" />{t('insights.heatmap')}</h2>
              {rings.length > 1 && (
                <div className="seg-range">
                  <Segmented value={heatMetric} onChange={setHeatMetric} options={rings.map((r) => ({ value: r.metric, label: <span className="text-[0.75rem]">{metricName(r.metric)}</span> }))} />
                </div>
              )}
              {year.data ? (
                <Heatmap
                  days={heatDays}
                  onDay={(d) => router.push(d === to ? '/' : `/?date=${d}`)}
                  monthName={monthName}
                  dayName={dayName}
                  title={(d) => `${fmt.date(d.date)}${d.goal && d.value !== undefined ? ` · ${Math.round((d.value / d.goal) * 100)} %` : d.logged ? ` · ${t('insights.logged')}` : ''}`}
                  less={t('insights.less')}
                  more={t('insights.more')}
                  overIsBad={heatMetric === 'energy' || heatMetric === 'fat' || heatMetric === 'carbohydrate'}
                  overLabel={t('insights.over')}
                />
              ) : (
                <Skeleton h={110} />
              )}
            </section>
          ),
          calories: ranged && (
            <section className="card" aria-labelledby="cal-h">
              <h2 id="cal-h" className="h-ic"><Icon name="flame" />{t('insights.calories')} ({fmt.energyUnit})</h2>
              <LineChart {...chart} points={calPts} h={160} unit={fmt.energyUnit} color={colorOf('energy')} goal={lastTargets?.energy ? fmt.energyValue(lastTargets.energy) : null} formatValue={(v) => fmt.num(Math.round(v), 0)} label={t('insights.calories')} />
              {data.consistency.incompleteDays > 0 && <p className="small miss mt-2">{t('insights.incompleteDays', { n: data.consistency.incompleteDays })}</p>}
              <DataTable
                summary={t('insights.table')}
                caption={t('insights.calories')}
                columns={[t('common.date'), fmt.energyUnit, t('insights.target')]}
                rows={logged.map((d) => [fmt.date(d.date), (d.food.energy !== undefined ? fmt.energyNum(d.food.energy) : '?') + (d.incomplete ? ` (${t('insights.incomplete')})` : ''), d.targets?.energy ? fmt.energyNum(d.targets.energy) : '–'])}
              />
            </section>
          ),
          macros: ranged && (
            <section className="card" aria-labelledby="mac-h">
              <h2 id="mac-h" className="h-ic"><Icon name="wheat" />{t('insights.macros')} (g)</h2>
              <LineChart {...chart} points={macroAnchors} series={macroSeries} h={150} formatValue={(v) => fmt.num(Math.round(v), 0)} label={t('insights.macros')} />
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 small">
                {(['protein', 'carbohydrate', 'fat'] as const).map((c) => (
                  <span key={c} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-2 h-2 rounded-full" style={{ background: colorOf(c) }} />{t(`nutrient.${c}` as MessageKey)}</span>
                ))}
              </div>
              <DataTable
                summary={t('insights.table')}
                caption={t('insights.macros')}
                columns={[t('common.date'), t('nutrient.protein'), t('nutrient.carbohydrate'), t('nutrient.fat')]}
                rows={logged.map((d) => [fmt.date(d.date), ...(['protein', 'carbohydrate', 'fat'] as const).map((c) => (d.food[c] !== undefined ? fmt.num(d.food[c]!, 0) : '?'))])}
              />
            </section>
          ),
          averages: ranged && (
            <section className="card" aria-labelledby="avg-h">
              <h2 id="avg-h" className="h-ic"><Icon name="chart" />{long ? t('insights.monthly') : t('insights.weekly')}</h2>
              {avgs.filter((a) => a.loggedDays > 0).map((a) => {
                const e = a.average.energy
                const goal = lastTargets?.energy
                return (
                  <div key={a.period} className="mrow per">
                    <span className="nm">{periodName(a.period)}<span className="muted"> {a.loggedDays}/{a.days} {t('insights.tile.days')}{a.incompleteDays ? ' ●' : ''}</span></span>
                    {/* the goal sits at the tick; the bar runs on past it, orange when well over */}
                    <span className="bar goalbar">
                      <i style={{ width: `${e !== undefined && goal ? Math.min(100, (e / (goal * 1.3)) * 100) : 0}%`, background: e !== undefined && goal && e > goal * 1.1 ? 'var(--orange)' : undefined }} />
                      {goal ? <b style={{ left: `${100 / 1.3}%` }} /> : null}
                    </span>
                    <span className="v">{e !== undefined ? fmt.energy(e) : '?'}</span>
                  </div>
                )
              })}
              <p className="small muted mt-2">{t('insights.avgNote')}</p>
            </section>
          ),
          drinks: ranged && (
            <section className="card" aria-labelledby="drk-h">
              <h2 id="drk-h" className="h-ic"><Icon name="glass" />{t('drinks.title')}</h2>
              <div className="seg-range">
                <Segmented value={drinkMetric} onChange={setDrinkMetric} options={(['water', 'alcohol', 'caffeine'] as const).map((m) => ({ value: m, label: <span className="text-[0.8125rem]">{t(`nutrient.${m}` as MessageKey)}</span> }))} />
              </div>
              <LineChart
                {...chart}
                points={drinkPts}
                h={140}
                color={drinkMetric === 'water' ? 'var(--rc-sky)' : drinkMetric === 'alcohol' ? 'var(--purple)' : '#a2785c'}
                unit={drinkMetric === 'water' ? 'l' : drinkMetric === 'alcohol' ? 'g' : 'mg'}
                goal={drinkMetric === 'water' && lastTargets?.water ? lastTargets.water / 1000 : null}
                formatValue={(v) => fmt.num(v, drinkMetric === 'water' ? 1 : 0)}
                label={t(`nutrient.${drinkMetric}` as MessageKey)}
              />
            </section>
          ),
          micros: ranged && (
            <section className="card" aria-labelledby="mic-h">
              <h2 id="mic-h" className="h-ic"><Icon name="leaf" />{t('insights.micros')}</h2>
              <div className="sect-b !bg-surface-2 mb-2.5">
                <SelectRow title={t('insights.chooseNutrient')} value={micro} onChange={setMicro} options={MICROS.map((c) => ({ value: c, label: t(`nutrient.${c}` as MessageKey) }))} />
              </div>
              <LineChart {...chart} points={microPts} h={140} color="var(--blue)" formatValue={(v) => fmt.nutrient(micro, v)} label={t(`nutrient.${micro}` as MessageKey)} />
              <p className="small muted mt-2">{t('insights.combined')}</p>
            </section>
          ),
          supplements: ranged && data.supplements.length > 0 && suppSel && (
            <section className="card" aria-labelledby="sup-h">
              <h2 id="sup-h" className="h-ic"><Icon name="pill" />{t('insights.supplements')}</h2>
              <div className="sect-b !bg-surface-2 mb-2.5">
                <SelectRow title={t('supp.ingredientName')} value={supp} onChange={setSupp} options={data.supplements.map((s, i) => ({ value: i, label: `${s.name} (${s.unit})` }))} searchPlaceholder={t('common.search')} />
              </div>
              <LineChart {...chart} points={suppPts} h={140} color={colorOf('supplements', 'var(--purple)')} unit={suppSel.unit} formatValue={(v) => fmt.num(v)} label={suppSel.name} />
            </section>
          ),
          patterns: data && <PatternsCard />,
          weight: data && <WeightCard key={String(data.weightGoal?.kg)} weights={weights} goalInfo={data.weightGoal} user={user} short={short} monthName={monthName} />,
          measurements: data && <MeasurementsCard short={short} monthName={monthName} />,
        }
        const shown = statsVisible(user.settings.stats)
        // the period picker sits right above the first card it changes (none shown: at the end, so the empty note still has a place)
        const firstRanged = shown.find((id) => STATS_RANGED.includes(id))
        const picker = (
          <Fragment key="range">
            <div className="seg-range">
              <Segmented value={range} onChange={setRange} label={t('insights.period')} options={RANGES.map((r) => ({ value: r, label: t(`insights.range.${r}` as MessageKey) }))} />
            </div>
            {nothing && <Empty icon="chartLine" title={t('insights.empty')}>{t('insights.emptyHint')}</Empty>}
          </Fragment>
        )
        return (
          <>
            {shown.map((id) => (
              <Fragment key={id}>
                {id === firstRanged && picker}
                {cards[id]}
              </Fragment>
            ))}
            {!firstRanged && nothing && picker}
            <Link href="/settings/stats" className="stats-custom small">
              <Icon name="gear" /> {t('stats.custom.link')}
            </Link>
          </>
        )
      })()}
    </>
  )
}

/** The adaptive expenditure in one line, with a way into the weekly check-in. */
function ExpenditureRow() {
  const { t, fmt } = useApp()
  const r = useApi<{ ready: boolean; due: boolean; estimate: { tdee: number }; missing: { completeDays: number; weighIns: number } | null }>(`/api/v1/checkin?date=${localISO()}`)
  if (!r.data) return null
  return (
    <Link href="/checkin" className="lrow tap">
        <span className="lrow-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="flame" /></span>
        <span className="lrow-m">
          <span className="lrow-t">{r.data.due ? t('checkin.ready') : t('checkin.expenditure')}</span>
          <span className="lrow-s">{r.data.ready ? t('checkin.statsSub') : t('checkin.missing', { days: r.data.missing?.completeDays ?? 0, weighIns: r.data.missing?.weighIns ?? 0 })}</span>
        </span>
        {r.data.ready && <span className="lrow-v num">{fmt.energyNum(r.data.estimate.tdee)} <small className="dim">{fmt.energyUnit}</small></span>}
        <span className="lrow-c"><Icon name="chevronRight" /></span>
    </Link>
  )
}

function WeightCard({ weights, goalInfo, user, short, monthName }: { weights: { date: string; weightKg: number }[]; goalInfo: History['weightGoal']; user: User; short: (d: string) => string; monthName: (m: number) => string }) {
  const { t, fmt, setUser } = useApp()
  const [log, setLog] = useState(false)
  const [goalOpen, setGoalOpen] = useState(false)
  const [all, setAll] = useState(false)
  const last = weights[weights.length - 1]
  const [w, setW] = useState<number | null>(null)
  const [date, setDate] = useState(localISO())
  const target = goalInfo?.kg ?? null
  const fromOpenGym = goalInfo?.source === 'opengym'
  const [goal, setGoal] = useState<number | null>(target ? Math.round(fmt.weightValue(target) * 10) / 10 : null)
  const list = useApi<{ items: { id: string; date: string; weightKg: number; source?: string }[] }>(all ? `/api/v1/body-weights?from=${addDays(localISO(), -730)}&to=${localISO()}` : null)
  async function removeWeight(x: { id: string; date: string; weightKg: number }) {
    try {
      await api(`/api/v1/body-weights/${x.id}`, { method: 'DELETE' })
      toast(t('common.deleted'), false, {
        label: t('common.undo'),
        run: () =>
          void api('/api/v1/body-weights', { body: { date: x.date, weightKg: x.weightKg } })
            .then(() => invalidate('/api/v1/analytics/', '/api/v1/body-weights'))
            .catch((e) => toast(errorText(e, t), true)),
      })
      invalidate('/api/v1/analytics/', '/api/v1/body-weights')
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const toKg = (v: number) => (user.unitSystem === 'imperial' ? lbToKg(v) : v)
  // the trend always looks at six weeks, whatever range the charts show
  const recent = useApi<{ items: { date: string; weightKg: number }[] }>(`/api/v1/body-weights?from=${addDays(localISO(), -42)}&to=${localISO()}`)
  const trend = recent.data ? weightTrend(recent.data.items, target, localISO()) : null
  // trend weight (smoothed like the expenditure maths does it) drawn as a line over the scale dots
  const trendLine = useMemo(() => {
    if (weights.length < 2) return []
    const by = new Map(weights.map((w) => [w.date, { weightKg: w.weightKg }]))
    const days = consecutiveDays(weights[0].date, weights[weights.length - 1].date, by)
    const tw = trendWeights(days)
    return days.map((d, i) => ({ date: d.date, kg: tw[i]! })).filter((p) => p.kg !== null)
  }, [weights])
  const trendBy = new Map(trendLine.map((p) => [p.date, p.kg]))

  async function save() {
    if (!w) return
    try {
      await api('/api/v1/body-weights', { body: { date, weightKg: toKg(w) } })
      invalidate('/api/v1/analytics/', '/api/v1/body-weights')
      setLog(false)
      toast(t('common.saved'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function saveGoal(v: number | null) {
    try {
      const r = await api<{ user: User }>('/api/v1/me', { method: 'PATCH', body: { settings: { targetWeightKg: v ? toKg(v) : null, targetWeightSource: 'manual' } } })
      setUser(r.user)
      invalidate('/api/v1/analytics/')
      setGoalOpen(false)
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  return (
    <section className="card" aria-labelledby="w-h">
      <div className="row-between flex-wrap mb-2">
        <h2 id="w-h" className="h-ic !m-0"><Icon name="scale" />{t('insights.weight')}</h2>
        <div className="flex gap-2 ms-auto">
          <button className="btn sm" style={target ? { color: 'var(--yellow-t)' } : undefined} onClick={() => setGoalOpen(true)}>
            <Icon name={fromOpenGym ? 'repeat' : 'target'} /> {target ? fmt.num(fmt.weightValue(target), 1) : t('insights.goal')}
          </button>
          <button className="btn sm" onClick={() => { setW(last ? Math.round(fmt.weightValue(last.weightKg) * 10) / 10 : null); setDate(localISO()); setLog(true) }}>
            <Icon name="plus" /> {t('insights.log')}
          </button>
        </div>
      </div>
      <LineChart
        points={weights.map((b) => ({ t: ms(b.date), y: fmt.weightValue(b.weightKg), d: b.date, note: trendBy.has(b.date) ? `${fmt.num(fmt.weightValue(b.weightKg), 1)} · ${t('weight.trendShort')} ${fmt.num(fmt.weightValue(trendBy.get(b.date)!), 1)} ${fmt.weightUnit}` : undefined }))}
        series={weights.length > 1 ? [
          { points: weights.map((b) => ({ t: ms(b.date), y: fmt.weightValue(b.weightKg), d: b.date })), color: 'color-mix(in srgb, var(--acc) 45%, transparent)', style: 'dots' },
          { points: trendLine.map((p) => ({ t: ms(p.date), y: fmt.weightValue(p.kg), d: p.date })), color: 'var(--acc)', style: 'line' },
        ] : null}
        h={160}
        unit={fmt.weightUnit}
        goal={target ? fmt.weightValue(target) : null}
        formatValue={(v) => fmt.num(v, 1)}
        formatDate={short}
        monthName={monthName}
        empty={t('insights.noWeight')}
        label={t('insights.weight')}
      />
      {trend && (
        <p className="small muted mt-1">
          {Math.abs(trend.perWeek) < 0.05
            ? t('weight.trendFlat')
            : t('weight.trend', { v: `${trend.perWeek > 0 ? '+' : '−'}${fmt.num(Math.abs(fmt.weightValue(trend.perWeek)), 1)} ${fmt.weightUnit}` })}
          {trend.eta && ` · ${t('weight.eta', { date: fmt.date(trend.eta, { day: 'numeric', month: 'long' }) })}`}
        </p>
      )}
      <div className="row-between mt-1">
        <OpenGymHint />
        <button className="btn plain xs !px-0 flex-none" onClick={() => setAll(true)}>{t('insights.allWeighIns')} <Icon name="chevronRight" /></button>
      </div>

      <Sheet open={log} onClose={() => setLog(false)} title={t('insights.logWeight')}>
        <div className="sect-b mb-3">
          <div className="lrow">
            <span className="lrow-m"><span className="lrow-t">{t('common.date')}</span></span>
            <DatePill value={date} onChange={setDate} label={t('common.date')} max={localISO()} format={(d) => relDay(d, t, fmt.date)} />
          </div>
        </div>
        <div className="mb-4"><Stepper value={w} onChange={setW} step={0.1} min={20} max={900} unit={fmt.weightUnit} ariaLabel={t('insights.weight')} /></div>
        <button className="btn primary" disabled={!w} onClick={save}>{t('common.save')}</button>
      </Sheet>

      <Sheet open={goalOpen} onClose={() => setGoalOpen(false)} title={t('insights.goalWeight')}>
        <p className="small muted mb-3">{t('insights.goalHint')}</p>
        {fromOpenGym && <div className="banner info"><Icon name="repeat" /><span>{t('og.goalFromOpenGym')}</span></div>}
        <div className="mb-4"><Stepper value={goal} onChange={setGoal} step={0.5} min={20} max={900} unit={fmt.weightUnit} ariaLabel={t('insights.goalWeight')} /></div>
        <button className="btn primary mb-2" disabled={!goal} onClick={() => saveGoal(goal)}>{t('common.save')}</button>
        {target && <button className="btn danger" onClick={() => saveGoal(null)}>{t('insights.removeGoal')}</button>}
      </Sheet>

      <Sheet open={all} onClose={() => setAll(false)} title={t('insights.allWeighIns')} full>
        {!list.data && <Skeleton h={160} />}
        {list.data && !list.data.items.length && <p className="small muted">{t('insights.noWeight')}</p>}
        {list.data && list.data.items.length > 0 && (
          <div className="sect-b">
            {[...list.data.items].reverse().map((x) => (
              <SwipeRow key={x.id} onDelete={() => removeWeight(x)} deleteLabel={t('common.delete')}>
              <div className="lrow">
                <span className="lrow-m">
                  <span className="lrow-t num">{fmt.weight(x.weightKg)}</span>
                  <span className="lrow-s">{fmt.date(x.date)}{x.source === 'opengym' ? ' · openGym' : ''}</span>
                </span>
                <button className="iconbtn" aria-label={t('common.delete')} onClick={() => removeWeight(x)}><Icon name="trash" /></button>
              </div>
              </SwipeRow>
            ))}
          </div>
        )}
      </Sheet>
    </section>
  )
}

function OpenGymHint() {
  const { t } = useApp()
  const st = useApi<{ linked: boolean; remoteName?: string | null }>('/api/v1/integration/opengym')
  if (!st.data) return <span />
  return (
    <Link href="/settings/data#opengym" className="small flex items-center gap-1.5 text-acc-ink">
      <Icon name={st.data.linked ? 'checkCircle' : 'repeat'} />
      {st.data.linked ? t('og.fromOpenGym') : t('og.connectHint')}
    </Link>
  )
}
