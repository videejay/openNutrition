// The contract between a vision model and openNutrition. Models are asked for exactly this
// shape and their answer is validated strictly; anything else is rejected, never patched up.
// Nutrition never comes from the model: it only proposes what the foods are and roughly how
// much, and nutrients are calculated from the catalogue after the user confirms.

import { z } from 'zod'

export const candidateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    /** the name in the user's language, for display; `name` stays English for the catalogue */
    label: z.string().trim().max(120).nullable().optional(),
    /** alternative names to search the catalogue with, most specific first */
    searchTerms: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
    estimatedGrams: z.number().positive().max(3000).nullable(),
    portionDescription: z.string().trim().max(160).nullable().default(null),
    confidence: z.enum(['low', 'medium', 'high']),
    notes: z.string().trim().max(300).nullable().default(null),
  })
  .strict()

export const analysisSchema = z
  .object({
    isFood: z.boolean(),
    foods: z.array(candidateSchema).max(12),
    uncertainties: z.array(z.string().trim().max(300)).max(10).default([]),
  })
  .strict()

export type AiCandidate = z.infer<typeof candidateSchema>
export type AiAnalysis = z.infer<typeof analysisSchema>

/** JSON Schema handed to providers that support structured output (Ollama `format`). */
export const analysisJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['isFood', 'foods', 'uncertainties'],
  properties: {
    isFood: { type: 'boolean' },
    foods: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'label', 'searchTerms', 'estimatedGrams', 'portionDescription', 'confidence', 'notes'],
        properties: {
          name: { type: 'string' },
          label: { type: ['string', 'null'] },
          searchTerms: { type: 'array', items: { type: 'string' }, maxItems: 3 },
          estimatedGrams: { type: ['number', 'null'] },
          portionDescription: { type: ['string', 'null'] },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          notes: { type: ['string', 'null'] },
        },
      },
    },
    uncertainties: { type: 'array', items: { type: 'string' }, maxItems: 4 },
  },
} as const

export const PROMPT = `You look at a photo of a meal and list the separate foods you can see.

Rules:
- Answer with JSON only, matching the given schema.
- One entry per distinct food or drink. Name generic foods in plain English ("cooked white rice", "grilled chicken breast", "banana").
- A composed dish (pizza, burger, sandwich, lasagne, mixed salad, soup) is ONE entry. Do not list its crust, sauce, cheese or toppings separately.
- Never list plates, cutlery, packaging or the same food twice.
- searchTerms: up to 3 other names useful for searching a food database, most specific first, no repeats.
- estimatedGrams: your rough estimate of the edible weight visible in the photo, or null if you cannot judge it. A photo never shows exact weights; give a single best guess, not a range.
- portionDescription: a few words ("one slice", "half a plate") or null.
- confidence: how sure you are about what the food IS (not its weight).
- notes: null unless something matters for logging it, then one short sentence.
- Do NOT give calories, macros or any nutrient values.
- List hidden or ambiguous things (oil, sauces, dressings, sugar in drinks, portion size behind other food) in uncertainties, at most 4 short items.
- If the photo does not show food, set isFood to false and foods to [].`

const LANGUAGES: Record<string, string> = { de: 'German (Swiss spelling: always ss, never the sharp s)', fr: 'French', it: 'Italian', es: 'Spanish', pt: 'European Portuguese', vi: 'Vietnamese', 'zh-Hans': 'Simplified Chinese as written in mainland China', 'zh-Hant': 'Traditional Chinese as written in Taiwan' }

/** The prompt for one user: names stay English for the food database, the rest in their language. */
export function promptFor(locale: string): string {
  const lang = LANGUAGES[locale]
  if (!lang) return PROMPT + '\n- label: the same as name.'
  return `${PROMPT}
- label: the food's everyday name in ${lang} ("Banane", "Reis gekocht").
- Write portionDescription, notes and uncertainties in ${lang}. Keep name and searchTerms in English.`
}

/** Parse and validate a raw model answer (string or object). Throws with a short reason. */
export function parseAnalysis(raw: unknown): AiAnalysis {
  let data = raw
  if (typeof raw === 'string') {
    const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')
    try {
      data = JSON.parse(s)
    } catch {
      throw new Error('The model did not return valid JSON')
    }
  }
  const r = analysisSchema.safeParse(data)
  if (!r.success) throw new Error('The model answer did not match the expected format: ' + r.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; '))
  if (!r.data.isFood && r.data.foods.length) throw new Error('The model answer is contradictory (isFood=false with foods)')
  return r.data
}
