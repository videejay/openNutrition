'use client'
// Recipe editor. Nutrition is computed from the ingredients (live here with the same engine
// the server uses), never typed in.
import { uuid } from '@/lib/client/uuid'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { FoodPicker } from '@/components/FoodPicker'
import { NutrientRows } from '@/components/NutrientRows'
import Icon from '@/components/Icon'
import { ErrorBox, Header, NumberInput, Skeleton, toast, errorText } from '@/components/ui'
import { defaultAmount, unitOptions } from '@/components/units'
import { sheetFoodFromFood } from '@/components/FoodSheet'
import { api, invalidate, useApi } from '@/lib/client/api'
import { computeRecipe, type NutritionBasis } from '@/lib/nutrients/calc'
import { CORE_CODES } from '@/lib/nutrients/registry'
import type { Day, Food } from '@/lib/client/types'
import { Switch } from '@/components/ui'

interface Ing {
  key: string
  foodId: string
  name: string
  brand: string | null
  basis: NutritionBasis
  amount: number | null
  unit: string
  /** the recipe page's own words for it, when imported from a link */
  line?: string
  /** the diary entry it came from, when made from a meal */
  entryId?: string
}

/** A line still without a food. One from a copy also remembers how much of it there was. */
interface Unplaced {
  line: string
  query: string
  amount?: number
  unit?: string
}

interface RecipeDto {
  id: string
  name: string
  servings: number
  cookedWeightG: number | null
  notes: string | null
  ingredients: { id: string; foodId: string | null; amount: number; unit: string; name: string; brand: string | null; snapshot: { basisUnit: 'g' | 'ml' | 'serving'; nutrients: Food['nutrients']; flags: Food['nutrientFlags']; density: number | null; servings: Food['servings']; defaultServingId: string | null; packageQuantity: { quantity: number; unit: 'g' | 'ml' } | null } }[]
}

export default function RecipePage() {
  const params = useParams<{ id: string }>()
  const pathname = usePathname()
  // the on-phone build exports one page for every recipe ("_"): the id is in the address then
  const id = params.id === '_' ? (pathname.split('/').filter(Boolean).pop() ?? '_') : params.id
  const isNew = id === 'new'
  const { t } = useApp()
  const r = useApi<{ recipe: RecipeDto }>(isNew ? null : `/api/v1/recipes/${id}`)
  // "Make a recipe" from a meal (#53): /recipes/new?from=<date>&meal=<slot> starts with its foods
  const sp = useSearchParams()
  const from = isNew && /^\d{4}-\d{2}-\d{2}$/.test(sp.get('from') ?? '') ? { date: sp.get('from')!, meal: sp.get('meal') ?? '' } : null
  const day = useApi<Day>(from ? `/api/v1/diary/${from.date}` : null)
  // "Duplicate" on a recipe: /recipes/new?copy=<id> starts as a copy of it, saved only when saved
  const copyId = isNew && /^[0-9a-f-]{36}$/i.test(sp.get('copy') ?? '') ? sp.get('copy') : null
  const orig = useApi<{ recipe: RecipeDto }>(copyId ? `/api/v1/recipes/${copyId}` : null)
  if (!isNew && r.error) return <ErrorBox error={r.error} onRetry={r.reload} t={t} />
  if (!isNew && !r.data) return <Skeleton h={300} />
  if (copyId && orig.error) return <ErrorBox error={orig.error} onRetry={orig.reload} t={t} />
  if (copyId && !orig.data) return <Skeleton h={300} />
  if (from && day.error) return <ErrorBox error={day.error} onRetry={day.reload} t={t} />
  if (from && !day.data) return <Skeleton h={300} />
  const meal = from ? day.data?.meals.find((m) => m.id === from.meal) : undefined
  return <Editor key={id + (meal ? meal.id : '') + (copyId ?? '')} recipe={r.data?.recipe ?? null} copyOf={orig.data?.recipe ?? null} meal={meal && from ? { date: from.date, id: meal.id, name: meal.name, entries: meal.entries.filter((e) => !e.pending) } : null} />
}

