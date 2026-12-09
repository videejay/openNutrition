'use client'
// "2 eggs, a banana and 200 g skyr": type it or say it, check what we found, log it all at once.
// With an AI provider set up, the model reads the words (any wording, amounts guessed where none
// are given) and the catalogue supplies the nutrients; a food the catalogue does not have is
// logged with the model's own estimate. Without one it is plain search: instant, on any server.
import { uuid } from '@/lib/client/uuid'
import { useRouter } from 'next/navigation'
import { useState, useSyncExternalStore } from 'react'
import { useApp } from './AppProvider'
import { FoodPicker } from './FoodPicker'
import { sheetFoodFromFood } from './FoodSheet'
import Icon from './Icon'
import { NumberInput, Sheet, toast, errorText } from './ui'
import { defaultAmount, unitOptions } from './units'
import { api, invalidate, useApi } from '@/lib/client/api'
import { localISO } from '@/lib/client/format'
import { foodName } from '@/lib/client/foodName'
import { nutrientsFor } from '@/lib/nutrients/calc'
import type { Food } from '@/lib/client/types'
import { speechLocale } from '@/i18n/locales'
import { aiPrompt, parsePasted } from '@/lib/aiText'
import { copyText } from '@/lib/client/clipboard'

interface Item {
  key: string
  line: string
  query: string
  food: Food | null
  amount: number | null
  unit: string
  on: boolean
  /** the AI's own numbers for the whole amount, for a food the catalogue does not have */
  estimate?: { name: string; grams: number | null; nutrients: Record<string, number> } | null
  /** from an answer pasted out of the person's own AI chat */
  pasted?: boolean
}

