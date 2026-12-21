// Reading a nutrition facts table from a photo, so adding a missing product means taking one picture
// instead of typing eight numbers. The model only reads what is printed; the person checks every
// value in the form before saving. Per serving labels are converted to per 100 g or ml.
import { z } from 'zod'
import type { Db } from '@/db'
import { config } from '@/server/config'
import { HttpError } from '@/server/http'
import type { User } from '@/server/session'
import { processMealPhoto } from './image'
import { AI_ERROR_STATUS, AiProviderError, providerFor } from './providers'
import { loadAiConfig } from './settings'
import { timeoutFor } from './service'

const num = z.number().min(0).max(100000).nullable()
const labelSchema = z.object({
  isLabel: z.boolean(),
  productName: z.string().max(200).nullable().optional(),
  brand: z.string().max(120).nullable().optional(),
  // small local models write "100 g", "per 100ml" or "per serving": read what they mean
  per: z.preprocess((v) => {
    const t = typeof v === 'string' ? v.toLowerCase().replace(/\s+/g, '').replace(/^per/, '') : v
    return t === '100g' || t === '100ml' ? t : typeof t === 'string' && /serving|portion/.test(t) ? 'serving' : t
  }, z.enum(['100g', '100ml', 'serving'])),
  servingSize: num.optional(),
  energyKcal: num,
  energyKj: num.optional(),
  fat: num,
  saturatedFat: num.optional(),
  carbohydrate: num,
  sugars: num.optional(),
  fibre: num.optional(),
  protein: num,
  salt: num.optional(),
  sodium: num.optional(),
})

export const labelJsonSchema = {
  type: 'object',
  // the rows an EU label always prints are required (still nullable): with schema-constrained output a
  // field that is not required can simply be skipped, and sugars / saturates were dropped though they
  // were on the label (#27, thanks @loewe312). Forcing the optional rows made models invent values.
  required: ['isLabel', 'per', 'energyKcal', 'fat', 'saturatedFat', 'carbohydrate', 'sugars', 'protein', 'salt'],
  properties: {
    isLabel: { type: 'boolean' },
    productName: { type: ['string', 'null'] },
    brand: { type: ['string', 'null'] },
    per: { type: 'string', enum: ['100g', '100ml', 'serving'] },
    servingSize: { type: ['number', 'null'] },
    energyKcal: { type: ['number', 'null'] },
    energyKj: { type: ['number', 'null'] },
    fat: { type: ['number', 'null'] },
    saturatedFat: { type: ['number', 'null'] },
    carbohydrate: { type: ['number', 'null'] },
    sugars: { type: ['number', 'null'] },
    fibre: { type: ['number', 'null'] },
    protein: { type: ['number', 'null'] },
    salt: { type: ['number', 'null'] },
    sodium: { type: ['number', 'null'] },
  },
} as const

const PROMPT = `You read the nutrition facts table on a food package photo. Answer with JSON only, matching the schema.
- Copy the numbers exactly as printed. Never estimate, never compute. A value that is not printed is null.
- Prefer the "per 100 g" or "per 100 ml" column. Only if there is none, use the per-serving column, set per to "serving" and servingSize to the serving weight in g or ml. On US labels that weight is in brackets after the household measure: "Serving size 2/3 cup (55g)" means servingSize 55. If no weight is printed, servingSize is null.
- energyKcal in kcal, energyKj in kJ; grams for fat, saturatedFat, carbohydrate, sugars, fibre, protein, salt; milligrams for sodium.
- productName and brand only if printed on the photo, else null.
- If the photo does not show a nutrition table, set isLabel to false and the numbers to null.`

export interface LabelReading {
  name: string | null
  brand: string | null
  basisUnit: 'g' | 'ml'
  /** per 100 g or ml, canonical units, only what the label says; per serving when perServing */
  nutrients: Record<string, number>
  servingSize: number | null
  convertedFromServing: boolean
  /**
   * per serving, and the label prints no weight for it (a US label in cups): the values stay per
   * serving and the form asks for the weight, instead of "no nutrition table found" (Discord, Dec 10)
   */
  perServing?: boolean
}

/** The model's answer to our nutrient map per 100, or null when it is not a label. */
export function labelToNutrients(raw: unknown): LabelReading | null {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, ''))
    } catch {
      throw new AiProviderError('bad_response', 'The model did not return valid JSON')
    }
  }
  const r = labelSchema.safeParse(data)
  if (!r.success) throw new AiProviderError('bad_response', 'The model answer did not fit the label format')
  const l = r.data
  if (!l.isLabel) return null
  const perServing = l.per === 'serving'
  const noWeight = perServing && !l.servingSize
  const f = perServing && !noWeight ? 100 / l.servingSize! : 1
  const n: Record<string, number> = {}
  const put = (code: string, v: number | null | undefined, mult = 1) => {
    if (v !== null && v !== undefined) n[code] = Math.round(v * f * mult * 100) / 100
  }
  put('energy', l.energyKcal ?? (l.energyKj != null ? l.energyKj / 4.184 : null))
  put('fat', l.fat)
  put('saturated_fat', l.saturatedFat)
  put('carbohydrate', l.carbohydrate)
  put('sugars', l.sugars)
  put('fibre', l.fibre)
  put('protein', l.protein)
  // salt is printed in Europe, sodium in the US: salt = sodium x 2.5
  if (l.sodium != null) put('sodium', l.sodium)
  else if (l.salt != null) put('sodium', l.salt, 400)
  const base = { name: l.productName?.trim() || null, brand: l.brand?.trim() || null, basisUnit: (l.per === '100ml' ? 'ml' : 'g') as 'g' | 'ml', nutrients: n, servingSize: l.servingSize ?? null }
  return noWeight ? { ...base, servingSize: null, convertedFromServing: false, perServing: true } : { ...base, convertedFromServing: perServing }
}

export async function readLabel(db: Db, user: User, file: Buffer): Promise<LabelReading> {
  const provider = providerFor((await loadAiConfig(db)).cfg, user.id)
  if (!provider) throw new HttpError(503, 'ai_disabled', 'Photo reading is not set up on this server. Type the values in instead.')
  if (provider.thirdParty && !user.settings.aiPhotoConsent) throw new HttpError(412, 'consent_required', 'This server sends photos to an external AI provider. Confirm in Settings first.')
  const jpeg = await processMealPhoto(file, config().MAX_UPLOAD_MB * 1048576)
  try {
    const out = labelToNutrients(await provider.analyze(jpeg.toString('base64'), AbortSignal.timeout(timeoutFor(provider.id)), user.locale, { kind: 'label', prompt: PROMPT, schema: labelJsonSchema }))
    if (!out) throw new HttpError(422, 'no_label', 'No nutrition table found on that photo. Try closer, flat and in good light.')
    return out
  } catch (e) {
    if (e instanceof HttpError) throw e
    const err = e as AiProviderError
    throw new HttpError(AI_ERROR_STATUS[err.kind] ?? 502, `ai_${err.kind ?? 'bad_response'}`, `${err.message}. You can still type the values in.`)
  }
}