type FromMeal = { date: string; id: string; name: string; entries: Day['meals'][number]['entries'] }

function Editor({ recipe, copyOf = null, meal }: { recipe: RecipeDto | null; copyOf?: RecipeDto | null; meal?: FromMeal | null }) {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const imperial = user.unitSystem === 'imperial'
  // from a meal: its foods (a quick entry or a recipe has no food behind it and stays out), one portion
  const fromFoods = meal?.entries.filter((e) => e.foodId) ?? []
  const [replace, setReplace] = useState(true)
  // a copy starts from the recipe it copies; the original is not touched until then, and not after
  const base = recipe ?? copyOf
  const [name, setName] = useState(recipe ? recipe.name : copyOf ? t('recipe.copyName', { name: copyOf.name.slice(0, 120 - t('recipe.copyName', { name: '' }).length).replace(/[\uD800-\uDBFF]$/, '') }) : (meal?.name ?? ''))
  const [servings, setServings] = useState<number | null>(base?.servings ?? (meal ? 1 : 2))
  const [cooked, setCooked] = useState<number | null>(base?.cookedWeightG ?? null)
  const [ings, setIngs] = useState<Ing[]>(
    () =>
      base?.ingredients
        .filter((i) => i.foodId)
        .map((i) => ({ key: copyOf ? uuid() : i.id, foodId: i.foodId!, name: i.name, brand: i.brand, basis: { ...i.snapshot }, amount: i.amount, unit: i.unit })) ??
      fromFoods.map((e) => ({ key: e.id, foodId: e.foodId!, name: e.name, brand: e.brand, basis: { ...e.snapshot, flags: e.snapshot.flags }, amount: e.amount, unit: e.unit, entryId: e.id })),
  )
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  // a recipe link: lines we could not match wait here until a food is picked for them
  const [link, setLink] = useState('')
  // in a copy, an ingredient whose food has since been deleted waits there too: it must not drop out unseen
  const [unplaced, setUnplaced] = useState<Unplaced[]>(() =>
    (copyOf?.ingredients ?? []).filter((i) => !i.foodId).map((i) => ({ line: `${i.amount} ${unitOptions({ ...i.snapshot }, t, imperial).find((u) => u.value === i.unit)?.label ?? i.unit} ${i.name}`, query: i.name, amount: i.amount, unit: i.unit })),
  )
  const [placing, setPlacing] = useState<Unplaced | null>(null)
  const [source, setSource] = useState<string | null>(copyOf?.notes ?? null)

  async function importLink() {
    setBusy(true)
    try {
      const r = await api<{ name: string; servings: number | null; url: string | null; ingredients: { line: string; query: string; food: Food | null; amount: number | null; unit: string }[] }>('/api/v1/recipes/import', { body: /^https?:\/\//i.test(link.trim()) ? { url: link.trim() } : { text: link } })
      if (!name.trim()) setName(r.name)
      if (r.servings) setServings(r.servings)
      setSource(r.url)
      const matched = r.ingredients.filter((i) => i.food)
      setIngs((s) => [...s, ...matched.map((i) => ({ key: uuid(), foodId: i.food!.id, name: i.food!.name, brand: i.food!.brand, basis: sheetFoodFromFood(i.food!).basis, amount: i.amount, unit: i.unit, line: i.line }))])
      setUnplaced(r.ingredients.filter((i) => !i.food).map((i) => ({ line: i.line, query: i.query })))
      setLink('')
      toast(t('recipe.imported', { n: matched.length, of: r.ingredients.length }))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  const calc = useMemo(() => {
    const valid = ings.filter((i) => i.amount)
    if (!valid.length || !servings) return null
    try {
      return computeRecipe(valid.map((i) => ({ food: i.basis, quantity: { amount: i.amount!, unit: i.unit } })), { servings, cookedWeightG: cooked })
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [ings, servings, cooked])

  function add(f: Food) {
    const basis = sheetFoodFromFood(f).basis
    const d = defaultAmount(basis, imperial)
    let q: { amount: number | null; unit: string } = { amount: d.unit.startsWith('serving') ? 1 : d.amount, unit: d.unit }
    // the replacement takes the old quantity; if it has no such unit, the amount is asked for rather than guessed
    if (placing?.amount) q = unitOptions(basis, t, imperial).some((u) => u.value === placing.unit) ? { amount: placing.amount, unit: placing.unit! } : { amount: null, unit: d.unit }
    setIngs((s) => [...s, { key: uuid(), foodId: f.id, name: f.name, brand: f.brand, basis, ...q, line: placing?.line }])
    if (placing) setUnplaced((u) => u.filter((x) => x !== placing))
    setPicking(false)
    setPlacing(null)
  }

  async function save() {
    if (!servings) return
    setBusy(true)
    // made from a meal, the recipe takes the place of the foods still in it (one removed here keeps its entry)
    const swap = meal && replace ? ings.filter((i) => i.amount && i.entryId).map((i) => i.entryId!) : []
    const body = { name: name.trim(), servings, cookedWeightG: cooked, ...(source && !recipe ? { notes: source } : {}), ingredients: ings.filter((i) => i.amount).map((i) => ({ foodId: i.foodId, amount: i.amount!, unit: i.unit })), ...(meal && swap.length ? { replace: { date: meal.date, mealSlot: meal.id, entryIds: swap } } : {}) }
    try {
      if (recipe) await api(`/api/v1/recipes/${recipe.id}`, { method: 'PUT', body })
      else await api('/api/v1/recipes', { body })
      invalidate('/api/v1/recipes')
      if (swap.length) invalidate('/api/v1/diary', '/api/v1/analytics/')
      toast(swap.length ? t('recipe.fromMealDone', { meal: meal!.name }) : t('common.saved'))
      router.back()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!recipe || !confirm(t('common.confirmDelete'))) return
    await api(`/api/v1/recipes/${recipe.id}`, { method: 'DELETE' })
    invalidate('/api/v1/recipes')
    toast(t('recipe.deleted'))
    router.back()
  }

  return (
    <>
      <Header title={recipe ? recipe.name : t('recipe.new')} back={{ label: t('common.back'), to: '/' }} />
      <div className="card">
        <label className="lbl" htmlFor="r-name">{t('recipe.name')}</label>
        <input id="r-name" data-tour="recipe-name" className="field on2 mb-3" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="form-grid" data-tour="recipe-servings">
          <div>
            <label className="lbl" htmlFor="r-serv">{t('recipe.servings')}</label>
            <NumberInput id="r-serv" className="field on2" value={servings} onChange={setServings} />
          </div>
          <div>
            <label className="lbl" htmlFor="r-cooked">{t('recipe.cookedWeight')}</label>
            <NumberInput id="r-cooked" className="field on2" value={cooked} onChange={setCooked} placeholder={t('common.optional')} />
          </div>
        </div>
        <p className="small muted mt-2">{t('recipe.cookedWeightHint')}</p>
      </div>

      {meal && (
        <section className="sect">
          <div className="sect-b">
            <div className="lrow">
              <span className="lrow-m"><span className="lrow-t">{t('recipe.fromMealSwap', { meal: meal.name })}</span><span className="lrow-s">{t(replace ? 'recipe.fromMealSwapOn' : 'recipe.fromMealSwapOff')}</span></span>
              <Switch checked={replace} onChange={setReplace} label={t('recipe.fromMealSwap', { meal: meal.name })} />
            </div>
          </div>
          {meal.entries.length > fromFoods.length && <div className="sect-f">{t('recipe.fromMealLeft')}</div>}
        </section>
      )}

      {!recipe && !meal && (
        <section className="card" data-tour="recipe-link">
          <label className="lbl" htmlFor="r-link">{t('recipe.fromLink')}</label>
          <div className="flex gap-2">
            <textarea id="r-link" className="field on2 flex-1 min-w-0" rows={link.includes('\n') ? 5 : 1} placeholder={t('recipe.linkOrList')} value={link} onChange={(e) => setLink(e.target.value)} />
            <button className="btn tinted !w-auto px-4" disabled={busy || link.trim().length < 2} onClick={() => void importLink()}>{busy ? '…' : /^https?:\/\//i.test(link.trim()) || !link.trim() ? t('recipe.fetch') : t('recipe.match')}</button>
          </div>
          <p className="small muted mt-2">{t('recipe.fromLinkHint')}</p>
        </section>
      )}

      <div className="sec-t"><span>{t('recipe.ingredients')}</span></div>
      <section className="sect-b mb-3">
        {ings.map((i) => (
          <div key={i.key} className="lrow flex-wrap">
            <span className="lrow-m basis-full">
              <span className="lrow-t clamp2">{i.name}</span>
              {(i.brand || i.line) && <span className="lrow-s truncate">{[i.line ? `“${i.line}”` : null, i.brand].filter(Boolean).join(' · ')}</span>}
              {!i.amount && <span className="lrow-s miss">{t('recipe.setAmount')}</span>}
            </span>
            <div className="flex gap-2 w-full items-center">
              <NumberInput className="field on2 !py-2" value={i.amount} onChange={(v) => setIngs((s) => s.map((x) => (x.key === i.key ? { ...x, amount: v } : x)))} ariaLabel={t('food.amount')} />
              <select className="field on2 !py-2" value={i.unit} aria-label={t('food.unit')} onChange={(e) => setIngs((s) => s.map((x) => (x.key === i.key ? { ...x, unit: e.target.value } : x)))}>
                {unitOptions(i.basis, t, imperial).map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
              <button className="iconbtn flex-none" onClick={() => setIngs((s) => s.filter((x) => x.key !== i.key))} aria-label={t('common.delete')}><Icon name="trash" /></button>
            </div>
          </div>
        ))}
        <button className="lrow tap text-acc-ink" data-tour="recipe-add" onClick={() => setPicking(true)}><Icon name="plusCircle" /> <span className="lrow-t">{t('recipe.addIngredient')}</span></button>
      </section>
      {unplaced.length > 0 && (
        <>
          <div className="sec-t"><span>{t('recipe.unplaced')}</span></div>
          <section className="sect-b mb-3">
            {unplaced.map((u) => (
              <div key={u.line} className="lrow">
                <span className="lrow-m"><span className="lrow-t">{u.line}</span></span>
                <button className="btn tinted xs" onClick={() => { setPlacing(u); setPicking(true) }}>{t('recipe.find')}</button>
                <button className="iconbtn flex-none" onClick={() => setUnplaced((x) => x.filter((y) => y !== u))} aria-label={t('common.delete')}><Icon name="xmark" /></button>
              </div>
            ))}
          </section>
        </>
      )}

      {calc && 'error' in calc && <p className="small text-danger mb-3" role="alert">{calc.error}</p>}
      {calc && !('error' in calc) && (
        <div className="card">
          <h2 className="flex justify-between">
            <span>{t('recipe.perPortion')}</span>
            <span>{t('recipe.total')}: {calc.total.energy !== undefined ? fmt.energy(calc.total.energy) : '?'}{calc.weightG ? ` · ${fmt.grams(calc.weightG)}` : ''}</span>
          </h2>
          <div className="text-[1.75rem] font-semibold num mb-2">{calc.perServing.energy !== undefined ? fmt.energy(calc.perServing.energy) : '?'}</div>
          <NutrientRows nutrients={calc.perServing} flags={calc.flags} codes={CORE_CODES} />
        </div>
      )}
      {!ings.length && <p className="small muted mb-3">{t('recipe.empty')}</p>}

      <button className="btn primary mb-2" data-tour="recipe-save" onClick={save} disabled={busy || !name.trim() || !servings || !ings.some((i) => i.amount)}>{t('common.save')}</button>
      {recipe && <button className="btn mb-2" onClick={() => router.push(`/recipes/new?copy=${recipe.id}`)}><Icon name="copy" /> {t('common.duplicate')}</button>}
      {recipe && <button className="btn danger" onClick={remove}><Icon name="trash" /> {t('common.delete')}</button>}
      <FoodPicker open={picking} onClose={() => { setPicking(false); setPlacing(null) }} onPick={add} initialQuery={placing?.query ?? ''} scan />
    </>
  )
}
