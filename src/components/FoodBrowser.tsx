'use client'
// One place to find food, used twice: the Foods tab (browse, then log to the meal of the hour)
// and "add to a meal" (the meal is set). Search sits on top and searches as you type; without a
// query the lists below show what is quick to reach: recent, favourites, recipes, saved meals,
// own products and the catalogue's categories.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useApp } from './AppProvider'
import { SwipeRow } from './SwipeRow'
import { FoodRow } from './FoodRow'
import { DescribeSheet } from './DescribeSheet'
import { FoodSheet, logLast, sheetFoodFromFood, type SheetFood } from './FoodSheet'
import Icon from './Icon'
import { Empty, ErrorBox, NumberInput, Segmented, Sheet, Skeleton, toast, errorText, Tip } from './ui'
import { api, ApiError, invalidate, useApi } from '@/lib/client/api'
import { localISO } from '@/lib/client/format'
import { nutrientsFor } from '@/lib/nutrients/calc'
import { portionFor } from './units'
import type { Food, Totals } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import { catLabel } from '@/lib/client/categories'

type View = 'recent' | 'favourites' | 'recipes' | 'meals' | 'mine' | 'categories'

interface RecipeDto {
  id: string
  name: string
  servings: number
  nutrition: { perServing: Food['nutrients']; weightG: number | null; flags: Food['nutrientFlags'] }
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v)
  useEffect(() => {
    const id = setTimeout(() => setD(v), ms)
    return () => clearTimeout(id)
  }, [v, ms])
  return d
}

