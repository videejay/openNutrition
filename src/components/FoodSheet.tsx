'use client'
// Choose an amount for a food, see the nutrition for exactly that amount, and log it.
// Used for new entries, editing entries, recipes and barcode results.
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { nutrientsFor, type NutritionBasis, type Serving } from '@/lib/nutrients/calc'
import { ConversionError } from '@/lib/nutrients/units'
import type { MessageKey, T } from '@/i18n'
import { localName } from '@/i18n/locales'
import type { Entry, Food } from '@/lib/client/types'
import { api, invalidate, useApi } from '@/lib/client/api'
import { useApp } from './AppProvider'
import { mealIcon } from '@/lib/client/icons'
import Icon from './Icon'
import { NutrientRows } from './NutrientRows'
import { DatePill, Sheet, Stepper, Switch, toast, errorText } from './ui'
import { addDays, localISO, PLAN_DAYS, relDay } from '@/lib/client/format'
import { convertAmount, defaultAmount, quickAmounts, stepFor, unitOptions } from './units'

export interface SheetFood {
  foodId: string | null
  recipeId?: string | null
  name: string
  brand: string | null
  source: string
  basis: NutritionBasis
  license: string | null
  attribution: string | null
  sourceUrl?: string | null
  imageUrl?: string | null
  imageLicense?: string | null
  qualityFlags?: string[]
  scores?: { nutriscore?: string; nova?: number; allergens?: string[]; traces?: string[] }
  names?: Partial<Record<string, string>>
  status?: string
  createdBy?: string | null
  completeness?: number
  ingredientsText?: string | null
  /** the portion logged last time: the sheet starts there */
  last?: { amount: number; unit: string } | null
}

export function sheetFoodFromFood(f: Food): SheetFood {
  return {
    foodId: f.id,
    name: f.name,
    brand: f.brand,
    source: f.source,
    basis: {
      basisUnit: f.basisUnit,
      nutrients: f.nutrients,
      flags: f.nutrientFlags,
      density: f.density,
      servings: f.servings,
      defaultServingId: f.defaultServingId,
      packageQuantity: f.packageQuantity && f.packageUnit ? { quantity: f.packageQuantity, unit: f.packageUnit } : null,
    },
    license: f.license,
    attribution: f.attribution,
    sourceUrl: f.sourceUrl,
    imageUrl: f.imageUrl,
    imageLicense: f.imageLicense,
    qualityFlags: f.qualityFlags,
    scores: f.scores,
    names: f.names,
    status: f.status,
    createdBy: f.createdBy ?? null,
    completeness: f.completeness,
    ingredientsText: f.ingredientsText,
    last: f.last ? { amount: f.last.amount, unit: f.last.unit } : null,
  }
}

/** The last portion of a recent food, as "120 g" or "1 × slice", with its energy. */
export function lastPortion(f: Food, t: T, imperial: boolean): { label: string; energy: number | undefined } | null {
  if (!f.last) return null
  const b = sheetFoodFromFood(f).basis
  const opt = unitOptions(b, t, imperial).find((o) => o.value === f.last!.unit)
  const n = Math.round(f.last.amount * 100) / 100
  const label = f.last.unit.startsWith('serving') ? `${n} × ${opt?.label ?? t('common.serving')}` : `${n} ${opt?.label ?? f.last.unit}`
  let energy: number | undefined
  try {
    energy = nutrientsFor(b, { amount: f.last.amount, unit: f.last.unit }).nutrients.energy
  } catch {
    energy = undefined
  }
  return { label, energy }
}

