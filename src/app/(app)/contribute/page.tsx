'use client'
// Contribute a missing product from its nutrition label. Empty fields stay unknown.
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import { defaultMeal } from '@/components/AddSheet'
import { FoodSheet, sheetFoodFromFood, type SheetFood } from '@/components/FoodSheet'
import Icon from '@/components/Icon'
import { Header, NumberInput, Segmented, toast, errorText } from '@/components/ui'
import { api, ApiError, invalidate, useApi } from '@/lib/client/api'
import { goBack, localISO } from '@/lib/client/format'
import type { Food } from '@/lib/client/types'
import type { MessageKey } from '@/i18n'
import { SODIUM_TO_SALT } from '@/lib/nutrients/units'

// EU labels state salt; we store sodium (salt / 2.5).
const FIELDS: { key: string; unit: string }[] = [
  { key: 'energy', unit: 'kcal' },
  { key: 'fat', unit: 'g' },
  { key: 'saturated_fat', unit: 'g' },
  { key: 'carbohydrate', unit: 'g' },
  { key: 'sugars', unit: 'g' },
  { key: 'fibre', unit: 'g' },
  { key: 'protein', unit: 'g' },
  { key: 'salt', unit: 'g' },
]

export default function ContributePage() {
  const { t, user } = useApp()
  const router = useRouter()
  const params = useSearchParams()
  const date = params.get('date') ?? localISO()
  const meal = params.get('meal') ?? defaultMeal(user.settings.mealSlots)
  const [name, setName] = useState(params.get('name') ?? '')
  const [brand, setBrand] = useState('')
  const [barcode, setBarcode] = useState(params.get('barcode') ?? '')
  const [basis, setBasis] = useState<'g' | 'ml'>('g')
  // labels often only state values for one serving (30 g): typed as printed, turned into per 100 on save
  const [per, setPer] = useState<'100' | 'serving'>('100')
  const [vals, setVals] = useState<Record<string, number | null>>({})
  const [servingLabel, setServingLabel] = useState('')
  const [servingSize, setServingSize] = useState<number | null>(null)
  const [pkg, setPkg] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<SheetFood | null>(null)
  // ?edit=<id>: the same form, filled with a product you added (Discord: "delete or edit custom foods")
  const editId = params.get('edit')
  // ?copy=<id>: filled with a catalogue food (say a scan with gaps), saved as a new product of your own
  const copyId = editId ? null : params.get('copy')
  const fromId = editId ?? copyId
  const existing = useApi<{ food: Food }>(fromId ? `/api/v1/foods/${fromId}` : null)
  const [filled, setFilled] = useState(!fromId)
  useEffect(() => {
    const f = existing.data?.food
    if (!f || filled) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form is filled once, after the load
    setFilled(true)
    setName(f.name)
    setBrand(f.brand ?? '')
    setBarcode(f.barcode ?? '')
    if (f.basisUnit === 'g' || f.basisUnit === 'ml') setBasis(f.basisUnit)
    const v: Record<string, number | null> = {}
    for (const fld of FIELDS) {
      const n = fld.key === 'salt' ? (f.nutrients.sodium !== undefined ? (f.nutrients.sodium / 1000) * 2.5 : undefined) : f.nutrients[fld.key as keyof typeof f.nutrients]
      v[fld.key] = n === undefined ? null : fld.key === 'energy' && user.energyUnit === 'kj' ? Math.round(n * 4.184) : Math.round(n * 100) / 100
    }
    setVals(v)
    const s = f.servings?.[0]
    if (s && s.unit !== 'serving') {
      setServingLabel(s.label)
      setServingSize(s.quantity)
    }
    setPkg(f.packageQuantity ?? null)
  }, [existing.data, filled, user.energyUnit])
  async function remove() {
    if (!editId || !window.confirm(t('common.confirmDelete'))) return
    setBusy(true)
    try {
      await api(`/api/v1/foods/${editId}`, { method: 'DELETE' })
      invalidate('/api/v1/foods', '/api/v1/favourites')
      toast(t('common.deleted'))
      // opened straight from a link there may be nothing to go back to: then Foods
      goBack(router, '/foods')
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  // read the label from a photo: the model copies the table, the person checks it
  const ai = useApi<{ enabled: boolean; consentRequired: boolean }>('/api/v1/ai/status')
  const [reading, setReading] = useState(false)
  const [readOk, setReadOk] = useState<null | { fromServing: boolean; needWeight?: boolean }>(null)
  async function readLabel(file: File) {
    setReading(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('photo', file)
      const { label } = await api<{ label: { name: string | null; brand: string | null; basisUnit: 'g' | 'ml'; nutrients: Record<string, number>; servingSize: number | null; convertedFromServing: boolean; perServing?: boolean } }>('/api/v1/ai/label', { form })
      const n = label.nutrients
      const next: Record<string, number | null> = {}
      for (const f of FIELDS) {
        const v = f.key === 'salt' ? (n.sodium !== undefined ? (n.sodium * SODIUM_TO_SALT) / 1000 : undefined) : f.key === 'energy' && n.energy !== undefined && kj ? n.energy * 4.184 : n[f.key]
        next[f.key] = v === undefined ? null : Math.round(v * 10) / 10
      }
      setVals(next)
      // values per serving without a printed weight: the form asks for the weight
      setPer(label.perServing ? 'serving' : '100')
      setBasis(label.basisUnit)
      if (!name.trim() && label.name) setName(label.name)
      if (!brand.trim() && label.brand) setBrand(label.brand)
      if (label.servingSize && !servingSize) setServingSize(label.servingSize)
      setReadOk({ fromServing: label.convertedFromServing, needWeight: !!label.perServing })
    } catch (e) {
      setError((e as ApiError).message)
    } finally {
      setReading(false)
    }
  }
  const kj = user.energyUnit === 'kj'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const nutrients: Record<string, number> = {}
    const k = per === 'serving' && servingSize ? 100 / servingSize : 1
    for (const f of FIELDS) {
      const raw = vals[f.key]
      if (raw === null || raw === undefined) continue
      const v = raw * k
      if (f.key === 'salt') nutrients.sodium = (v / 2.5) * 1000
      else if (f.key === 'energy') nutrients.energy = kj ? v / 4.184 : v
      else nutrients[f.key] = v
    }
    try {
      const r = await api<{ food: Food }>(editId ? `/api/v1/foods/${editId}` : '/api/v1/foods', {
        method: editId ? 'PUT' : 'POST',
        body: {
          name: name.trim(),
          brand: brand.trim() || null,
          barcode: barcode.trim() || null,
          basisUnit: basis,
          nutrients,
          servings: servingSize ? [{ label: servingLabel.trim() || t('food.servingLabel'), quantity: servingSize, unit: basis }] : [],
          packageQuantity: pkg,
          ...(copyId ? { copyOf: copyId } : {}),
        },
      })
      if (editId) {
        invalidate('/api/v1/foods', '/api/v1/favourites')
        toast(t('common.saved'))
        goBack(router, '/foods')
      } else setCreated(sheetFoodFromFood(r.food))
    } catch (err) {
      const ae = err as ApiError
      setError(ae.code === 'barcode_exists' ? t('contribute.exists') : ae.offline ? t('common.offline') : ae.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Header title={editId ? t('contribute.editTitle') : copyId ? t('contribute.copyTitle') : t('contribute.title')} back={{ label: t('common.back'), to: '/' }} />
      <p className="small muted mb-4">{copyId ? t('contribute.copyHint') : t('contribute.hint')}</p>
      {ai.data?.enabled && !ai.data.consentRequired && (
        <section className="card">
          <label className="btn tinted">
            <Icon name="camera" /> {reading ? t('label.reading') : t('label.read')}
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={reading} data-testid="label-input" onChange={(e) => e.target.files?.[0] && void readLabel(e.target.files[0])} />
          </label>
          <p className="small muted mt-2">{reading ? t('label.readingHint') : t('label.hint')}</p>
          {readOk && <div className="banner info mt-2"><Icon name="info" /><span>{readOk.needWeight ? t('label.needWeight') : readOk.fromServing ? t('label.checkServing') : t('label.check')}</span></div>}
        </section>
      )}
      <form onSubmit={submit}>
        <div className="card">
          <label className="lbl" htmlFor="c-name">{t('common.name')}</label>
          <input id="c-name" className="field on2 mb-3" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="form-grid">
            <div>
              <label className="lbl" htmlFor="c-brand">{t('common.brand')}</label>
              <input id="c-brand" className="field on2" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>
            <div>
              <label className="lbl" htmlFor="c-bc">{t('supp.barcode')}</label>
              <input id="c-bc" className="field on2" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value.replace(/[^\d]/g, ''))} />
            </div>
          </div>
        </div>
        <div className="card">
          <h2 className="flex items-center justify-between gap-3">
            <span>{t('contribute.basis')}</span>
            <span style={{ width: 200 }}>
              <Segmented label={t('contribute.basis')} value={per} onChange={setPer} options={[{ value: '100', label: `100 ${basis}` }, { value: 'serving', label: t('contribute.perServing') }]} />
            </span>
          </h2>
          <div className="flex items-center justify-between gap-3 mb-3">
            <span className="small muted">{t('contribute.unit')}</span>
            <span style={{ width: 120 }}>
              <Segmented label={t('contribute.unit')} value={basis} onChange={setBasis} options={[{ value: 'g', label: 'g' }, { value: 'ml', label: 'ml' }]} />
            </span>
          </div>
          {per === 'serving' && (
            <div className="mb-3">
              <label className="lbl" htmlFor="c-ss1">{t('contribute.servingSize')} ({basis})</label>
              <NumberInput id="c-ss1" className="field on2" value={servingSize} onChange={setServingSize} />
              <p className="small muted mt-1">{t('contribute.perServingHint')}</p>
            </div>
          )}
          <div className="form-grid">
            {FIELDS.map((f) => (
              <div key={f.key}>
                <label className="lbl" htmlFor={'c-' + f.key}>
                  {t(`nutrient.${f.key}` as MessageKey)} ({f.key === 'energy' && kj ? 'kJ' : f.unit})
                </label>
                <NumberInput id={'c-' + f.key} className="field on2" value={vals[f.key] ?? null} onChange={(v) => setVals((s) => ({ ...s, [f.key]: v }))} placeholder={t('common.unknown')} />
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="form-grid">
            <div>
              <label className="lbl" htmlFor="c-sl">{t('contribute.servingLabel')}</label>
              <input id="c-sl" className="field on2" value={servingLabel} onChange={(e) => setServingLabel(e.target.value)} placeholder={t('food.servingLabel')} />
            </div>
            <div>
              <label className="lbl" htmlFor="c-ss">{t('contribute.servingSize')} ({basis})</label>
              <NumberInput id="c-ss" className="field on2" value={servingSize} onChange={setServingSize} placeholder={t('common.optional')} />
            </div>
            <div>
              <label className="lbl" htmlFor="c-pkg">{t('contribute.packageSize')} ({basis})</label>
              <NumberInput id="c-pkg" className="field on2" value={pkg} onChange={setPkg} placeholder={t('common.optional')} />
            </div>
          </div>
        </div>
        {error && <div className="banner bad" role="alert"><Icon name="warning" /><span>{error}</span></div>}
        <p className="small muted mb-3">{t('contribute.review')}</p>
        <button className="btn primary" disabled={busy || !name.trim() || vals.energy === null || vals.energy === undefined || (per === 'serving' && !servingSize) || !filled}>{busy ? t('common.loading') : t('contribute.submit')}</button>
      </form>
      {editId && <button className="btn danger mt-2" onClick={remove} disabled={busy || !filled}><Icon name="trash" /> {t('common.delete')}</button>}
      <FoodSheet open={!!created} onClose={() => { setCreated(null); router.back() }} food={created} date={date} meal={meal} sourceKind={barcode ? 'barcode' : 'search'} />
    </>
  )
}
