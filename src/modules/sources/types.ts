// The provider-adapter contract. Every food source (bulk dataset or live API) produces
// NormalizedFood records; the catalogue never sees provider-specific shapes.

import type { Serving } from '@/lib/nutrients/calc'
import type { NutrientFlags, NutrientMap } from '@/lib/nutrients/registry'
import type { FoodSource } from '@/db/schema'

export interface LicenseInfo {
  /** SPDX-ish identifier shown in the UI */
  id: string
  name: string
  url: string
  attribution: string
  /** May records from this source be stored and shown to other users of this server? */
  redistributable: boolean
  imageLicense?: string
}

export interface NormalizedFood {
  source: FoodSource
  sourceId: string
  name: string
  /** the name in other languages, when the source has them ({ de: 'Milch', fr: 'Lait' }) */
  names?: Partial<Record<string, string>>
  brand: string | null
  category: string | null
  barcode: string | null
  barcodeAliases: string[]
  basisUnit: 'g' | 'ml' | 'serving'
  nutrients: NutrientMap
  nutrientFlags: NutrientFlags
  density: number | null
  servings: Serving[]
  defaultServingId: string | null
  packageQuantity: number | null
  packageUnit: 'g' | 'ml' | null
  ingredientsText: string | null
  imageUrl: string | null
  imageLicense: string | null
  license: string
  attribution: string
  sourceUrl: string | null
  language: string | null
  qualityFlags: string[]
  synonyms?: string[]
  /** label scores from the source (Open Food Facts) */
  scores?: { nutriscore?: string; nova?: number }
  sourceUpdatedAt: Date | null
}

export interface FoodSearchOptions {
  page?: number
  pageSize?: number
  signal?: AbortSignal
  /** only products sold in this country (an Open Food Facts country tag); other sources ignore it */
  country?: string
}

export interface FoodSourceAdapter {
  id: string
  name: string
  license: LicenseInfo
  /** Results may be written into the shared catalogue (false for commercial APIs without a licence to store). */
  persistable: boolean
  lookupBarcode?(gtin: string, signal?: AbortSignal): Promise<NormalizedFood | null>
  search?(query: string, opts?: FoodSearchOptions): Promise<NormalizedFood[]>
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    public kind: 'timeout' | 'network' | 'http' | 'rate_limited' | 'invalid_response' | 'not_configured',
    message: string,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}