/** Log a recent food again with its last portion, in one tap, with Undo. */
export async function logLast(f: Food, date: string, mealSlot: string, t: T) {
  if (!f.last) return
  const b = sheetFoodFromFood(f).basis
  let nutrients
  try {
    nutrients = nutrientsFor(b, { amount: f.last.amount, unit: f.last.unit }).nutrients
  } catch {
    nutrients = undefined
  }
  const r = await api<{ entry?: { id: string } }>('/api/v1/diary/entries', { hint: { name: f.name, nutrients }, body: { date, mealSlot, foodId: f.id, amount: f.last.amount, unit: f.last.unit, sourceKind: 'recent' } })
  invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/analytics/')
  const id = r.entry?.id
  toast(t('add.logged', { name: f.name }), false, id ? { label: t('common.undo'), run: () => void api(`/api/v1/diary/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => invalidate('/api/v1/diary/', '/api/v1/analytics/')).catch(() => {}) } : undefined)
}

export function sheetFoodFromEntry(e: Entry): SheetFood {
  const s = e.snapshot
  return {
    foodId: e.foodId,
    recipeId: e.recipeId,
    name: e.name,
    brand: e.brand,
    source: s.source,
    basis: { basisUnit: s.basisUnit, nutrients: s.nutrients, flags: s.flags, density: s.density, servings: s.servings, defaultServingId: s.defaultServingId, packageQuantity: s.packageQuantity },
    license: s.license,
    attribution: s.attribution,
  }
}

export interface FoodSheetProps {
  open: boolean
  onClose: () => void
  food: SheetFood | null
  date: string
  meal: string
  /** add (default) creates an entry; edit updates `entry` */
  entry?: Entry
  sourceKind?: string
  favourite?: boolean
  onLogged?: () => void
  footer?: ReactNode
}

export function FoodSheet(props: FoodSheetProps) {
  const { open, onClose, food, entry, date, meal } = props
  return (
    <Sheet open={open} onClose={onClose}>
      {food && <FoodForm key={`${entry?.id ?? ''}|${food.foodId ?? food.recipeId ?? food.name}|${date}|${meal}`} {...props} food={food} />}
    </Sheet>
  )
}

function FoodForm({ onClose, food, date, meal, entry, sourceKind = 'search', favourite, onLogged, footer }: FoodSheetProps & { food: SheetFood }) {
  const { t, fmt, user } = useApp()
  const imperial = user.unitSystem === 'imperial'
  // the allergens this person avoids, as the label declares them
  const avoid = (food.scores?.allergens ?? []).filter((a) => user.settings.allergens?.includes(a))
  const avoidTraces = (food.scores?.traces ?? []).filter((a) => user.settings.allergens?.includes(a))
  // this person's own portions ("my scoop") join the food's servings; they load once for all foods
  const mine = useApi<{ items: (Serving & { foodId: string })[] }>('/api/v1/me/servings')
  const myHere = useMemo(() => (food.foodId ? (mine.data?.items ?? []).filter((m) => m.foodId === food.foodId) : []), [mine.data, food.foodId])
  const basis = useMemo<NutritionBasis>(() => {
    const own = (food.basis.servings ?? []).map((s) => s.id)
    const add = myHere.filter((m) => !own.includes(m.id)).map(({ foodId: _f, ...m }) => m)
    return add.length ? { ...food.basis, servings: [...(food.basis.servings ?? []), ...add] } : food.basis
  }, [food.basis, myHere])
  // a last portion in one of "my" servings is fine even before that list has loaded
  const lastOk = food.last && (food.last.unit.startsWith('serving:u-') || unitOptions(basis, t, imperial).some((o) => o.value === food.last!.unit))
  const initial = entry ? { amount: entry.amount, unit: entry.unit } : lastOk ? food.last! : defaultAmount(food.basis, imperial)
  const [amount, setAmount] = useState<number | null>(initial.amount)
  const [unit, setUnit] = useState(initial.unit)
  const [mealSlot, setMealSlot] = useState(entry?.mealSlot ?? meal)
  const [day, setDay] = useState(entry?.date ?? date)
  const [estimated, setEstimated] = useState(entry?.estimated ?? false)
  const [fav, setFav] = useState(!!favourite)
  const [busy, setBusy] = useState(false)

  const units = useMemo(() => unitOptions(basis, t, imperial), [basis, t, imperial])
  const [naming, setNaming] = useState<string | null>(null)
  const myUnit = myHere.find((m) => `serving:${m.id}` === unit)
  const result = useMemo(() => {
    if (!amount) return null
    try {
      return { ok: true as const, r: nutrientsFor(basis, { amount, unit }) }
    } catch (e) {
      return { ok: false as const, message: e instanceof ConversionError ? e.message : String(e) }
    }
  }, [basis, amount, unit])

  const noData = Object.keys(food.basis.nutrients).length === 0
  const basisLabel = food.basis.basisUnit === 'g' ? t('common.per100g') : food.basis.basisUnit === 'ml' ? t('common.per100ml') : t('common.perServing')
  const slots = mealSlot === 'drinks' ? [...user.settings.mealSlots, { id: 'drinks', name: t('drinks.title') }] : user.settings.mealSlots
  const mealName = slots.find((m) => m.id === mealSlot)?.name ?? mealSlot
  const changeUnit = (next: string) => {
    setAmount((a) => convertAmount(basis, a, unit, next, imperial))
    setUnit(next)
  }
  const unitShort = (u: string) => {
    const o = units.find((x) => x.value === u)
    return o ? o.label : u
  }
  const energy = result?.ok ? result.r.nutrients.energy : undefined

  /** "Save 32 g as my scoop": the current amount, in g or ml, as a portion of this food for me. */
  async function savePortion(label: string) {
    const eq = result?.ok ? result.r.equivalent : null
    if (!food.foodId || !eq || (eq.unit !== 'g' && eq.unit !== 'ml')) return
    try {
      const r = await api<{ serving: Serving }>('/api/v1/me/servings', { body: { foodId: food.foodId, label, quantity: Math.round(eq.quantity * 10) / 10, unit: eq.unit } })
      invalidate('/api/v1/me/servings')
      setNaming(null)
      setUnit(`serving:${r.serving.id}`)
      setAmount(1)
      toast(t('food.portionSaved', { name: label }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function removePortion(id: string) {
    try {
      await api(`/api/v1/me/servings/${id}`, { method: 'DELETE' })
      changeUnit(food.basis.basisUnit === 'ml' ? 'ml' : 'g')
      invalidate('/api/v1/me/servings')
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const canSave = !!food.foodId && !myUnit && !!amount && result?.ok && (result.r.equivalent?.unit === 'g' || result.r.equivalent?.unit === 'ml')

  async function submit() {
    if (!amount || !result?.ok) return
    setBusy(true)
    try {
      if (entry) {
        await api(`/api/v1/diary/entries/${entry.id}`, { method: 'PATCH', body: { amount, unit, mealSlot, date: day, estimated } })
      } else {
        await api('/api/v1/diary/entries', {
          hint: { name: food.name, nutrients: result.r.nutrients },
          body: {
            date: day,
            mealSlot,
            amount,
            unit,
            sourceKind,
            estimated,
            ...(food.recipeId ? { recipeId: food.recipeId } : food.foodId ? { foodId: food.foodId } : { snapshot: { name: food.name, brand: food.brand, source: food.source, basisUnit: food.basis.basisUnit, nutrients: food.basis.nutrients, servings: food.basis.servings, defaultServingId: food.basis.defaultServingId, license: food.license, attribution: food.attribution } }),
          },
        })
      }
      invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/analytics/')
      toast(entry ? t('common.saved') : t('add.logged', { name: localName(food.names, user.locale) ?? food.name }))
      onLogged?.()
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  async function toggleFav() {
    if (!food.foodId) return
    const next = !fav
    setFav(next)
    try {
      await api(`/api/v1/favourites/${food.foodId}`, { method: next ? 'PUT' : 'DELETE' })
      invalidate('/api/v1/favourites')
    } catch {
      setFav(!next)
    }
  }

  // a catalogue food with gaps (a scan without carbs, say) can be copied and filled in as your own
  const ownFood = food.source === 'user' && food.createdBy === user.id
  const canCopy = !!food.foodId && !food.recipeId && !ownFood && (food.basis.basisUnit === 'g' || food.basis.basisUnit === 'ml')
  const gaps = (['energy', 'protein', 'carbohydrate', 'fat'] as const).some((k) => food.basis.nutrients[k] === undefined)
  const macro = (c: 'protein' | 'carbohydrate' | 'fat', color: string) => {
    const v = result?.ok ? result.r.nutrients[c] : undefined
    return (
      <div className="fs-macro" style={{ '--c': color } as React.CSSProperties}>
        <span className="fs-macro-v num">{v === undefined ? <span className="miss">?</span> : fmt.num(v, v < 10 ? 1 : 0)}<small> g</small></span>
        <span className="fs-macro-l">{t(`nutrient.${c}` as MessageKey)}</span>
      </div>
    )
  }

  return (
    <>
      <div className="flex items-start gap-3 mb-3">
        {food.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={food.imageUrl} alt="" width={52} height={52} className="rounded-[10px] object-cover bg-surface-2 flex-none" style={{ width: 52, height: 52 }} loading="lazy" referrerPolicy="no-referrer" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="!mb-0.5 leading-tight">{localName(food.names, user.locale) ?? food.name}</h3>
          <div className="small muted truncate">{[food.brand, food.source === 'csv' && food.attribution ? food.attribution.split(': ')[0] : (t(`source.${food.source}` as MessageKey) ?? food.source)].filter(Boolean).join(' · ')}</div>
          {avoid.length > 0 && (
            <div className="banner bad mt-1.5 !mb-0" role="alert"><Icon name="warning" /><span>{t('allergen.warn', { list: avoid.map((a) => t(`allergen.${a}` as MessageKey)).join(', ') })}</span></div>
          )}
          {avoid.length === 0 && avoidTraces.length > 0 && (
            <div className="banner mt-1.5 !mb-0" role="note"><Icon name="warning" /><span>{t('allergen.warnTraces', { list: avoidTraces.map((a) => t(`allergen.${a}` as MessageKey)).join(', ') })}</span></div>
          )}
          {(food.scores?.allergens?.length || food.scores?.traces?.length) ? (
            <div className="small muted mt-1">
              {food.scores.allergens?.length ? t('allergen.contains', { list: food.scores.allergens.map((a) => t(`allergen.${a}` as MessageKey)).join(', ') }) : ''}
              {food.scores.allergens?.length && food.scores.traces?.length ? ' · ' : ''}
              {food.scores.traces?.length ? t('allergen.traces', { list: food.scores.traces.map((a) => t(`allergen.${a}` as MessageKey)).join(', ') }) : ''}
            </div>
          ) : null}
          {(food.scores?.nutriscore || food.scores?.nova) && (
            <div className="flex gap-1.5 mt-1.5">
              {food.scores.nutriscore && <span className={`score-badge ns-${food.scores.nutriscore}`} title={t('scores.nutriscoreHint')}>Nutri-Score {food.scores.nutriscore.toUpperCase()}</span>}
              {food.scores.nova && <span className={`score-badge nova-${food.scores.nova}`} title={t('scores.novaHint')}>NOVA {food.scores.nova} · {t(`scores.nova.${food.scores.nova}` as MessageKey)}</span>}
            </div>
          )}
        </div>
        {food.foodId && (
          <button className="iconbtn !bg-surface" onClick={toggleFav} aria-pressed={fav} aria-label={fav ? t('food.unfavourite') : t('food.favourite')}>
            <Icon name={fav ? 'starFill' : 'star'} className={fav ? 'text-[var(--yellow)]' : ''} />
          </button>
        )}
      </div>

      {food.status === 'pending' && <div className="banner info"><Icon name="info" /><span>{t('food.pending')}</span></div>}
      {noData && <div className="banner"><Icon name="warning" /><span>{t('food.noNutrition')}</span></div>}
      {food.qualityFlags?.includes('energy_inconsistent') && <div className="banner"><Icon name="warning" /><span>{t('food.energyInconsistent')}</span></div>}
      {food.qualityFlags?.includes('implausible') && <div className="banner"><Icon name="warning" /><span>{t('food.implausible')}</span></div>}

      {/* amount: stepper, unit, one-tap amounts */}
      <div className="fs-amount" data-tour="food-amount">
        <div className="flex-1 min-w-0">
          <Stepper value={amount} onChange={setAmount} step={stepFor(unit)} min={0} max={100000} ariaLabel={t('food.amount')} />
        </div>
        <label className="pill-select">
          <span className="truncate">{unitShort(unit)}</span>
          <Icon name="chevronDown" />
          <select value={unit} onChange={(e) => changeUnit(e.target.value)} aria-label={t('food.unit')}>
            {units.map((u) => (
              <option key={u.value} value={u.value}>{u.label}</option>
            ))}
            {!units.some((u) => u.value === unit) && <option value={unit}>{unit}</option>}
          </select>
        </label>
      </div>
      {quickAmounts(unit).length > 0 && (
        <div className="chips fs-quick" data-tour="food-quick" role="group" aria-label={t('food.quickAmounts')}>
          {quickAmounts(unit).map((q) => (
            <button key={q} className={'chip' + (amount === q ? ' on' : '')} onClick={() => setAmount(q)}>
              {q === 0.5 ? '½' : q === 1.5 ? '1½' : fmt.num(q)}
            </button>
          ))}
        </div>
      )}

      {/* my own portions: save the amount as one, or forget the one picked */}
      {naming !== null ? (
        <form className="fs-portion" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) void savePortion(naming.trim()) }}>
          <input className="field on2" autoFocus maxLength={40} value={naming} onChange={(e) => setNaming(e.target.value)} placeholder={t('food.portionPlaceholder')} aria-label={t('food.portionName')} />
          <button className="btn tinted xs" disabled={!naming.trim()}>{t('common.save')}</button>
          <button type="button" className="btn plain xs" onClick={() => setNaming(null)}>{t('common.cancel')}</button>
        </form>
      ) : canSave ? (
        <button className="btn plain xs fs-portion-btn" onClick={() => setNaming('')}>
          <Icon name="plus" /> {t('food.portionSave', { amount: result?.ok && result.r.equivalent ? fmt.grams(result.r.equivalent.quantity, result.r.equivalent.unit) : '' })}
        </button>
      ) : myUnit ? (
        <button className="btn plain xs fs-portion-btn" onClick={() => removePortion(myUnit.id)}>
          <Icon name="trash" /> {t('food.portionRemove', { name: myUnit.label })}
        </button>
      ) : null}

      {/* what this amount gives */}
      <div className="fs-sum">
        {result && !result.ok && <p className="small text-danger" role="alert">{result.message}</p>}
        <div className="fs-energy">
          <span className="num">{energy !== undefined ? fmt.energyNum(energy) : result?.ok ? <span className="miss">?</span> : '–'}</span>
          <small>{fmt.energyUnit}{result?.ok && result.r.equivalent ? ` · ${fmt.grams(result.r.equivalent.quantity, result.r.equivalent.unit)}` : ''}</small>
        </div>
        <div className="fs-macros">
          {macro('protein', 'var(--protein)')}
          {macro('carbohydrate', 'var(--carbs)')}
          {macro('fat', 'var(--fat)')}
        </div>
      </div>
      {canCopy && gaps && (
        <Link className="btn plain fs-copy" href={`/contribute?copy=${food.foodId}`}><Icon name="pencil" /> {t('food.copyGaps')}</Link>
      )}

      {/* where it goes */}
      <div className="fs-where">
        <label className="pill-select">
          <Icon name={mealIcon(mealSlot, mealName)} />
          <span className="truncate">{mealName}</span>
          <Icon name="chevronDown" />
          <select value={mealSlot} onChange={(e) => setMealSlot(e.target.value)} aria-label={t('food.meal')}>
            {slots.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </label>
        <DatePill value={day} onChange={setDay} label={t('food.date')} max={addDays(localISO(), PLAN_DAYS)} format={(d) => relDay(d, t, fmt.date)} />
      </div>

      {result?.ok && (
        <details className="fold">
          <summary>{t('food.allNutrients')}</summary>
          <div className="card !bg-surface mt-2 !mb-0">
            <NutrientRows nutrients={result.r.nutrients} flags={result.r.flags} />
          </div>
        </details>
      )}
      <details className="fold">
        <summary>{t('food.more')}</summary>
        <div className="card !bg-surface mt-2 !mb-0">
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="text-[0.9375rem]">{t('food.markEstimated')}</span>
            <Switch checked={estimated} onChange={setEstimated} label={t('food.markEstimated')} />
          </div>
          <p className="small dim">
            {t('food.attribution')}: {food.attribution ?? '-'}
            {food.license ? ` · ${t('common.licence')}: ${food.license}` : ''} · {basisLabel}
            {food.completeness !== undefined ? ` · ${t('food.completeness', { pct: Math.round(food.completeness * 100) })}` : ''}
            {food.imageUrl && food.imageLicense ? ` · ${t('food.imageBy', { licence: food.imageLicense })}` : ''}
            {food.sourceUrl && (
              <>
                {' · '}
                <a href={food.sourceUrl} target="_blank" rel="noreferrer noopener">{t('common.source')}</a>
              </>
            )}
          </p>
          {food.source === 'user' && food.foodId && (food.createdBy === user.id || user.role === 'admin') && (
            <Link className="btn plain mt-2" href={`/contribute?edit=${food.foodId}`}><Icon name="pencil" /> {t('contribute.edit')}</Link>
          )}
          {canCopy && !gaps && (
            <Link className="btn plain mt-2" href={`/contribute?copy=${food.foodId}`}><Icon name="pencil" /> {t('food.copyOwn')}</Link>
          )}
        </div>
      </details>
      {footer}

      <div className="sheet-foot">
        <button className="btn primary" data-tour="food-log" onClick={submit} disabled={busy || !amount || !result?.ok}>
          {busy ? t('common.loading') : entry ? t('food.update') : t('food.log')}
          {!busy && energy !== undefined && <span className="opacity-70 font-medium">· {fmt.energy(energy)}</span>}
        </button>
        {food.recipeId && !entry && (
          <Link className="btn plain mt-2" href={`/recipes/new?copy=${food.recipeId}`} onClick={onClose}><Icon name="copy" /> {t('common.duplicate')}</Link>
        )}
      </div>
    </>
  )
}
