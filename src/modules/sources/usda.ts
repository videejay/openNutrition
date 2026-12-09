// USDA FoodData Central: generic foods with detailed nutrients. Public domain (CC0).
// Handles both the bulk JSON downloads (Foundation, SR Legacy, Branded) and the REST API
// search results, which use a flattened nutrient shape.

import { allBarcodeKeys, normalizeBarcode } from '@/lib/barcode'
import type { Serving } from '@/lib/nutrients/calc'
import { energyLooksInconsistent } from '@/lib/nutrients/calc'
import type { NutrientCode, NutrientFlags, NutrientMap } from '@/lib/nutrients/registry'
import { NUTRIENT_BY_CODE } from '@/lib/nutrients/registry'
import { convertNutrientMass, parseNutrientUnit } from '@/lib/nutrients/units'
import { config } from '@/server/config'
import { fetchJson, ProviderThrottle } from './http'
import { LICENSES } from './licenses'
import type { FoodSourceAdapter, NormalizedFood } from './types'
import { ProviderError } from './types'

/** FDC nutrient id -> our code. Earlier ids in a group win (see PREFERENCE). */
const FDC_MAP: Record<number, NutrientCode> = {
  1008: 'energy',
  2048: 'energy',
  2047: 'energy',
  1003: 'protein',
  1005: 'carbohydrate',
  1050: 'carbohydrate',
  1004: 'fat',
  1085: 'fat',
  1079: 'fibre',
  2000: 'sugars',
  1063: 'sugars',
  1009: 'starch',
  1258: 'saturated_fat',
  1292: 'monounsaturated_fat',
  1293: 'polyunsaturated_fat',
  1257: 'trans_fat',
  1404: 'omega3_ala',
  1278: 'omega3_epa',
  1272: 'omega3_dha',
  1253: 'cholesterol',
  1093: 'sodium',
  1092: 'potassium',
  1087: 'calcium',
  1090: 'magnesium',
  1091: 'phosphorus',
  1089: 'iron',
  1095: 'zinc',
  1098: 'copper',
  1101: 'manganese',
  1103: 'selenium',
  1100: 'iodine',
  1106: 'vitamin_a',
  1165: 'vitamin_b1',
  1166: 'vitamin_b2',
  1167: 'vitamin_b3',
  1170: 'vitamin_b5',
  1175: 'vitamin_b6',
  1176: 'vitamin_b7',
  1190: 'vitamin_b9',
  1177: 'vitamin_b9',
  1178: 'vitamin_b12',
  1162: 'vitamin_c',
  1114: 'vitamin_d',
  1109: 'vitamin_e',
  1185: 'vitamin_k',
  1051: 'water',
  1018: 'alcohol',
  1057: 'caffeine',
}
/** Lower = preferred when several FDC ids map to the same code. */
const PREFERENCE: Record<number, number> = { 1008: 0, 2048: 1, 2047: 2, 1005: 0, 1050: 1, 1004: 0, 1085: 1, 2000: 0, 1063: 1, 1190: 0, 1177: 1 }

/* eslint-disable @typescript-eslint/no-explicit-any */
interface RawNutrient {
  id: number
  unit: string
  amount: number
}

function rawNutrients(food: any): RawNutrient[] {
  const out: RawNutrient[] = []
  for (const n of food?.foodNutrients ?? []) {
    if (!n) continue
    if (n.nutrient && typeof n.nutrient === 'object') {
      if (typeof n.amount === 'number') out.push({ id: n.nutrient.id, unit: n.nutrient.unitName, amount: n.amount })
    } else if (typeof n.nutrientId === 'number' && typeof n.value === 'number') {
      out.push({ id: n.nutrientId, unit: n.unitName, amount: n.value })
    }
  }
  return out
}

export function mapFdcNutrients(food: any): { nutrients: NutrientMap; flags: NutrientFlags } {
  const nutrients: NutrientMap = {}
  const flags: NutrientFlags = {}
  const chosen: Partial<Record<NutrientCode, number>> = {}
  let kj: number | null = null
  for (const r of rawNutrients(food)) {
    if (r.id === 1062 && String(r.unit).toLowerCase() === 'kj') kj = r.amount
    const code = FDC_MAP[r.id]
    if (!code || !(r.amount >= 0)) continue
    const pref = PREFERENCE[r.id] ?? 0
    if (chosen[code] !== undefined && chosen[code]! <= pref) continue
    const unit = parseNutrientUnit(String(r.unit ?? ''))
    const target = NUTRIENT_BY_CODE[code].unit
    let v: number | null = null
    if (target === 'kcal') v = unit === 'kcal' ? r.amount : null
    else if (unit === 'g' || unit === 'mg' || unit === 'µg') v = convertNutrientMass(r.amount, unit, target)
    if (v === null) continue
    nutrients[code] = v
    chosen[code] = pref
  }
  if (nutrients.energy === undefined && kj !== null) {
    nutrients.energy = kj / 4.184
    flags.energy = 'derived'
  }
  return { nutrients, flags }
}