type Recognition = { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void; stop: () => void }
const speechCtor = (): (new () => Recognition) | null => {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function DescribeSheet({ open, onClose, date, meal }: { open: boolean; onClose: () => void; date: string; meal: string }) {
  const { t } = useApp()
  return (
    <Sheet open={open} onClose={onClose} title={t('describe.title')}>
      {open && <DescribeBody onClose={onClose} date={date} meal={meal} />}
    </Sheet>
  )
}

function DescribeBody({ onClose, date, meal }: { onClose: () => void; date: string; meal: string }) {
  const { t, fmt, user } = useApp()
  const router = useRouter()
  const imperial = user.unitSystem === 'imperial'
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState<Recognition | null>(null)
  const [placing, setPlacing] = useState<Item | null>(null)
  // was the list in front of the person worked out by the AI? Then every amount is a guess.
  const [byAi, setByAi] = useState(false)
  const status = useApi<{ enabled: boolean; available: boolean; consentRequired: boolean }>('/api/v1/ai/status')
  const aiOn = !!status.data?.enabled && status.data.available && !status.data.consentRequired
  const canSpeak = useSyncExternalStore(() => () => {}, () => !!speechCtor(), () => false)

  function listen() {
    if (listening) return listening.stop()
    const Ctor = speechCtor()
    if (!Ctor) return
    const r = new Ctor()
    r.lang = speechLocale(user.locale)
    r.interimResults = false
    r.onresult = (e) => setText((s) => [s, e.results[0][0].transcript].filter(Boolean).join(', '))
    r.onend = () => setListening(null)
    r.onerror = () => setListening(null)
    setListening(r)
    r.start()
  }

  async function find() {
    // an answer pasted from the person's own AI chat: its numbers as they are, no search, no AI here
    const pasted = parsePasted(text)
    if (pasted) {
      setByAi(false)
      setItems(pasted.map((p) => ({ key: uuid(), line: p.name, query: p.name, food: null, amount: null, unit: 'serving', on: true, pasted: true, estimate: { name: p.name, grams: p.grams, nutrients: p.nutrients } })))
      return
    }
    setBusy(true)
    try {
      const r = await api<{ items: Omit<Item, 'key' | 'on'>[]; ai?: boolean; aiError?: string | null }>('/api/v1/foods/describe', { body: { text, ai: aiOn } })
      setByAi(!!r.ai)
      if (aiOn && !r.ai) toast(t('describe.aiFailed'), true)
      setItems(r.items.map((i) => ({ ...i, key: uuid(), on: !!i.food || !!i.estimate, amount: i.amount ?? (i.food ? defaultAmount(sheetFoodFromFood(i.food).basis, imperial).amount : null), unit: i.food && i.amount === null ? defaultAmount(sheetFoodFromFood(i.food).basis, imperial).unit : i.unit })))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  const energyOf = (i: Item) => {
    if (!i.food) return i.estimate?.nutrients
    if (!i.amount) return undefined
    try {
      return nutrientsFor(sheetFoodFromFood(i.food).basis, { amount: i.amount, unit: i.unit }).nutrients
    } catch {
      return undefined
    }
  }
  const chosen = (items ?? []).filter((i) => i.on && (i.food ? i.amount : i.estimate))
  const kcal = chosen.reduce((a, i) => a + (energyOf(i)?.energy ?? 0), 0)

  async function logAll() {
    setBusy(true)
    try {
      for (const i of chosen) {
        if (i.food) await api('/api/v1/diary/entries', { hint: { name: i.food.name, nutrients: energyOf(i) }, body: { date, mealSlot: meal, foodId: i.food.id, amount: i.amount, unit: i.unit, sourceKind: 'search', estimated: byAi } })
        // not in the catalogue: the AI's numbers for the whole portion, as one estimated entry
        else await api('/api/v1/diary/entries', { hint: { name: i.estimate!.name, nutrients: i.estimate!.nutrients }, body: { date, mealSlot: meal, custom: { name: i.estimate!.name, nutrients: i.estimate!.nutrients }, amount: 1, unit: 'serving', sourceKind: 'custom', estimated: true } })
      }
      invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/analytics/')
      toast(t('add.multiLogged', { n: chosen.length }))
      onClose()
      router.push(date === localISO() ? '/' : `/?date=${date}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  async function copyPrompt() {
    let language = 'English'
    try {
      language = new Intl.DisplayNames(['en'], { type: 'language' }).of(user.locale) ?? language
    } catch {}
    const ok = await copyText(aiPrompt(language))
    toast(ok ? t('describe.promptCopied') : t('common.copyFailed'), !ok)
  }
  const set = (key: string, patch: Partial<Item>) => setItems((s) => s?.map((x) => (x.key === key ? { ...x, ...patch } : x)) ?? s)

  return (
    <>
      <div className="relative">
        <textarea className="field on2 desc-in" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('describe.placeholder')} aria-label={t('describe.title')} />
      </div>
      <div className="flex gap-2 mt-2">
        {canSpeak && (
          <button className={'btn tinted !w-auto px-4' + (listening ? ' mic-on' : '')} onClick={listen} aria-label={t('describe.speak')} aria-pressed={!!listening}>
            <Icon name="mic" />
          </button>
        )}
        <button className="btn tinted" disabled={busy || text.trim().length < 2} onClick={() => void find()}>{busy && !items ? t(aiOn ? 'describe.thinking' : 'common.loading') : t(aiOn ? 'describe.findAi' : 'describe.find')}</button>
      </div>
      <p className="small muted mt-2">{t(aiOn ? 'describe.hintAi' : 'describe.hint')}</p>
      {!items && (
        <div className="flex items-center gap-2 mt-2">
          <span className="small muted flex-1">{t('describe.pasteHint')}</span>
          <button type="button" className="btn tinted xs !w-auto shrink-0" onClick={() => void copyPrompt()}><Icon name="copy" /> {t('describe.copyPrompt')}</button>
        </div>
      )}

      {items && (
        <section className="sect-b !bg-surface mt-3" aria-label={t('describe.found')}>
          {items.map((i) => (
            <div key={i.key} className="desc-row">
              {i.food ? (
                <>
                  <input type="checkbox" checked={i.on} onChange={(e) => set(i.key, { on: e.target.checked })} aria-label={i.food.name} />
                  <span className="min-w-0">
                    <span className="block truncate">{foodName(i.food, user.locale)}</span>
                    <span className="block small muted truncate">“{i.line}”</span>
                  </span>
                  <span className="desc-amt">
                    <NumberInput className="field on2 !w-24" value={i.amount} onChange={(v) => set(i.key, { amount: v })} ariaLabel={t('food.amount')} />
                    <select className="field on2 flex-1 min-w-0" value={i.unit} onChange={(e) => set(i.key, { unit: e.target.value })} aria-label={t('food.unit')}>
                      {unitOptions(sheetFoodFromFood(i.food).basis, t, imperial).map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <span className="num small muted whitespace-nowrap">{energyOf(i)?.energy !== undefined ? fmt.energyNum(energyOf(i)!.energy!) : '?'}</span>
                  </span>
                </>
              ) : i.estimate ? (
                <>
                  <input type="checkbox" checked={i.on} onChange={(e) => set(i.key, { on: e.target.checked })} aria-label={i.estimate.name} />
                  <span className="min-w-0">
                    <span className="block truncate">{i.estimate.name}</span>
                    <span className="block small muted truncate">{t(i.pasted ? 'describe.pasted' : 'describe.estimate')}{i.estimate.grams ? ` · ${fmt.num(i.estimate.grams, 0)} g` : ''}</span>
                  </span>
                  <span className="desc-amt">
                    <button className="btn tinted xs" onClick={() => setPlacing(i)}>{t('recipe.find')}</button>
                    <span className="num small muted whitespace-nowrap ms-auto">{fmt.energyNum(i.estimate.nutrients.energy ?? 0)}</span>
                  </span>
                </>
              ) : (
                <>
                  <Icon name="magnifier" />
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="flex-1 truncate miss">{t('describe.notFound', { line: i.line })}</span>
                    <button className="btn tinted xs" onClick={() => setPlacing(i)}>{t('recipe.find')}</button>
                  </span>
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {items && (
        <div className="sheet-foot">
          <button className="btn primary" disabled={busy || !chosen.length} onClick={() => void logAll()}>
            {t('add.multiLog', { n: chosen.length, kcal: `${fmt.energyNum(kcal)} ${fmt.energyUnit}` })}
          </button>
        </div>
      )}
      <FoodPicker
        open={!!placing}
        onClose={() => setPlacing(null)}
        initialQuery={placing?.query ?? ''}
        onPick={(f) => {
          const d = defaultAmount(sheetFoodFromFood(f).basis, imperial)
          // with the AI's weight for it, when the food found can be measured in grams
          const g = placing?.estimate?.grams && sheetFoodFromFood(f).basis.basisUnit === 'g' ? Math.round(placing.estimate.grams) : null
          if (placing) set(placing.key, { food: f, on: true, amount: g ?? d.amount, unit: g ? 'g' : d.unit })
          setPlacing(null)
        }}
      />
    </>
  )
}