export function FoodBrowser({ mode, date, meal }: { mode: 'log' | 'browse'; date: string; meal: string }) {
  const { t } = useApp()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [view, setView] = useState<View>(mode === 'browse' ? 'categories' : 'recent')
  const [selected, setSelected] = useState<{ food: SheetFood; kind: string } | null>(null)
  const [quick, setQuick] = useState(false)
  const [averaging, setAveraging] = useState(false)
  const [describing, setDescribing] = useState(false)
  // several foods at once: tap to tick, then one Log button
  const [multi, setMulti] = useState(false)
  const [byProtein, setByProtein] = useState(false)
  const [picked, setPicked] = useState<Food[]>([])
  // Recent in two orders: the latest first, or what you log most often (#61, in a meal: that meal)
  const [often, setOftenState] = useState(() => typeof window !== 'undefined' && localStorage.getItem('on.recentOrder') === 'often')
  const setOften = (v: boolean) => {
    setOftenState(v)
    localStorage.setItem('on.recentOrder', v ? 'often' : 'latest')
  }
  const favs = useApi<{ items: Food[] }>('/api/v1/favourites')
  const favIds = new Set(favs.data?.items.map((f) => f.id))
  const dq = useDebounced(q.trim(), 220)
  const searching = dq.length >= 2 || !!category
  const pick = (f: Food, kind: string) => {
    if (multi) setPicked((p) => (p.some((x) => x.id === f.id) ? p.filter((x) => x.id !== f.id) : [...p, f]))
    else setSelected({ food: sheetFoodFromFood(f), kind })
  }
  const pickedIds = multi ? new Set(picked.map((f) => f.id)) : null
  const qs = `?date=${date}&meal=${meal}`

  const views: { value: View; label: string }[] =
    mode === 'browse'
      ? [
          { value: 'categories', label: t('foods.view.categories') },
          { value: 'recent', label: t('add.tab.recent') },
          { value: 'favourites', label: t('add.tab.favourites') },
          { value: 'recipes', label: t('add.tab.recipes') },
          { value: 'mine', label: t('foods.view.mine') },
        ]
      : [
          { value: 'recent', label: t('add.tab.recent') },
          { value: 'favourites', label: t('add.tab.favourites') },
          { value: 'recipes', label: t('add.tab.recipes') },
          { value: 'meals', label: t('add.tab.meals') },
        ]

  return (
    <>
      <div className="fb-search" data-tour="add-search">
        <span className="fb-search-i"><Icon name="magnifier" /></span>
        <input
          className="field"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoFocus={mode === 'log'}
          placeholder={t('add.searchPlaceholder')}
          aria-label={t('add.searchPlaceholder')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q && (
          <button className="fb-clear" onClick={() => setQ('')} aria-label={t('common.clear')}>
            <Icon name="xmark" />
          </button>
        )}
      </div>

      {!searching && (
        <div className="fb-actions" data-tour="add-actions">
          <Link href={`/scan${qs}`} className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--orange)' } as React.CSSProperties}><Icon name="barcode" /></span>{t('dash.quick.scan')}</Link>
          {mode === 'log' ? (
            <>
              <Link href={`/photo${qs}`} className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--purple)' } as React.CSSProperties}><Icon name="camera" /></span>{t('dash.quick.photo')}</Link>
              <button onClick={() => setDescribing(true)} className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--pink, #ff375f)' } as React.CSSProperties}><Icon name="mic" /></span>{t('describe.short')}</button>
              <button onClick={() => setQuick(true)} className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="bolt" /></span>{t('add.tab.quick')}</button>
              {meal !== 'drinks' && <button onClick={() => setAveraging(true)} className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="clock" /></span>{t('avg.short')}</button>}
            </>
          ) : (
            <>
              <Link href="/recipes/new" className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="book" /></span>{t('add.newRecipe')}</Link>
              <Link href="/contribute" className="fb-action"><span className="qa-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="plusCircle" /></span>{t('foods.addProduct')}</Link>
            </>
          )}
        </div>
      )}

      {(mode === 'log' || searching) && (
        <div className="mb-3 flex gap-2 flex-wrap">
          {mode === 'log' && (
            <button className={'chip inline-flex items-center gap-1.5' + (multi ? ' on' : '')} aria-pressed={multi} onClick={() => { setMulti(!multi); setPicked([]) }}>
              <Icon name="checkCircle" /> {t('add.multi')}
            </button>
          )}
          {searching && (
            <button className={'chip inline-flex items-center gap-1.5' + (byProtein ? ' on' : '')} aria-pressed={byProtein} onClick={() => setByProtein(!byProtein)}>
              <Icon name="drumstick" /> {t('add.byProtein')}
            </button>
          )}
        </div>
      )}

      {category && (
        <div className="mb-3">
          <button className="chip on inline-flex items-center gap-1.5" onClick={() => setCategory(null)}>
            {catLabel(t, category)} <Icon name="xmark" />
          </button>
        </div>
      )}

      {searching ? (
        <SearchResults q={dq} category={category} byProtein={byProtein} onPick={(f) => pick(f, 'search')} pickedIds={pickedIds} />
      ) : (
        <>
          <div className="seg-range" data-tour="add-tabs">
            <Segmented value={view} onChange={setView} options={views.map((v) => ({ value: v.value, label: <span className="text-[0.8125rem]">{v.label}</span> }))} />
          </div>
          {view === 'categories' && <Categories onPick={setCategory} />}
          {view === 'recent' && <Tip id="swipe-food" icon="plus">{t('tip.swipeFood')}</Tip>}
          {view === 'recent' && (
            <div className="chips mb-2" role="group" aria-label={t('add.order')}>
              <button type="button" className={'chip' + (often ? '' : ' on')} aria-pressed={!often} onClick={() => setOften(false)}>{t('add.order.latest')}</button>
              <button type="button" className={'chip' + (often ? ' on' : '')} aria-pressed={often} onClick={() => setOften(true)}>{t('add.order.often')}</button>
            </div>
          )}
          {view === 'recent' && (
            <FoodList
              key={often ? 'often' : 'latest'}
              path={often ? `/api/v1/foods/frequent?today=${localISO()}${mode === 'log' && meal !== 'drinks' ? `&meal=${meal}` : ''}` : '/api/v1/foods/recent'}
              favIds={favIds}
              empty={often ? t(mode === 'log' ? 'add.noFrequentMeal' : 'add.noFrequent') : t('add.noRecent')}
              icon={often ? 'chartLine' : 'history'}
              onPick={(f) => pick(f, 'recent')}
              pickedIds={pickedIds}
              onQuick={(f) => void logLast(f, date, meal, t).catch((e) => toast(errorText(e, t), true))}
            />
          )}
          {view === 'favourites' && <FoodList path="/api/v1/favourites" favIds={favIds} empty={t('add.noFavourites')} icon="star" onPick={(f) => pick(f, 'favourite')} pickedIds={pickedIds} />}
          {view === 'mine' && <FoodList path="/api/v1/foods?mine=true&pageSize=50" favIds={favIds} empty={t('foods.noMine')} icon="plusCircle" onPick={(f) => pick(f, 'search')} action={<Link href="/contribute" className="btn tinted sm">{t('foods.addProduct')}</Link>} />}
          {view === 'recipes' && <Recipes onPick={(food) => setSelected({ food, kind: 'recipe' })} />}
          {view === 'meals' && <SavedMeals date={date} meal={meal} />}
        </>
      )}

      <FoodSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        food={selected?.food ?? null}
        date={date}
        meal={meal}
        sourceKind={selected?.kind}
        favourite={selected?.food.foodId ? favIds.has(selected.food.foodId) : false}
      />
      <QuickSheet open={quick} onClose={() => setQuick(false)} date={date} meal={meal} />
      <AverageSheet open={averaging} onClose={() => setAveraging(false)} date={date} meal={meal} />
      <DescribeSheet open={describing} onClose={() => setDescribing(false)} date={date} meal={meal} />
      {multi && picked.length > 0 && <MultiBar picked={picked} date={date} meal={meal} onDone={() => { setPicked([]); setMulti(false) }} />}
    </>
  )
}