export function normalizeFdcFood(food: any): NormalizedFood | null {
  if (!food || typeof food.fdcId !== 'number' || !food.description) return null
  const { nutrients, flags } = mapFdcNutrients(food)
  const servings: Serving[] = []
  for (const p of food.foodPortions ?? []) {
    if (!p || !(p.gramWeight > 0)) continue
    const raw = p.measureUnit?.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : ''
    // RACC = FDA "reference amount customarily consumed"
    const unitName = raw === 'RACC' ? 'reference serving' : raw
    // survey foods (FNDDS) put a code in modifier ("60710") and the words in portionDescription ("1 large");
    // a code is no label, and "Quantity not specified" is no portion anybody picks
    const modifier = p.modifier && !/^\d+$/.test(String(p.modifier).trim()) ? String(p.modifier) : ''
    const desc = String(p.portionDescription ?? '').trim()
    if (!modifier && /^quantity not specified$/i.test(desc)) continue
    const label = (modifier || !desc ? [p.amount ?? p.value ?? '', unitName, modifier] : /^\d/.test(desc) ? [desc] : [p.amount ?? p.value ?? '', unitName, desc]).join(' ').replace(/\s+/g, ' ').trim()
    servings.push({ id: `p${p.id ?? servings.length}`, label: (label || `${p.gramWeight} g`).slice(0, 80), quantity: p.gramWeight, unit: 'g' })
  }
  // Branded foods: a label serving in g or ml
  const su = String(food.servingSizeUnit ?? '').toLowerCase()
  const liquid = su === 'ml' || su === 'mlt'
  if (food.servingSize > 0 && (su === 'g' || su === 'grm' || liquid)) {
    servings.unshift({ id: 'label', label: String(food.householdServingFullText || `${food.servingSize} ${liquid ? 'ml' : 'g'}`).slice(0, 80), quantity: food.servingSize, unit: liquid ? 'ml' : 'g' })
  }
  const density = densityFromPortions(food.foodPortions)
  const bc = food.gtinUpc ? normalizeBarcode(String(food.gtinUpc)) : null
  const quality: string[] = []
  if (Object.keys(nutrients).length === 0) quality.push('no_nutrition_data')
  if (energyLooksInconsistent(nutrients)) quality.push('energy_inconsistent')
  return {
    source: 'usda',
    sourceId: String(food.fdcId),
    name: String(food.description).slice(0, 200),
    brand: (food.brandName || food.brandOwner || null)?.slice(0, 120) ?? null,
    category: food.foodCategory?.description ?? (typeof food.foodCategory === 'string' ? food.foodCategory : null) ?? food.brandedFoodCategory ?? null,
    barcode: bc?.canonical ?? null,
    barcodeAliases: bc ? allBarcodeKeys(bc) : [],
    basisUnit: liquid ? 'ml' : 'g',
    nutrients,
    nutrientFlags: flags,
    density,
    servings,
    defaultServingId: servings[0]?.id ?? null,
    packageQuantity: null,
    packageUnit: null,
    ingredientsText: food.ingredients ? String(food.ingredients).slice(0, 4000) : null,
    imageUrl: null,
    imageLicense: null,
    license: LICENSES.usda.id,
    attribution: `${LICENSES.usda.attribution} ${food.dataType ?? ''}`.trim(),
    sourceUrl: `https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`,
    language: 'en',
    qualityFlags: quality,
    sourceUpdatedAt: food.publicationDate ? new Date(food.publicationDate) : null,
  }
}

/** ml per household volume unit used in FDC portions */
const VOLUME_ML: Record<string, number> = { cup: 236.5882365, tablespoon: 14.78676478125, tbsp: 14.78676478125, teaspoon: 4.92892159375, tsp: 4.92892159375, 'fl oz': 29.5735295625, milliliter: 1, ml: 1, liter: 1000, l: 1000 }

/**
 * g per ml from a measured portion ("1 cup = 244 g"). USDA weighs these portions, so the
 * density is derived from data, not assumed. Implausible values are ignored.
 */
export function densityFromPortions(portions: any[] | undefined): number | null {
  for (const p of portions ?? []) {
    const unit = String(p?.measureUnit?.name ?? p?.measureUnit?.abbreviation ?? '').toLowerCase()
    const ml = VOLUME_ML[unit]
    const amount = Number(p?.amount ?? p?.value)
    if (!ml || !(amount > 0) || !(p?.gramWeight > 0)) continue
    const d = p.gramWeight / (amount * ml)
    if (d > 0.2 && d < 2.5) return Math.round(d * 1000) / 1000
  }
  return null
}

const throttle = new ProviderThrottle('USDA FoodData Central', 30, 60_000)

export function usdaAdapter(): FoodSourceAdapter {
  const c = config()
  return {
    id: 'usda',
    name: 'USDA FoodData Central',
    license: LICENSES.usda,
    persistable: true,
    async search(query, opts = {}) {
      if (!c.USDA_API_KEY) throw new ProviderError('USDA FoodData Central', 'not_configured', 'USDA_API_KEY is not set')
      throttle.take()
      const u = new URL(`${c.USDA_BASE_URL}/foods/search`)
      u.searchParams.set('query', query)
      u.searchParams.set('pageSize', String(Math.min(opts.pageSize ?? 20, 50)))
      u.searchParams.set('pageNumber', String(opts.page ?? 1))
      u.searchParams.set('dataType', 'Foundation,SR Legacy,Survey (FNDDS)')
      u.searchParams.set('api_key', c.USDA_API_KEY)
      const r = await fetchJson('USDA FoodData Central', u.toString(), { signal: opts.signal, timeoutMs: c.OFF_TIMEOUT_MS * 2 })
      const data = r.data as any
      if (!data || !Array.isArray(data.foods)) throw new ProviderError('USDA FoodData Central', 'invalid_response', 'Unexpected search response')
      return data.foods.map(normalizeFdcFood).filter((x: NormalizedFood | null): x is NormalizedFood => x !== null)
    },
  }
}
