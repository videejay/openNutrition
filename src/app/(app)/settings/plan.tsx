'use client'
// Settings, Meals, Meal plan: saved meals on certain weekdays. Each shows in its meal on Today
// until it is eaten, and one tap on its circle logs it. Every change is saved at once.
import { useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Section } from '@/components/ui'
import { useApi } from '@/lib/client/api'
import type { Totals } from '@/lib/client/types'
import { newPlanId, MAX_PLAN, type MealPlanItem } from '@/lib/mealPlan'
import { usePatchMe } from './usePatchMe'

/** the week from Monday, as the chips show it (0 = Sunday) */
const WEEK = [1, 2, 3, 4, 5, 6, 0]
const same = (a: number[], b: number[]) => a.length === b.length && a.every((d) => b.includes(d))

export function PlanPage() {
  const { t, fmt, user } = useApp()
  const patch = usePatchMe()
  const saved = useApi<{ items: { id: string; name: string; items: unknown[]; totals: Totals }[] }>('/api/v1/saved-meals')
  const plan = user.settings.mealPlan ?? []
  const slots = user.settings.mealSlots
  const [mealId, setMealId] = useState('')
  const [slot, setSlot] = useState(slots[0]?.id ?? '')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])

  const dayName = (d: number) => fmt.date(`2026-10-${18 + d}`, { weekday: 'short' })
  const slotName = (id: string) => slots.find((s) => s.id === id)?.name ?? id
  const daysText = (d: number[]) =>
    d.length === 7 ? t('mplan.everyDay') : same(d, [1, 2, 3, 4, 5]) ? t('mplan.weekdays') : same(d, [0, 6]) ? t('mplan.weekend') : WEEK.filter((x) => d.includes(x)).map(dayName).join(', ')
  const save = (next: MealPlanItem[]) => patch({ settings: { mealPlan: next } })
  const set = (id: string, change: Partial<MealPlanItem>) => void save(plan.map((p) => (p.id === id ? { ...p, ...change } : p)))
  const toggle = (list: number[], d: number) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d])

  const meals = saved.data?.items ?? []
  const pick = mealId || meals[0]?.id || ''
  // lines whose saved meal is gone (deleted on another device) are left out
  const lines = plan.flatMap((p) => {
    const m = meals.find((x) => x.id === p.mealId)
    return m || !saved.data ? [{ p, m }] : []
  })

  return (
    <>
      {lines.length > 0 && (
        <Section footer={t('mplan.footer')}>
          {lines.map(({ p, m }) => (
            <div key={p.id} className="plan-line">
              <div className="lrow">
                <span className="lrow-m">
                  <span className="lrow-t clamp2">{m?.name ?? '…'}</span>
                  <span className="lrow-s">{slotName(p.slot)} · {daysText(p.days)}{m?.totals.totals.energy !== undefined ? ` · ${fmt.energy(m.totals.totals.energy)}` : ''}</span>
                </span>
                <button type="button" className="iconbtn !bg-transparent !text-[var(--red)]" onClick={() => void save(plan.filter((x) => x.id !== p.id))} aria-label={t('mplan.remove', { name: m?.name ?? '' })}>
                  <Icon name="minus" />
                </button>
              </div>
              <div className="plan-edit">
                <select className="field on2" value={p.slot} onChange={(e) => set(p.id, { slot: e.target.value })} aria-label={t('food.meal')}>
                  {slots.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <div className="chips !flex-wrap">
                  {WEEK.map((d) => (
                    <button key={d} type="button" className={'chip' + (p.days.includes(d) ? ' on' : '')} aria-pressed={p.days.includes(d)} disabled={p.days.length === 1 && p.days.includes(d)} onClick={() => set(p.id, { days: toggle(p.days, d) })}>
                      {dayName(d)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </Section>
      )}

      <Section title={t('mplan.add')} footer={meals.length ? (lines.length ? undefined : t('mplan.footer')) : undefined}>
        {saved.data && !meals.length ? (
          <p className="lrow small muted">{t('mplan.noSaved')}</p>
        ) : (
          <div className="plan-edit !pt-3">
            <select className="field on2" value={pick} onChange={(e) => setMealId(e.target.value)} aria-label={t('mplan.meal')}>
              {meals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <select className="field on2" value={slot} onChange={(e) => setSlot(e.target.value)} aria-label={t('food.meal')}>
              {slots.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <div className="chips !flex-wrap">
              {WEEK.map((d) => (
                <button key={d} type="button" className={'chip' + (days.includes(d) ? ' on' : '')} aria-pressed={days.includes(d)} onClick={() => setDays((x) => toggle(x, d))}>
                  {dayName(d)}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn tinted"
              disabled={!pick || !slot || !days.length || plan.length >= MAX_PLAN}
              onClick={() => void save([...plan, { id: newPlanId(), mealId: pick, slot, days }])}
            >
              <Icon name="plus" /> {t('mplan.addGo', { days: days.length ? daysText(days) : '…' })}
            </button>
          </div>
        )}
      </Section>
    </>
  )
}
