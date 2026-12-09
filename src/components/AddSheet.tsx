'use client'
import { unitWord } from '@/components/units'
// The "+" sheet is for tracking, not for setting things up: the four ways to log food, the
// supplements still due today (one tap each), the foods eaten recently and today's weight.
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import Icon from './Icon'
import { useApp } from './AppProvider'
import { DrinkSheet, quickWater } from './DrinkSheet'
import { FoodSheet, logLast, sheetFoodFromFood, type SheetFood } from './FoodSheet'
import { FoodRow } from './FoodRow'
import { NumberInput, Sheet, toast, errorText } from './ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addDays, localISO } from '@/lib/client/format'
import type { Food, StackItem } from '@/lib/client/types'

/** The meal of the hour: the usual ids when they exist, else the slot at the same position. */
export function defaultMeal(slots: { id: string }[]): string {
  const h = new Date().getHours()
  const ids = slots.map((s) => s.id)
  const pick = h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks'
  if (ids.includes(pick)) return pick
  if (!ids.length) return 'breakfast'
  // custom slots ("Vor dem Training", ...): spread the day over them in their order
  const pos = h < 10 ? 0 : h < 15 ? 1 / 3 : h < 21 ? 2 / 3 : 1
  return ids[Math.min(ids.length - 1, Math.round(pos * (ids.length - 1)))]
}