/** The bar under a multi-pick: what the ticked foods add up to, and one button to log them all. */
function MultiBar({ picked, date, meal, onDone }: { picked: Food[]; date: string; meal: string; onDone: () => void }) {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const imperial = user.unitSystem === 'imperial'
  const rows = picked.map((f) => {
    const b = sheetFoodFromFood(f).basis
    const p = portionFor(b, f.last, imperial)
    let nutrients
    try {
      nutrients = nutrientsFor(b, p).nutrients
    } catch {
      nutrients = undefined
    }
    return { f, p, nutrients }
  })
  const known = rows.every((r) => r.nutrients?.energy !== undefined)
  const kcal = rows.reduce((a, r) => a + (r.nutrients?.energy ?? 0), 0)
  async function logAll() {
    setBusy(true)
    try {
      // one after the other, through the same queue as single logs (works offline too)
      for (const r of rows) await api('/api/v1/diary/entries', { hint: { name: r.f.name, nutrients: r.nutrients }, body: { date, mealSlot: meal, foodId: r.f.id, amount: r.p.amount, unit: r.p.unit, sourceKind: r.f.last ? 'recent' : 'search' } })
      invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/analytics/')
      toast(t('add.multiLogged', { n: rows.length }))
      onDone()
      router.push(date === localISO() ? '/' : `/?date=${date}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="multi-bar" role="region" aria-label={t('add.multi')}>
      <button className="btn primary" disabled={busy} onClick={logAll}>
        {busy ? t('common.loading') : t('add.multiLog', { n: rows.length, kcal: `${known ? '' : '≥ '}${fmt.energyNum(kcal)} ${fmt.energyUnit}` })}
      </button>
      <p className="small muted text-center mt-1.5">{t('add.multiHint')}</p>
    </div>
  )
}

/** Foods whose name or brand contains every word of the query (accents ignored), without repeats. */
function localMatches(q: string, list: Food[]): Food[] {
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const words = norm(q).split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  return list.filter((f) => {
    if (seen.has(f.id)) return false
    seen.add(f.id)
    const hay = norm(`${f.name} ${f.brand ?? ''}`)
    return words.every((w) => hay.includes(w))
  })
}

function SearchResults({ q, category, byProtein, onPick, pickedIds }: { q: string; category: string | null; byProtein?: boolean; onPick: (f: Food) => void; pickedIds?: Set<string> | null }) {
  const { t, user } = useApp()
  const [page, setPage] = useState(1)
  const [seen, setSeen] = useState(q + '|' + category + '|' + byProtein)
  const [online, setOnline] = useState<{ provider: string; items: Food[]; country?: string | null } | null>(null)
  const [onlineBusy, setOnlineBusy] = useState(false)
  const [onlineError, setOnlineError] = useState<ApiError | null>(null)
  // a new query starts again on page one, without the previous online results
  if (seen !== q + '|' + category + '|' + byProtein) {
    setSeen(q + '|' + category + '|' + byProtein)
    setPage(1)
    setOnline(null)
    setOnlineError(null)
  }
  const path = `/api/v1/foods?q=${encodeURIComponent(q)}&page=${page}${q.length >= 2 ? '&remember=1' : ''}${category ? `&category=${encodeURIComponent(category)}` : ''}${byProtein ? '&sort=protein' : ''}`
  const res = useApi<{ items: Food[]; hasMore: boolean }>(path)
  const sources = useApi<{ sources: { id: string; live: boolean }[] }>('/api/v1/sources')
  const live = (id: string) => !!sources.data?.sources.find((s) => s.id === id && s.live)
  // offline the catalogue is out of reach: search what this device has seen instead
  const offline = !!res.error?.offline
  const recent = useApi<{ items: Food[] }>(offline ? '/api/v1/foods/recent' : null)
  const favs = useApi<{ items: Food[] }>(offline ? '/api/v1/favourites' : null)
  const local = offline ? localMatches(q, [...(favs.data?.items ?? []), ...(recent.data?.items ?? [])]) : []

  // a preferred country (#59): Open Food Facts can stay in it, or search everywhere as before
  const country = user.settings.offCountry ?? null
  const countryName = country ? new Intl.DisplayNames([user.locale], { type: 'region' }).of(country) ?? country : null
  async function searchOnline(provider: 'off' | 'usda', inCountry = false) {
    setOnlineBusy(true)
    setOnlineError(null)
    try {
      const r = await api<{ items: Food[] }>('/api/v1/foods/external-search', { body: { provider, q, inCountry } })
      setOnline({ provider, items: r.items, country: inCountry ? countryName : null })
    } catch (e) {
      setOnlineError(e as ApiError)
    } finally {
      setOnlineBusy(false)
    }
  }

  return (
    <>
      {res.error && !offline && <ErrorBox error={res.error} onRetry={res.reload} t={t} />}
      {offline && (
        <>
          <div className="banner"><Icon name="cloudSlash" /><span>{t('foods.offlineSearch')}</span></div>
          {local.length > 0 ? (
            <section className="sect-b mb-3">{local.map((f) => <FoodRow key={f.id} food={f} onClick={() => onPick(f)} checked={pickedIds ? pickedIds.has(f.id) : undefined} />)}</section>
          ) : (
            <Empty icon="magnifier" title={t('add.noResults')}>{t('foods.offlineNone')}</Empty>
          )}
        </>
      )}
      {!res.data && !res.error && <><Skeleton h={56} /><Skeleton h={56} /><Skeleton h={56} /></>}
      {res.data && res.data.items.length > 0 && (
        <section className="sect-b mb-3" aria-label={t('add.tab.search')}>
          {res.data.items.map((f) => <FoodRow key={f.id} food={f} onClick={() => onPick(f)} checked={pickedIds ? pickedIds.has(f.id) : undefined} showDensity={byProtein} />)}
          {res.data.hasMore && (
            <button className="lrow tap acc justify-center" onClick={() => setPage((p) => p + 1)}>
              <span className="lrow-t">{t('foods.more')}</span>
            </button>
          )}
        </section>
      )}
      {page > 1 && (
        <button className="btn plain sm mb-3" onClick={() => setPage((p) => p - 1)}><Icon name="chevronLeft" /> {t('foods.previous')}</button>
      )}
      {res.data && res.data.items.length === 0 && <Empty icon="magnifier" title={t('add.noResults')}>{q.length >= 2 ? t('foods.noResultsHint') : null}</Empty>}

      {q.length >= 2 && res.data && (
        <div className="sect-b mt-1">
          {live('off') && countryName && (
            <button className="lrow tap" onClick={() => searchOnline('off', true)} disabled={onlineBusy}>
              <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="mapPin" /></span>
              <span className="lrow-m"><span className="lrow-t">{onlineBusy ? t('common.loading') : t('add.searchIn', { country: countryName })}</span></span>
              <span className="lrow-c"><Icon name="chevronRight" /></span>
            </button>
          )}
          {live('off') && (
            <button className="lrow tap" onClick={() => searchOnline('off')} disabled={!!onlineBusy}>
              <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="globe" /></span>
              <span className="lrow-m"><span className="lrow-t">{onlineBusy && !countryName ? t('common.loading') : countryName ? t('add.searchEverywhere') : t('add.searchOnline')}</span><span className="lrow-s">{t('add.searchOnlineHint')}</span></span>
              <span className="lrow-c"><Icon name="chevronRight" /></span>
            </button>
          )}
          {live('usda') && (
            <button className="lrow tap" onClick={() => searchOnline('usda')} disabled={!!onlineBusy}>
              <span className="lrow-i" style={{ '--tint': 'var(--indigo)' } as React.CSSProperties}><Icon name="globe" /></span>
              <span className="lrow-m"><span className="lrow-t">{t('add.searchUsda')}</span></span>
              <span className="lrow-c"><Icon name="chevronRight" /></span>
            </button>
          )}
          <Link className="lrow tap" href={`/contribute?name=${encodeURIComponent(q)}`}>
            <span className="lrow-i" style={{ '--tint': 'var(--teal)' } as React.CSSProperties}><Icon name="plusCircle" /></span>
            <span className="lrow-m"><span className="lrow-t">{t('add.contribute')}</span></span>
            <span className="lrow-c"><Icon name="chevronRight" /></span>
          </Link>
        </div>
      )}
      {onlineError && <div className="mt-3"><ErrorBox error={onlineError} t={t} /></div>}
      {online && (
        <>
          <div className="sec-t"><span>{t('add.onlineResults')}</span><span>{t(`source.${online.provider}` as MessageKey)}{online.country ? ` · ${online.country}` : ''}</span></div>
          {online.items.length === 0 ? <Empty icon="globe" title={t('add.noResults')} /> : <section className="sect-b">{online.items.map((f) => <FoodRow key={f.id} food={f} onClick={() => onPick(f)} checked={pickedIds ? pickedIds.has(f.id) : undefined} />)}</section>}
        </>
      )}
    </>
  )
}

function FoodList({ path, empty, icon, onPick, onQuick, action, favIds, pickedIds }: { path: string; empty: string; icon: string; onPick: (f: Food) => void; onQuick?: (f: Food) => void; action?: React.ReactNode; favIds?: Set<string>; pickedIds?: Set<string> | null }) {
  const { t } = useApp()
  async function toggleFav(f: Food) {
    const on = !favIds?.has(f.id)
    try {
      await api(`/api/v1/favourites/${f.id}`, { method: on ? 'PUT' : 'DELETE' })
      invalidate('/api/v1/favourites')
      toast(on ? t('food.favAdded', { name: f.name }) : t('food.favRemoved', { name: f.name }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  const r = useApi<{ items: Food[] }>(path)
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} t={t} />
  if (!r.data) return <><Skeleton h={56} /><Skeleton h={56} /></>
  if (!r.data.items.length) return <Empty icon={icon} title={empty} action={action} />
  // swipe: toward the end logs it again (recent foods), toward the start (un)marks a favourite
  return (
    <section className="sect-b">
      {r.data.items.map((f, idx) => (
        <SwipeRow
          key={f.id}
          peek={idx === 0 && onQuick ? 'food' : undefined}
          onCopy={onQuick && f.last ? () => onQuick(f) : undefined}
          copyIcon="plus"
          copyLabel={t('add.logShort')}
          onDelete={() => void toggleFav(f)}
          deleteIcon={favIds?.has(f.id) ? 'star' : 'starFill'}
          deleteLabel={favIds?.has(f.id) ? t('food.unfavourite') : t('food.favourite')}
          deleteTone="yellow"
        >
          <FoodRow food={f} onClick={() => onPick(f)} onQuick={onQuick && (() => onQuick(f))} checked={pickedIds ? pickedIds.has(f.id) : undefined} />
        </SwipeRow>
      ))}
    </section>
  )
}

const CAT_ICON: [RegExp, string, string][] = [
  [/vegetable/i, 'carrot', 'var(--green)'],
  [/fruit/i, 'apple', 'var(--red)'],
  [/dairy|milk|cheese/i, 'milk', 'var(--blue)'],
  [/egg/i, 'egg', 'var(--yellow)'],
  [/cereal|grain|pasta/i, 'wheat', 'var(--yellow)'],
  [/baked|bread/i, 'wheat', 'var(--orange)'],
  [/legume/i, 'leaf', 'var(--teal)'],
  [/nut|seed/i, 'nut', 'var(--orange)'],
  [/fish|shellfish/i, 'fish', 'var(--indigo)'],
  [/poultry/i, 'drumstick', 'var(--orange)'],
  [/beef|pork|lamb|sausage|meat/i, 'beef', 'var(--red)'],
  [/beverage|drink/i, 'cup', 'var(--teal)'],
  [/fat|oil/i, 'drop', 'var(--yellow)'],
  [/sweet|snack/i, 'cookie', 'var(--purple)'],
  [/spice|herb/i, 'leaf', 'var(--green)'],
]


function Categories({ onPick }: { onPick: (c: string) => void }) {
  const { t } = useApp()
  const r = useApi<{ items: { name: string; count: number }[] }>('/api/v1/foods/categories')
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} t={t} />
  if (!r.data) return <><Skeleton h={56} /><Skeleton h={56} /></>
  if (!r.data.items.length) return <Empty icon="leaf" title={t('foods.noCategories')} />
  return (
    <section className="sect-b">
      {r.data.items.map((c) => {
        const [, icon, tint] = CAT_ICON.find(([re]) => re.test(c.name)) ?? [null, 'utensils', 'var(--grey)']
        return (
          <button key={c.name} className="lrow tap" onClick={() => onPick(c.name)}>
            <span className="lrow-i" style={{ '--tint': tint } as React.CSSProperties}><Icon name={icon} /></span>
            <span className="lrow-m"><span className="lrow-t">{catLabel(t, c.name)}</span></span>
            <span className="lrow-v num">{c.count}</span>
            <span className="lrow-c"><Icon name="chevronRight" /></span>
          </button>
        )
      })}
    </section>
  )
}

function Recipes({ onPick }: { onPick: (f: SheetFood) => void }) {
  const { t, fmt } = useApp()
  const r = useApi<{ items: RecipeDto[] }>('/api/v1/recipes')
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} t={t} />
  if (r.data && !r.data.items.length)
    return <Empty icon="book" title={t('add.noRecipes')} action={<Link href="/recipes/new" className="btn tinted sm">{t('add.newRecipe')}</Link>}>{t('add.recipesHint')}</Empty>
  return (
    <section className="sect-b">
      {!r.data ? <Skeleton h={56} /> : r.data.items.map((x) => (
        <div key={x.id} className="lrow">
          <button
            className="lrow-m text-start"
            onClick={() =>
              onPick({
                foodId: null,
                recipeId: x.id,
                name: x.name,
                brand: null,
                source: 'recipe',
                // the server recomputes from the recipe; this basis drives the live preview
                basis: x.nutrition.weightG
                  ? { basisUnit: 'g', nutrients: Object.fromEntries(Object.entries(x.nutrition.perServing).map(([k, v]) => [k, ((v as number) * x.servings * 100) / x.nutrition.weightG!])), flags: x.nutrition.flags, servings: [{ id: 'portion', label: t('recipe.perPortion'), quantity: x.nutrition.weightG / x.servings, unit: 'g' }], defaultServingId: 'portion' }
                  : { basisUnit: 'serving', nutrients: x.nutrition.perServing, flags: x.nutrition.flags, servings: [{ id: 'portion', label: t('recipe.perPortion'), quantity: 1, unit: 'serving' }], defaultServingId: 'portion' },
                license: null,
                attribution: t('source.recipe'),
              })
            }
          >
            <span className="lrow-t">{x.name}</span>
            <span className="lrow-s">{x.nutrition.perServing.energy !== undefined ? fmt.energy(x.nutrition.perServing.energy) : '?'} · {t('recipe.perPortion')}</span>
          </button>
          <Link className="iconbtn !bg-transparent" href={`/recipes/${x.id}`} aria-label={t('common.edit')}><Icon name="pencil" /></Link>
        </div>
      ))}
      <Link href="/recipes/new" className="lrow tap acc">
        <span className="lrow-i"><Icon name="plus" /></span>
        <span className="lrow-t">{t('add.newRecipe')}</span>
      </Link>
    </section>
  )
}

function SavedMeals({ date, meal }: { date: string; meal: string }) {
  const { t, fmt } = useApp()
  const router = useRouter()
  const r = useApi<{ items: { id: string; name: string; items: unknown[]; totals: Totals }[] }>('/api/v1/saved-meals')
  async function log(id: string) {
    try {
      await api(`/api/v1/saved-meals/${id}/log`, { body: { date, mealSlot: meal } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('common.saved'))
      router.push(date === localISO() ? '/' : `/?date=${date}`)
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  async function remove(id: string, name: string) {
    if (!window.confirm(t('meals.deleteConfirm', { name }))) return
    try {
      await api(`/api/v1/saved-meals/${id}`, { method: 'DELETE' })
      invalidate('/api/v1/saved-meals')
      toast(t('common.deleted'))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }
  if (r.error) return <ErrorBox error={r.error} onRetry={r.reload} t={t} />
  if (!r.data) return <Skeleton h={56} />
  if (!r.data.items.length) return <Empty icon="bookmark" title={t('add.noMeals')}>{t('foods.mealsHint')}</Empty>
  return (
    <section className="sect-b">
      {r.data.items.map((m) => (
        <div key={m.id} className="lrow">
          <span className="lrow-m">
            <span className="lrow-t">{m.name}</span>
            <span className="lrow-s">{t('dash.entries', { n: m.items.length })}{m.totals.totals.energy !== undefined ? ` · ${fmt.energy(m.totals.totals.energy)}` : ''}</span>
          </span>
          <button className="iconbtn !bg-transparent" onClick={() => remove(m.id, m.name)} aria-label={t('common.delete')}><Icon name="trash" /></button>
          <button className="btn tinted xs" onClick={() => log(m.id)}>{t('add.logMeal')}</button>
        </div>
      ))}
    </section>
  )
}

/**
 * "My average dinner": for a meal that was not tracked. Shows what this meal usually is for this
 * person (or, with too little history, a usual share of their day) and logs it as an estimate.
 */
function AverageSheet({ open, onClose, date, meal }: { open: boolean; onClose: () => void; date: string; meal: string }) {
  const { t, user } = useApp()
  const slot = user.settings.mealSlots.find((s) => s.id === meal)?.name ?? meal
  return (
    <Sheet open={open} onClose={onClose} title={t('avg.title', { meal: slot })}>
      {open && <AverageBody onClose={onClose} date={date} meal={meal} slot={slot} />}
    </Sheet>
  )
}

type Average = { basis: 'own' | 'typical'; days: number; fromTargets: boolean; share: number; nutrients: Record<string, number> }

function AverageBody({ onClose, date, meal, slot }: { onClose: () => void; date: string; meal: string; slot: string }) {
  const { t, fmt } = useApp()
  const router = useRouter()
  const r = useApi<Average>(`/api/v1/diary/average?meal=${encodeURIComponent(meal)}&date=${date}`)
  const [busy, setBusy] = useState(false)
  const a = r.data
  async function save() {
    if (!a) return
    setBusy(true)
    try {
      const name = t('avg.title', { meal: slot })
      await api('/api/v1/diary/entries', {
        hint: { name, nutrients: a.nutrients },
        body: { date, mealSlot: meal, amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true, snapshot: { name, source: 'average', sourceId: meal, basisUnit: 'serving', nutrients: a.nutrients, servings: [{ id: 'entry', label: 'entry', quantity: 1, unit: 'serving' }], defaultServingId: 'entry' } },
      })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('add.logged', { name }))
      onClose()
      router.push(date === localISO() ? '/' : `/?date=${date}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  if (!a) return <div className="sect-b skeleton" style={{ height: 180 }} />
  const row = (k: string, label: string) =>
    a.nutrients[k] === undefined ? null : (
      <div key={k} className="lrow t-row">
        <span className="lrow-m"><span className="lrow-t">{label}</span></span>
        <span className="num">{k === 'energy' ? `${fmt.energyNum(a.nutrients[k])} ${fmt.energyUnit}` : `${fmt.num(a.nutrients[k], 0)} g`}</span>
      </div>
    )
  return (
    <>
      <p className="small muted mb-3">{a.basis === 'own' ? t('avg.own', { n: a.days, meal: slot }) : t(a.fromTargets ? 'avg.typicalTarget' : 'avg.typical', { pct: Math.round(a.share * 100), meal: slot })}</p>
      <div className="sect-b !bg-surface mb-1">
        {row('energy', t('nutrient.energy'))}
        {row('protein', t('nutrient.protein'))}
        {row('carbohydrate', t('nutrient.carbohydrate'))}
        {row('fat', t('nutrient.fat'))}
      </div>
      <p className="small muted mt-2">{t('avg.note')}</p>
      <div className="sheet-foot">
        <button className="btn primary" disabled={busy} onClick={() => void save()}>{t('food.log')}</button>
      </div>
    </>
  )
}

/** A quick entry: a name and the numbers off a menu or a packet, for the whole portion. */
function QuickSheet({ open, onClose, date, meal }: { open: boolean; onClose: () => void; date: string; meal: string }) {
  const { t, user } = useApp()
  const router = useRouter()
  const [name, setName] = useState('')
  const [vals, setVals] = useState<Record<string, number | null>>({ energy: null, protein: null, carbohydrate: null, fat: null })
  const [busy, setBusy] = useState(false)
  const kj = user.energyUnit === 'kj'
  // 4 kcal per g protein and carbs, 9 per g fat, when the energy was left empty
  // only with all three: a missing one is unknown, not zero
  const fromMacros = vals.energy === null && vals.protein !== null && vals.carbohydrate !== null && vals.fat !== null ? Math.round(vals.protein * 4 + vals.carbohydrate * 4 + vals.fat * 9) : null
  async function save() {
    const nutrients: Record<string, number> = {}
    for (const [k, v] of Object.entries(vals)) if (v !== null) nutrients[k] = k === 'energy' && kj ? v / 4.184 : v
    // only macros off a label or a menu: the energy follows from them
    if (nutrients.energy === undefined && fromMacros !== null) nutrients.energy = fromMacros
    setBusy(true)
    try {
      // no name needed: "Quick entry" is a fine label for a number off a menu
      const label = name.trim() || t('add.quickTitle')
      await api('/api/v1/diary/entries', { body: { date, mealSlot: meal, custom: { name: label, nutrients }, amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true } })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('add.logged', { name: label }))
      onClose()
      router.push(date === localISO() ? '/' : `/?date=${date}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  const field = (k: string, label: string) => (
    <label key={k} className="lrow t-row" htmlFor={'q-' + k}>
      <span className="lrow-m"><span className="lrow-t">{label}</span></span>
      <NumberInput id={'q-' + k} value={vals[k]} onChange={(v) => setVals((s) => ({ ...s, [k]: v }))} placeholder="–" className="t-in num" autoFocus={k === 'energy'} />
      <span className="t-u">{k === 'energy' ? (kj ? 'kJ' : 'kcal') : 'g'}</span>
    </label>
  )
  return (
    <Sheet open={open} onClose={onClose} title={t('add.quickTitle')}>
      <p className="small muted mb-3">{t('add.quickHint')}</p>
      <input className="field on2 mb-3" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('add.quickName')} aria-label={t('common.name')} />
      <div className="sect-b !bg-surface mb-1">
        {field('energy', t('nutrient.energy'))}
        {field('protein', t('nutrient.protein'))}
        {field('carbohydrate', t('nutrient.carbohydrate'))}
        {field('fat', t('nutrient.fat'))}
      </div>
      {fromMacros !== null && <p className="small muted mb-1">{t('add.fromMacros', { kcal: kj ? `${Math.round(fromMacros * 4.184)} kJ` : `${fromMacros} kcal` })}</p>}
      <div className="sheet-foot">
        <button className="btn primary" disabled={busy || Object.values(vals).every((v) => v === null)} onClick={save}>{t('food.log')}</button>
      </div>
    </Sheet>
  )
}
