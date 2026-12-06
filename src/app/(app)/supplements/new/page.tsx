'use client'
// Enter a supplement from its label. The user says what each amount means: the nutrient
// itself, the weight of a chemical form, or another ingredient. Compound weights are turned
// into elemental amounts only for exactly defined forms (server side, marked "calculated").
import { uuid } from '@/lib/client/uuid'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Header, NumberInput, toast, errorText } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'
import { NUTRIENTS } from '@/lib/nutrients/registry'
import { elementalFromCompoundPreview } from '@/components/compoundPreview'
import type { MessageKey } from '@/i18n'
import type { Supplement } from '@/lib/client/types'

interface IngRow {
  key: string
  name: string
  amount: number | null
  unit: string
  amountBasis: 'nutrient' | 'compound' | 'ingredient'
  nutrientCode: string
  compoundId: string
}
interface Compound {
  id: string
  name: string
  formula: string
  nutrient: string
  fraction: number
}

const CATS = ['creatine', 'protein', 'preworkout', 'electrolyte', 'vitamin', 'mineral', 'multivitamin', 'omega3', 'other'] as const
const FORMS = ['powder', 'capsule', 'tablet', 'softgel', 'liquid', 'gummy', 'other'] as const
const UNITS = ['g', 'mg', 'µg', 'IU', 'kcal']

const blank = (): IngRow => ({ key: uuid(), name: '', amount: null, unit: 'mg', amountBasis: 'nutrient', nutrientCode: '', compoundId: '' })

