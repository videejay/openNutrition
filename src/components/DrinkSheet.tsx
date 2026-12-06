'use client'
// Log a drink: pick what (water first), how much (one-tap sizes or the stepper), done. Preset
// drinks with sugar, caffeine or alcohol are logged as estimates; a scanned product is exact.
import Link from 'next/link'
import { useState } from 'react'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { Sheet, Stepper, toast, errorText } from './ui'
import { api, invalidate } from '@/lib/client/api'
import { DRINKS, drinkEntry, isPlain, type DrinkKind } from '@/lib/client/drinks'
import type { MessageKey } from '@/i18n'

export function DrinkSheet({ open, onClose, date }: { open: boolean; onClose: () => void; date: string }) {
  const { t, fmt } = useApp()
  const [kind, setKind] = useState<DrinkKind>(DRINKS[0])
  const [ml, setMl] = useState<number | null>(250)
  const [busy, setBusy] = useState(false)
  const name = (d: DrinkKind) => t(`drinks.kind.${d.id}` as MessageKey)
  const per = (c: 'energy' | 'sugars' | 'alcohol' | 'caffeine') => (kind.per100[c] !== undefined && ml ? (kind.per100[c]! * ml) / 100 : undefined)

  async function log() {
    if (!ml) return
    setBusy(true)
    try {
      await api('/api/v1/diary/entries', { body: drinkEntry(kind, ml, date, name(kind), t('drinks.attribution')) })
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
      toast(t('drinks.logged', { ml: fmt.volume(ml), name: name(kind) }))
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('drinks.add')}>
      <div className="dk-grid" role="radiogroup" aria-label={t('drinks.what')}>
        {DRINKS.map((d) => (
          <button
            key={d.id}
            role="radio"
            aria-checked={kind.id === d.id}
            className={'dk' + (kind.id === d.id ? ' on' : '')}
            onClick={() => {
              setKind(d)
              setMl(d.sizes.includes(ml ?? 0) ? ml : d.sizes[Math.min(1, d.sizes.length - 1)])
            }}
          >
            <span className="dk-i" style={{ '--tint': d.tint } as React.CSSProperties}><Icon name={d.icon} /></span>
            <span className="dk-n">{name(d)}</span>
          </button>
        ))}
      </div>

      <div className="chips fs-quick" role="group" aria-label={t('food.quickAmounts')}>
        {kind.sizes.map((s) => (
          <button key={s} className={'chip' + (ml === s ? ' on' : '')} onClick={() => setMl(s)}>
            {fmt.volume(s)}
          </button>
        ))}
      </div>
      <div className="mb-3"><Stepper value={ml === null ? null : fmt.fromMl(ml)} onChange={(v) => setMl(v === null ? null : Math.round(fmt.toMl(v)))} step={fmt.volumeUnit === 'ml' ? (kind.sizes[0] <= 40 ? 10 : 50) : 1} min={0} max={fmt.fromMl(5000)} unit={fmt.volumeUnit} ariaLabel={t('drinks.amount')} /></div>

      {!isPlain(kind) && (
        <div className="fs-sum !py-3">
          <div className="fs-macros !grid-cols-3">
            {(['energy', 'sugars', (kind.per100.alcohol ?? 0) > 0 ? 'alcohol' : (kind.per100.caffeine ?? 0) > 0 ? 'caffeine' : 'alcohol'] as const).map((c) => {
              const v = per(c)
              return (
                <div key={c} className="fs-macro" style={{ '--c': c === 'alcohol' ? 'var(--purple)' : c === 'sugars' ? 'var(--orange)' : c === 'caffeine' ? '#a2785c' : 'var(--label-3)' } as React.CSSProperties}>
                  <span className="fs-macro-v num">{v === undefined ? '0' : c === 'energy' ? fmt.energyNum(v) : fmt.num(v, v < 10 ? 1 : 0)}<small> {c === 'energy' ? fmt.energyUnit : c === 'caffeine' ? 'mg' : 'g'}</small></span>
                  <span className="fs-macro-l">{t(`nutrient.${c}` as MessageKey)}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {!isPlain(kind) && (
        <p className="small muted mb-2">
          {t('drinks.estimateHint')} <Link href={`/scan?date=${date}&meal=drinks`} className="text-acc-ink">{t('drinks.scanInstead')}</Link>
        </p>
      )}
      <div className="sheet-foot">
        <button className="btn primary" disabled={busy || !ml} onClick={log}>
          <Icon name={kind.icon} /> {t('drinks.log', { ml: fmt.volume(ml ?? 0) })}
        </button>
      </div>
    </Sheet>
  )
}

/** One tap: a glass of water of `ml`. */
export async function quickWater(ml: number, date: string, t: (k: MessageKey, v?: Record<string, string | number>) => string) {
  await api('/api/v1/diary/entries', { body: drinkEntry(DRINKS[0], ml, date, t('drinks.kind.water'), t('drinks.attribution')) })
  invalidate('/api/v1/diary/', '/api/v1/analytics/')
}
