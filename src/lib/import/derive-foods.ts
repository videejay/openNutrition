// Foods behind the rows of an import. A diary export says "Pane Bianco, 80 g, 213 kcal", not what 100 g of it hold;
// when the amount is a weight or a volume the 100 g figures follow, and the rows can be linked to a food of their own
// (searchable, "eat again") instead of staying loose lines. Rows whose amount is not a weight ("1 slice", "3 eggs")
// are left alone: there is nothing honest to derive.
import type { NutrientMap } from '@/lib/nutrients/registry'
import { searchKey } from '@/modules/foods/text'
import type { FoodRow, ImportApp } from './parse'
import { appName } from './parse'

const UNITS: Record<string, { unit: 'g' | 'ml'; factor: number }> = {
  g: { unit: 'g', factor: 1 },
  kg: { unit: 'g', factor: 1000 },
  oz: { unit: 'g', factor: 28.3495 },
  lb: { unit: 'g', factor: 453.592 },
  ml: { unit: 'ml', factor: 1 },
  cl: { unit: 'ml', factor: 10 },
  dl: { unit: 'ml', factor: 100 },
  l: { unit: 'ml', factor: 1000 },
  'fl oz': { unit: 'ml', factor: 29.5735 },
}
const MAX_QUANTITY = 5000

/**
 * "200 g", "80.00 g", "1 scoop (30 g)", "4 x 1 biscuit, 34 g" -> the weight or volume the amount ends with.
 * "2 x 100 g" is not one: it does not say whether 100 g is the total, so it gives nothing.
 */
export function quantityOf(amount: string | null): { qty: number; unit: 'g' | 'ml' } | null {
  if (!amount) return null
  const s = amount.toLowerCase().replace(/\s+/g, ' ').trim()
  // "2 x 100 g", "2 × 100 g": a multiplier says nothing about what the weight at the end is
  if (/^\d+(?:[.,]\d+)?\s?[x×✕✖*]\s?\d+(?:[.,]\d+)?\s?[a-z ]+$/.test(s)) return null
  const m = /(?:^|[(,;]\s*|\s)(\d+(?:[.,]\d+)?)\s?(fl oz|kg|oz|lb|ml|cl|dl|g|l)\)?$/.exec(s)
  if (!m) return null
  // "1,200 g" and "1.200 g" are a thousand and two hundred in one country and one and a fifth in another: not guessed
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(m[1])) return null
  const n = Number(m[1].replace(',', '.'))
  const u = UNITS[m[2]]
  const qty = Math.round(n * u.factor * 100) / 100
  return Number.isFinite(qty) && qty > 0 && qty <= MAX_QUANTITY ? { qty, unit: u.unit } : null
}

export interface DerivedFood {
  name: string
  basisUnit: 'g' | 'ml'
  /** per 100 g or 100 ml: the mean of the rows that state an amount */
  nutrients: NutrientMap
  /** the amount eaten most often, offered as the portion */
  portion: number
  rows: number
}

/** The rows of exports that carry a food name; MyFitnessPal's one-line-per-meal rows are not foods. */
const isNamed = (f: FoodRow, app: ImportApp) => f.name !== appName(app) && !f.name.startsWith(`${appName(app)}: `)

/**
 * `foodOf[i]` is the index in `foods` of the food row i belongs to, or null, and `qtyOf[i]` the amount of that row in the food's unit. A name whose rows disagree (the same
 * "Beer" at 4 and at 500 kcal per 100 ml) or are not credible (over 950 kcal per 100 g) gives no food.
 */
export function deriveFoods(rows: FoodRow[], app: ImportApp): { foods: DerivedFood[]; foodOf: (number | null)[]; qtyOf: (number | null)[] } {
  const groups = new Map<string, { name: string; items: { i: number; qty: number; unit: 'g' | 'ml'; per100: NutrientMap }[] }>()
  rows.forEach((f, i) => {
    const q = quantityOf(f.amount)
    const energy = f.nutrients.energy
    if (!q || energy === undefined || !isNamed(f, app)) return
    const per100: NutrientMap = {}
    for (const [code, v] of Object.entries(f.nutrients) as [keyof NutrientMap, number][]) per100[code] = Math.round(((v * 100) / q.qty) * 100) / 100
    const k = searchKey(f.name)
    if (!k) return
    const g = groups.get(k) ?? { name: f.name, items: [] }
    g.items.push({ i, ...q, per100 })
    groups.set(k, g)
  })
  const foods: DerivedFood[] = []
  const foodOf: (number | null)[] = rows.map(() => null)
  const qtyOf: (number | null)[] = rows.map(() => null)
  for (const g of groups.values()) {
    // one basis per food: the unit most rows use
    const byUnit = { g: g.items.filter((x) => x.unit === 'g'), ml: g.items.filter((x) => x.unit === 'ml') }
    const unit = byUnit.g.length >= byUnit.ml.length ? 'g' : 'ml'
    const items = byUnit[unit]
    const energies = items.map((x) => x.per100.energy!)
    const mean = energies.reduce((a, b) => a + b, 0) / energies.length
    if (mean > 950 || (mean > 0 ? (Math.max(...energies) - Math.min(...energies)) / mean > 0.3 : false)) continue
    const nutrients: NutrientMap = {}
    for (const code of new Set(items.flatMap((x) => Object.keys(x.per100))) as Set<keyof NutrientMap>) {
      const vals = items.map((x) => x.per100[code]).filter((v): v is number => v !== undefined)
      nutrients[code] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
    }
    const count = new Map<number, number>()
    for (const x of items) count.set(x.qty, (count.get(x.qty) ?? 0) + 1)
    const portion = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]
    const idx = foods.push({ name: g.name.slice(0, 200), basisUnit: unit, nutrients, portion, rows: items.length }) - 1
    for (const x of items) {
      foodOf[x.i] = idx
      qtyOf[x.i] = x.qty
    }
  }
  return { foods, foodOf, qtyOf }
}