export default function NewSupplementPage() {
  const { t, fmt } = useApp()
  const router = useRouter()
  const compounds = useApi<{ items: Compound[] }>('/api/v1/supplements/compounds')
  // ?edit=<id>: the same form, filled with one of your own supplements (#16)
  const editId = useSearchParams().get('edit')
  const existing = useApi<{ supplement: Supplement }>(editId ? `/api/v1/supplements/${editId}` : null)
  const [filled, setFilled] = useState(false)
  const [brand, setBrand] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState<(typeof CATS)[number]>('other')
  const [form, setForm] = useState<(typeof FORMS)[number]>('capsule')
  const [servingQty, setServingQty] = useState<number | null>(1)
  const [servingUnit, setServingUnit] = useState('capsule')
  const [servingWeight, setServingWeight] = useState<number | null>(null)
  const [barcode, setBarcode] = useState('')
  const [ings, setIngs] = useState<IngRow[]>([blank()])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const e = existing.data?.supplement
    if (!e || filled || !compounds.data) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form is filled once, after both loads
    setFilled(true)
    setBrand(e.brand ?? '')
    setName(e.name)
    if ((CATS as readonly string[]).includes(e.category)) setCategory(e.category as (typeof CATS)[number])
    if ((FORMS as readonly string[]).includes(e.form)) setForm(e.form as (typeof FORMS)[number])
    setServingQty(e.servingQuantity)
    setServingUnit(e.servingUnit)
    setServingWeight(e.servingWeightG)
    setBarcode(e.barcode ?? '')
    setIngs(
      e.ingredients.length
        ? e.ingredients.map((i) => ({
            key: uuid(),
            name: i.name,
            amount: i.amount,
            unit: i.unit ?? 'mg',
            amountBasis: i.amountBasis,
            nutrientCode: i.amountBasis === 'nutrient' ? (i.nutrientCode ?? '') : '',
            // the server keeps a chemical form by its name
            compoundId: i.amountBasis === 'compound' ? (compounds.data?.items.find((c) => c.name === i.form)?.id ?? '') : '',
          }))
        : [blank()],
    )
  }, [existing.data, compounds.data, filled])

  async function remove() {
    if (!editId || !window.confirm(t('common.confirmDelete'))) return
    setBusy(true)
    try {
      await api(`/api/v1/supplements/${editId}`, { method: 'DELETE' })
      invalidate('/api/v1/supplements')
      invalidate('/api/v1/stack')
      toast(t('common.deleted'))
      router.replace('/supplements')
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  const set = (key: string, patch: Partial<IngRow>) => setIngs((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)))

  async function save() {
    setBusy(true)
    try {
      const r = await api<{ supplement: { id: string } }>(editId ? `/api/v1/supplements/${editId}` : '/api/v1/supplements', {
        method: editId ? 'PUT' : 'POST',
        body: {
          brand: brand.trim() || null,
          name: name.trim(),
          category,
          form,
          servingQuantity: servingQty,
          servingUnit: servingUnit.trim() || 'serving',
          servingWeightG: servingWeight,
          barcode: barcode.trim() || null,
          ingredients: ings
            .filter((i) => i.name.trim())
            .map((i) => ({
              name: i.name.trim(),
              amount: i.amount,
              unit: i.amount === null ? null : i.unit,
              amountBasis: i.amountBasis,
              nutrientCode: i.amountBasis === 'nutrient' && i.nutrientCode ? i.nutrientCode : null,
              compoundId: i.amountBasis === 'compound' && i.compoundId ? i.compoundId : null,
            })),
        },
      })
      invalidate('/api/v1/supplements')
      invalidate('/api/v1/stack')
      toast(t('common.saved'))
      router.replace(`/supplements?product=${r.supplement.id}`)
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Header title={editId ? t('supp.editOwn') : t('supp.addOwn')} back={{ label: t('common.back'), to: '/supplements' }} />
      <div className="banner info"><Icon name="info" /><span>{t('supp.labelNote')}</span></div>
      <div className="card">
        <div className="form-grid">
          <div>
            <label className="lbl" htmlFor="s-brand">{t('common.brand')}</label>
            <input id="s-brand" className="field on2" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-name">{t('common.name')}</label>
            <input id="s-name" className="field on2" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-cat">{t('supp.category')}</label>
            <select id="s-cat" className="field on2" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {CATS.map((c) => <option key={c} value={c}>{t(`supp.cat.${c}` as MessageKey)}</option>)}
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="s-form">{t('supp.form')}</label>
            <select id="s-form" className="field on2" value={form} onChange={(e) => setForm(e.target.value as typeof form)}>
              {FORMS.map((c) => <option key={c} value={c}>{t(`supp.form.${c}` as MessageKey)}</option>)}
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="s-sq">{t('supp.servingSize')}</label>
            <NumberInput id="s-sq" className="field on2" value={servingQty} onChange={setServingQty} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-su">{t('supp.servingUnit')}</label>
            <input id="s-su" className="field on2" value={servingUnit} onChange={(e) => setServingUnit(e.target.value)} list="serving-units" />
            <datalist id="serving-units">{['capsule', 'tablet', 'softgel', 'scoop', 'g', 'ml', 'gummy'].map((u) => <option key={u} value={u} />)}</datalist>
          </div>
          <div>
            <label className="lbl" htmlFor="s-sw">{t('supp.servingWeight')}</label>
            <NumberInput id="s-sw" className="field on2" value={servingWeight} onChange={setServingWeight} placeholder={t('common.optional')} />
          </div>
          <div>
            <label className="lbl" htmlFor="s-bc">{t('supp.barcode')}</label>
            <input id="s-bc" className="field on2" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value.replace(/[^\d]/g, ''))} placeholder={t('common.optional')} />
          </div>
        </div>
      </div>

      <div className="sec-t"><span>{t('supp.ingredients')}</span></div>
      {ings.map((i) => {
        const compound = compounds.data?.items.find((c) => c.id === i.compoundId)
        const preview = i.amountBasis === 'compound' && compound && i.amount !== null ? elementalFromCompoundPreview(i.amount, i.unit, compound.fraction) : null
        return (
          <div key={i.key} className="card">
            <div className="flex gap-2 mb-2">
              <input className="field on2 flex-1" value={i.name} onChange={(e) => set(i.key, { name: e.target.value })} placeholder={t('supp.ingredientName')} aria-label={t('supp.ingredientName')} />
              <button className="iconbtn self-center" onClick={() => setIngs((s) => s.filter((x) => x.key !== i.key))} aria-label={t('common.delete')}><Icon name="trash" /></button>
            </div>
            <div className="flex gap-2 mb-2">
              <NumberInput className="field on2" value={i.amount} onChange={(v) => set(i.key, { amount: v })} ariaLabel={t('food.amount')} placeholder={t('food.amount')} />
              <select className="field on2" value={i.unit} onChange={(e) => set(i.key, { unit: e.target.value })} aria-label={t('food.unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
            <label className="lbl" htmlFor={'b-' + i.key}>{t('supp.basis')}</label>
            <select id={'b-' + i.key} className="field on2 mb-2" value={i.amountBasis} onChange={(e) => set(i.key, { amountBasis: e.target.value as IngRow['amountBasis'] })}>
              <option value="nutrient">{t('supp.basis.nutrient')}</option>
              <option value="compound">{t('supp.basis.compound')}</option>
              <option value="ingredient">{t('supp.basis.ingredient')}</option>
            </select>
            {i.amountBasis === 'nutrient' && (
              <select className="field on2" value={i.nutrientCode} onChange={(e) => set(i.key, { nutrientCode: e.target.value })} aria-label={t('supp.nutrient')}>
                <option value="">{t('supp.nutrient')}…</option>
                {NUTRIENTS.filter((n) => n.code !== 'water').map((n) => <option key={n.code} value={n.code}>{t(`nutrient.${n.code}` as MessageKey)} ({n.unit})</option>)}
              </select>
            )}
            {i.amountBasis === 'compound' && (
              <>
                <select className="field on2" value={i.compoundId} onChange={(e) => set(i.key, { compoundId: e.target.value })} aria-label={t('supp.chemicalForm')}>
                  <option value="">{t('supp.formUnknown')}</option>
                  {compounds.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.formula}</option>)}
                </select>
                {preview !== null && compound && (
                  <p className="small est mt-2">≈ {fmt.num(preview.value)} {preview.unit} {t(`nutrient.${compound.nutrient}` as MessageKey)} {t('supp.elemental')} · {t('supp.calculatedFrom', { formula: compound.formula })}</p>
                )}
                {!compound && <p className="small miss mt-2">{t('supp.noElemental')}</p>}
              </>
            )}
          </div>
        )
      })}
      <button className="btn plain mb-3" onClick={() => setIngs((s) => [...s, blank()])}><Icon name="plusCircle" /> {t('supp.addIngredient')}</button>
      <p className="small muted mb-3">{t('supp.noMedical')}</p>
      <button className="btn primary" onClick={save} disabled={busy || !name.trim() || !servingQty || (!!editId && !filled)}>{t('common.save')}</button>
      {editId && <button className="btn danger mt-2" onClick={remove} disabled={busy || !filled}><Icon name="trash" /> {t('common.delete')}</button>}
    </>
  )
}