export function AddSheet({ open, onClose, date, meal }: { open: boolean; onClose: () => void; date?: string; meal?: string }) {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const params = useSearchParams()
  const d = date ?? params.get('date') ?? localISO()
  const m = meal ?? defaultMeal(user.settings.mealSlots)
  const [food, setFood] = useState<SheetFood | null>(null)
  const [weight, setWeight] = useState<number | null>(null)
  const [drink, setDrink] = useState(false)
  const water = async (n: number) => {
    try {
      await quickWater(n, d, t)
      toast(t('drinks.logged', { ml: fmt.volume(n), name: t('drinks.kind.water') }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const stack = useApi<{ items: StackItem[] }>(open ? `/api/v1/stack?date=${d}` : null)
  const recent = useApi<{ items: Food[] }>(open ? '/api/v1/foods/recent' : null)
  const saved = useApi<{ items: { id: string; name: string; items: unknown[]; totals: { totals: { energy?: number } } }[] }>(open ? '/api/v1/saved-meals' : null)
  const prev = useApi<{ meals: { entries: unknown[] }[] }>(open ? `/api/v1/diary/${addDays(d, -1)}` : null)
  const prevCount = prev.data?.meals.reduce((a, x) => a + x.entries.length, 0) ?? 0
  async function logMeal(id: string, name: string) {
    try {
      await api(`/api/v1/saved-meals/${id}/log`, { body: { date: d, mealSlot: m } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/', '/api/v1/foods/recent', '/api/v1/foods/frequent')
      toast(t('add.logged', { name }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function repeatYesterday() {
    try {
      const r = await api<{ entries?: unknown[]; queued?: boolean }>('/api/v1/diary/copy', { body: { fromDate: addDays(d, -1), toDate: d } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      onClose()
      toast(r.queued ? t('sync.pending') : t('meal.copied', { n: r.entries?.length ?? 0 }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const go = (path: string) => {
    onClose()
    router.push(path)
  }
  const q = `?date=${d}&meal=${m}`
  const items = [
    { icon: 'magnifier', label: t('dash.quick.food'), path: `/add${q}`, tint: 'var(--blue)' },
    { icon: 'barcode', label: t('dash.quick.scan'), path: `/scan${q}`, tint: 'var(--orange)' },
    { icon: 'camera', label: t('dash.quick.photo'), path: `/photo${q}`, tint: 'var(--purple)' },
    { icon: 'pill', label: t('dash.quick.supplement'), path: `/supplements?log=1&date=${d}`, tint: 'var(--green)' },
  ]
  const due = (stack.data?.items ?? []).flatMap((i) => i.today.doses.filter((x) => !x.taken).map((x) => ({ i, x }))).sort((a, b) => a.x.time.localeCompare(b.x.time))

  async function take(i: StackItem, time: string, servings: number) {
    try {
      await api('/api/v1/intakes', { body: { supplementId: i.supplementId, servings, date: d, scheduledTime: time } })
      invalidate('/api/v1/stack', '/api/v1/diary/', '/api/v1/intakes', '/api/v1/analytics/')
      toast(t('supp.taken'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function takeAll() {
    try {
      for (const { i, x } of due.slice(0, 4)) await api('/api/v1/intakes', { body: { supplementId: i.supplementId, servings: x.servings, date: d, scheduledTime: x.time } })
      invalidate('/api/v1/stack', '/api/v1/diary/', '/api/v1/intakes', '/api/v1/analytics/')
      toast(t('supp.takenAll', { n: Math.min(due.length, 4) }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function saveWeight() {
    if (!weight) return
    try {
      await api('/api/v1/body-weights', { body: { date: d, weightKg: user.unitSystem === 'imperial' ? weight / 2.2046226218 : weight } })
      invalidate('/api/v1/analytics/', '/api/v1/body-weights')
      setWeight(null)
      toast(t('common.saved'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} title={t('track.title')}>
        <div className="grid grid-cols-4 gap-2 max-[359px]:gap-1.5 mb-4">
          {items.map((i) => (
            <button key={i.path} className="flex flex-col items-center gap-2 min-w-0 rounded-[var(--r-card)] bg-surface py-3.5 press" onClick={() => go(i.path)}>
              <span className="qa-i" style={{ '--tint': i.tint } as React.CSSProperties}>
                <Icon name={i.icon} />
              </span>
              {/* "Supplement" and "Integratore" are wider than a quarter of a 320 px phone; four tiles in a row
                  also cannot take Text size "Largest", so these labels stop growing at 13 px and may break */}
              <span className="text-[min(0.8125rem,13px)] max-[359px]:text-[min(0.6875rem,12px)] max-[359px]:tracking-[-0.02em] leading-tight text-center max-w-full [overflow-wrap:anywhere]">{i.label}</span>
            </button>
          ))}
        </div>

        {due.length > 0 && (
          <>
            <div className="sec-t !mt-0">
              <span className="h-ic"><Icon name="pill" />{t('track.due')}</span>
              {due.length > 1 && <button className="btn plain xs !px-0" onClick={takeAll}><Icon name="checkCircle" /> {t('supp.takeAll', { n: Math.min(due.length, 4) })}</button>}
            </div>
            <section className="sect-b mb-4">
              {due.slice(0, 4).map(({ i, x }) => (
                <div key={i.id + x.time} className="lrow">
                  <span className="lrow-m">
                    <span className="lrow-t clamp2">{i.supplement.name}</span>
                    <span className="lrow-s">{x.time} · {x.servings} × {i.supplement.servingQuantity} {unitWord(i.supplement.servingUnit, t)}</span>
                  </span>
                  <button className="btn tinted xs" onClick={() => take(i, x.time, x.servings)}>{t('supp.take')}</button>
                </div>
              ))}
            </section>
          </>
        )}

        {recent.data && recent.data.items.length > 0 && (
          <>
            <div className="sec-t !mt-0"><span className="h-ic"><Icon name="history" />{t('track.again')}</span></div>
            <section className="sect-b mb-4">
              {recent.data.items.slice(0, 4).map((f) => (
                <FoodRow key={f.id} food={f} onClick={() => { onClose(); setFood(sheetFoodFromFood(f)) }} onQuick={() => void logLast(f, d, m, t).catch((e) => toast(errorText(e, t), true))} />
              ))}
            </section>
          </>
        )}

        {((saved.data?.items.length ?? 0) > 0 || prevCount > 0) && (
          <>
            <div className="sec-t !mt-0"><span className="h-ic"><Icon name="bowl" />{t('add.tab.meals')}</span></div>
            <section className="sect-b mb-4">
              {prevCount > 0 && (
                <button className="lrow tap" onClick={repeatYesterday}>
                  <span className="lrow-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="repeat" /></span>
                  <span className="lrow-m"><span className="lrow-t">{t('meal.repeatYesterday')}</span><span className="lrow-s">{t('track.entries', { n: prevCount })}</span></span>
                </button>
              )}
              {saved.data?.items.slice(0, 3).map((x) => (
                <button key={x.id} className="lrow tap" onClick={() => logMeal(x.id, x.name)}>
                  <span className="lrow-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="bowl" /></span>
                  <span className="lrow-m"><span className="lrow-t clamp2">{x.name}</span><span className="lrow-s">{t('track.entries', { n: x.items.length })}</span></span>
                  <span className="lrow-v num">{x.totals.totals.energy !== undefined ? fmt.energyNum(x.totals.totals.energy) : ''}</span>
                  <span className="text-acc-ink text-[1.25rem]"><Icon name="plusCircle" /></span>
                </button>
              ))}
            </section>
          </>
        )}

        <div className="sec-t !mt-0"><span className="h-ic"><Icon name="glass" />{t('drinks.title')}</span></div>
        <div className="water-actions mb-4">
          {fmt.glasses.map((g) => <button key={g} className="btn tinted" onClick={() => water(g)}>+{fmt.volume(g)}</button>)}
          <button className="btn" onClick={() => { onClose(); setDrink(true) }}><Icon name="plus" /> {t('drinks.other')}</button>
        </div>

        <div className="sec-t !mt-0"><span className="h-ic"><Icon name="scale" />{t('insights.weight')}</span></div>
        <div className="flex gap-2 mb-2">
          <NumberInput className="field on2" value={weight} onChange={setWeight} placeholder={`${t('track.weightToday')} (${fmt.weightUnit})`} ariaLabel={t('insights.weight')} />
          <button className="btn tinted sm" onClick={saveWeight} disabled={!weight}>{t('common.save')}</button>
        </div>
      </Sheet>
      <FoodSheet open={!!food} onClose={() => setFood(null)} food={food} date={d} meal={m} sourceKind="recent" />
      <DrinkSheet open={drink} onClose={() => setDrink(false)} date={d} />
    </>
  )
}
