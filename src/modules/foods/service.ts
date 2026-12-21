// The local food catalogue: storage, search, barcode lookup, duplicates and contributions.

import { z } from 'zod'
import type { Db } from '@/db'
import type { foods } from '@/db/schema'
import { repos } from '@/db/store'
import { allBarcodeKeys, normalizeBarcode, type BarcodeFormat } from '@/lib/barcode'
import { cleanNutrients, completeness } from '@/lib/nutrients/registry'
import { energyLooksInconsistent } from '@/lib/nutrients/calc'
import { HttpError, notFound } from '@/server/http'
import type { User } from '@/server/session'
import { LICENSES } from '../sources/licenses'
import { barcodeProviders, searchProvider } from '../sources/registry'
import { ProviderError, type NormalizedFood } from '../sources/types'
import { englishFor, vietnameseTokens } from './terms'
import { dedupeKey, searchKey } from './text'

export type Food = typeof foods.$inferSelect

// ------------------------------------------------------------------ storage --

// USDA leaves carbohydrate out of plain meat and fish because there is none to measure. Shown as
// "?" that only adds noise, so it is stored as a derived 0. Breaded or marinated items in these
// categories list their carbs, so they are untouched. Migration 0008 did the same for old rows.
const ZERO_CARB_CATEGORY = /^(Poultry|Beef|Pork|Lamb, Veal, and Game|Finfish and Shellfish) Products$/

export function fillKnownZeros(f: NormalizedFood): Pick<NormalizedFood, 'nutrients' | 'nutrientFlags'> {
  const n = f.nutrients
  if (f.source !== 'usda' || !f.category || !ZERO_CARB_CATEGORY.test(f.category) || n.carbohydrate !== undefined || n.protein === undefined) return f
  return { nutrients: { ...n, carbohydrate: 0 }, nutrientFlags: { ...f.nutrientFlags, carbohydrate: 'derived' } }
}

/**
 * PostgreSQL takes no NUL character, in text or in jsonb: two products in the Open Food Facts dump
 * carry one in a text field, and the whole import stopped there (#83). They mean nothing, so they go.
 */
export function stripNul<T>(v: T): T {
  if (typeof v === 'string') return (v.includes('\u0000') ? v.replaceAll('\u0000', '') : v) as T
  if (Array.isArray(v)) return v.map(stripNul) as T
  if (v && typeof v === 'object' && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [stripNul(k), stripNul(x)])) as T
  return v
}

function toRow(input: NormalizedFood, importRunId: number | null) {
  const raw = stripNul(input)
  const f = { ...raw, ...fillKnownZeros(raw) }
  return {
    source: f.source,
    sourceId: f.sourceId,
    name: f.name,
    brand: f.brand,
    category: f.category,
    barcode: f.barcode,
    basisUnit: f.basisUnit,
    nutrients: f.nutrients,
    nutrientFlags: f.nutrientFlags,
    density: f.density,
    servings: f.servings,
    defaultServingId: f.defaultServingId,
    packageQuantity: f.packageQuantity,
    packageUnit: f.packageUnit,
    ingredientsText: f.ingredientsText,
    imageUrl: f.imageUrl,
    imageLicense: f.imageLicense,
    license: f.license,
    attribution: f.attribution,
    sourceUrl: f.sourceUrl,
    language: f.language,
    completeness: completeness(f.nutrients),
    qualityFlags: f.qualityFlags,
    scores: f.scores ?? {},
    names: f.names ?? {},
    // every language's name finds the food: "lait" finds the carton labelled "Milch"
    searchText: searchKey(f.name, f.brand, ...(f.synonyms ?? []), ...new Set(Object.values(f.names ?? {}).filter((n) => n && n !== f.name))).slice(0, 2000),
    importRunId,
    importedAt: new Date(),
    sourceUpdatedAt: f.sourceUpdatedAt,
    updatedAt: new Date(),
  }
}

/**
 * Insert or update records by (source, source_id). Safe to rerun: an unchanged record is
 * rewritten with the same values, a changed one is updated, nothing is duplicated.
 * Diary entries keep their own snapshots, so updates never alter history.
 */
export async function upsertFoods(db: Db, list: NormalizedFood[], importRunId: number | null = null): Promise<{ id: string; sourceId: string }[]> {
  if (list.length === 0) return []
  // de-duplicate within the batch: ON CONFLICT cannot touch the same row twice
  const byKey = new Map<string, NormalizedFood>()
  for (const f of list) byKey.set(`${f.source}:${f.sourceId}`, f)
  const rows = [...byKey.values()].map((f) => toRow(f, importRunId))
  const out = await repos(db).foods.upsertMany(rows)

  const idByKey = new Map(out.map((r) => [`${r.source}:${r.sourceId}`, r.id]))
  const codes: { barcode: string; foodId: string }[] = []
  for (const f of byKey.values()) {
    const id = idByKey.get(`${f.source}:${f.sourceId}`)
    if (!id) continue
    for (const b of new Set([f.barcode, ...f.barcodeAliases].filter(Boolean) as string[])) codes.push({ barcode: b, foodId: id })
  }
  await repos(db).foods.addBarcodes(codes)
  return out.map((r) => ({ id: r.id, sourceId: r.sourceId }))
}

export async function getFood(db: Db, userId: string, id: string): Promise<Food> {
  if (!z.uuid().safeParse(id).success) throw notFound('food')
  const f = await repos(db).foods.visible(userId, id)
  if (!f) throw notFound('food')
  return f
}

// ------------------------------------------------------------------- search --

export const searchSchema = z.object({
  q: z.string().trim().max(120).default(''),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  /** 'protein': the most protein per kcal first (among foods that match) */
  sort: z.enum(['relevance', 'protein']).default('relevance'),
  source: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter((x) => ['usda', 'off', 'swiss', 'tfda', 'csv', 'user'].includes(x)) : undefined)),
  hasBarcode: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  complete: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  category: z.string().trim().max(80).optional(),
  /** only products this user added */
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
})
export type SearchInput = z.infer<typeof searchSchema>

/** Catalogue categories with how many foods each holds, largest first (for browsing). */
export async function foodCategories(db: Db, userId: string) {
  const rows = await repos(db).foods.categories(userId)
  return rows.filter((r) => r.n >= 2).map((r) => ({ name: r.category, count: r.n }))
}

/** `locale`: the person's language, so a record named in that language (Swiss database) ranks by that name. */
export async function searchFoods(db: Db, userId: string, input: SearchInput, locale?: string): Promise<{ items: Food[]; hasMore: boolean }> {
  return repos(db).foods.search({
    userId,
    key: searchKey(input.q),
    q: input.q,
    page: input.page,
    pageSize: input.pageSize,
    sort: input.sort,
    source: input.source,
    hasBarcode: input.hasBarcode,
    complete: input.complete,
    category: input.category,
    mine: input.mine,
    locale,
    englishFor: (word) => englishFor(word, locale),
    vietnameseTokens,
  })
}

export async function rememberSearch(db: Db, userId: string, q: string) {
  const query = q.trim().slice(0, 120)
  if (query.length < 2) return
  await repos(db).foods.rememberSearch(userId, query)
}

export async function recentSearchList(db: Db, userId: string): Promise<string[]> {
  return repos(db).foods.recentSearches(userId)
}

/** Explicit search of a live provider (never per keystroke). Results are stored locally so they get stable ids. */
export async function searchExternal(db: Db, userId: string, providerId: string, q: string, opts: { countryTag?: string } = {}): Promise<Food[]> {
  const p = searchProvider(providerId)
  if (!p?.search) throw new HttpError(400, 'provider_unavailable', 'This provider is not enabled on this server')
  if (q.trim().length < 2) return []
  let found: NormalizedFood[]
  try {
    found = await p.search(q.trim(), { pageSize: 20, countryTag: opts.countryTag })
  } catch (e) {
    throw providerHttpError(e)
  }
  if (!p.persistable || found.length === 0) return []
  const ids = await upsertFoods(db, found)
  const rows = await repos(db).foods.visibleByIds(userId, ids.map((i) => i.id))
  const order = new Map(ids.map((r, i) => [r.id, i]))
  return rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
}

function providerHttpError(e: unknown): HttpError {
  if (e instanceof ProviderError) {
    const status = e.kind === 'rate_limited' ? 429 : e.kind === 'not_configured' ? 400 : e.kind === 'timeout' ? 504 : 502
    return new HttpError(status, `provider_${e.kind}`, e.message)
  }
  return new HttpError(502, 'provider_error', (e as Error).message)
}

// ------------------------------------------------------------------ barcode --

export type BarcodeResult =
  | { status: 'found'; origin: 'local' | 'provider'; provider?: string; food: Food }
  | { status: 'found_transient'; provider: string; food: NormalizedFood }
  | { status: 'not_found'; barcode: string; providerErrors: string[] }
  | { status: 'invalid' }

const negativeCache = new Map<string, number>()
const inflight = new Map<string, Promise<BarcodeResult>>()
const NEGATIVE_TTL = 10 * 60_000

export function clearBarcodeCaches() {
  negativeCache.clear()
  inflight.clear()
}

async function localBarcode(db: Db, userId: string, keys: string[]): Promise<Food | null> {
  return repos(db).foods.byBarcode(userId, keys)
}

/**
 * Local catalogue first; then each configured provider once. Concurrent scans of the same
 * code share one request, and misses are remembered for ten minutes so a product that is
 * not in Open Food Facts is not re-queried on every scan.
 */
export async function lookupBarcode(db: Db, userId: string, raw: string, format?: BarcodeFormat): Promise<BarcodeResult> {
  const n = normalizeBarcode(raw, format)
  if (!n) return { status: 'invalid' }
  const keys = allBarcodeKeys(n)
  const local = await localBarcode(db, userId, keys)
  if (local) return { status: 'found', origin: 'local', food: local }

  const neg = negativeCache.get(n.canonical)
  if (neg && neg > Date.now()) return { status: 'not_found', barcode: n.canonical, providerErrors: [] }

  const pending = inflight.get(n.canonical)
  if (pending) return pending
  const p = (async (): Promise<BarcodeResult> => {
    const errors: string[] = []
    for (const provider of barcodeProviders()) {
      if (!provider.lookupBarcode) continue
      try {
        const found = await provider.lookupBarcode(n.canonical)
        if (!found) continue
        if (!provider.persistable) return { status: 'found_transient', provider: provider.name, food: found }
        if (!found.barcode) found.barcode = n.canonical
        found.barcodeAliases = [...new Set([...found.barcodeAliases, ...keys])]
        await upsertFoods(db, [found])
        const stored = await localBarcode(db, userId, keys)
        if (stored) return { status: 'found', origin: 'provider', provider: provider.name, food: stored }
      } catch (e) {
        errors.push(e instanceof ProviderError ? `${e.provider}: ${e.message}` : String((e as Error).message))
      }
    }
    // only cache a clean miss; a provider error should be retried
    if (errors.length === 0) negativeCache.set(n.canonical, Date.now() + NEGATIVE_TTL)
    return { status: 'not_found', barcode: n.canonical, providerErrors: errors }
  })()
  inflight.set(n.canonical, p)
  try {
    return await p
  } finally {
    inflight.delete(n.canonical)
  }
}

// --------------------------------------------------------------- duplicates --

/**
 * Candidate duplicates of a record: same barcode from another source, or same normalised
 * name+brand with energy within 10 %. Similar names alone never count. Nothing is merged
 * automatically; a moderator confirms with markDuplicate().
 */
export async function findDuplicates(db: Db, userId: string, id: string): Promise<Food[]> {
  const f = await getFood(db, userId, id)
  const out = new Map<string, Food>()
  const catalogue = repos(db).foods
  for (const r of await catalogue.sharingBarcodes(userId, f, await catalogue.barcodesOf(f.id))) out.set(r.id, r)
  const key = dedupeKey(f.name, f.brand)
  const similar = await catalogue.similarTo(userId, f)
  for (const s of similar) {
    if (dedupeKey(s.name, s.brand) !== key) continue
    const e1 = f.nutrients.energy
    const e2 = s.nutrients.energy
    if (e1 === undefined || e2 === undefined) continue
    if (Math.abs(e1 - e2) <= 0.1 * Math.max(e1, e2, 1)) out.set(s.id, s)
  }
  return [...out.values()]
}

export async function markDuplicate(db: Db, id: string, duplicateOf: string | null) {
  if (id === duplicateOf) throw new HttpError(400, 'invalid', 'A record cannot duplicate itself')
  const r = await repos(db).foods.markDuplicate(id, duplicateOf)
  if (!r) throw notFound('food')
  return r
}

// ------------------------------------------------------------- contributions --

const servingInput = z.object({
  label: z.string().trim().min(1).max(80),
  quantity: z.number().positive().max(100000),
  unit: z.enum(['g', 'ml']),
})

export const contributionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(120).nullish(),
  category: z.string().trim().max(120).nullish(),
  barcode: z.string().trim().max(20).nullish(),
  basisUnit: z.enum(['g', 'ml']),
  /** per 100 g / 100 ml, canonical units; leave a nutrient out when the label does not state it */
  nutrients: z.record(z.string(), z.number().min(0).max(100000)),
  servings: z.array(servingInput).max(10).default([]),
  packageQuantity: z.number().positive().max(1_000_000).nullish(),
  density: z.number().positive().max(5).nullish(),
  ingredientsText: z.string().max(4000).nullish(),
  /** a copy of a catalogue food, filled in by hand (TestFlight: "copy and edit it as your own"): it may share the barcode */
  copyOf: z.string().uuid().nullish(),
})

export async function contributeFood(db: Db, user: User, input: z.infer<typeof contributionSchema>): Promise<Food> {
  let bc = null
  if (input.barcode) {
    bc = normalizeBarcode(input.barcode)
    if (!bc) throw new HttpError(400, 'invalid_barcode', 'That barcode is not a valid EAN/UPC code')
    const existing = await localBarcode(db, user.id, allBarcodeKeys(bc))
    // a copy may keep the barcode of the food it copies; your own product with it stays one of a kind
    if (existing && !(input.copyOf && existing.createdBy !== user.id))
      throw new HttpError(409, 'barcode_exists', 'A product with this barcode already exists', { foodId: existing.id })
  }
  const nutrients = cleanNutrients(input.nutrients)
  if (nutrients.energy === undefined) throw new HttpError(400, 'energy_required', 'Energy (kcal) is required')
  const quality = energyLooksInconsistent(nutrients) ? ['energy_inconsistent'] : []
  const servings = input.servings.map((s, i) => ({ id: `s${i + 1}`, ...s }))
  const row = await repos(db).foods.insert({
      source: 'user',
      sourceId: crypto.randomUUID(),
      name: input.name,
      brand: input.brand ?? null,
      category: input.category ?? null,
      barcode: bc?.canonical ?? null,
      basisUnit: input.basisUnit,
      nutrients,
      nutrientFlags: {},
      density: input.density ?? null,
      servings,
      defaultServingId: servings[0]?.id ?? null,
      packageQuantity: input.packageQuantity ?? null,
      packageUnit: input.packageQuantity ? input.basisUnit : null,
      ingredientsText: input.ingredientsText ?? null,
      license: LICENSES.user.id,
      attribution: LICENSES.user.attribution,
      completeness: completeness(nutrients),
      qualityFlags: quality,
      // admins publish directly; everyone else waits for review but can use it right away
      status: user.role === 'admin' ? 'active' : 'pending',
      createdBy: user.id,
      searchText: searchKey(input.name, input.brand),
  })
  if (bc) await repos(db).foods.addBarcodes(allBarcodeKeys(bc).map((b) => ({ barcode: b, foodId: row.id })))
  return row
}

async function ownFood(db: Db, user: User, id: string) {
  if (!z.uuid().safeParse(id).success) throw new HttpError(404, 'not_found', 'No food of yours with this id')
  const f = await repos(db).foods.userFood(id)
  if (!f || (f.createdBy !== user.id && user.role !== 'admin')) throw new HttpError(404, 'not_found', 'No food of yours with this id')
  return f
}

/** Change a product you added. Others see the change after review again, unless an admin made it. */
export async function updateContribution(db: Db, user: User, id: string, input: z.infer<typeof contributionSchema>): Promise<Food> {
  const before = await ownFood(db, user, id)
  let bc = null
  if (input.barcode) {
    bc = normalizeBarcode(input.barcode)
    if (!bc) throw new HttpError(400, 'invalid_barcode', 'That barcode is not a valid EAN/UPC code')
    const existing = await localBarcode(db, user.id, allBarcodeKeys(bc))
    if (existing && existing.id !== id) throw new HttpError(409, 'barcode_exists', 'A product with this barcode already exists', { foodId: existing.id })
  }
  const nutrients = cleanNutrients(input.nutrients)
  if (nutrients.energy === undefined) throw new HttpError(400, 'energy_required', 'Energy (kcal) is required')
  const servings = input.servings.map((s, i) => ({ id: `s${i + 1}`, ...s }))
  const row = await repos(db).foods.updateReturning(id, {
      name: input.name,
      brand: input.brand ?? null,
      category: input.category ?? null,
      barcode: bc?.canonical ?? null,
      basisUnit: input.basisUnit,
      nutrients,
      density: input.density ?? null,
      servings,
      defaultServingId: servings[0]?.id ?? null,
      packageQuantity: input.packageQuantity ?? null,
      packageUnit: input.packageQuantity ? input.basisUnit : null,
      ingredientsText: input.ingredientsText ?? before.ingredientsText,
      completeness: completeness(nutrients),
      qualityFlags: energyLooksInconsistent(nutrients) ? ['energy_inconsistent'] : [],
      status: user.role === 'admin' ? before.status : 'pending',
      searchText: searchKey(input.name, input.brand),
  })
  await repos(db).foods.removeBarcodes(id)
  if (bc) await repos(db).foods.addBarcodes(allBarcodeKeys(bc).map((b) => ({ barcode: b, foodId: id })))
  return row
}

/** Delete a product you added. Diary entries keep their own copy of the values, so no day changes. */
export async function deleteContribution(db: Db, user: User, id: string) {
  await ownFood(db, user, id)
  await repos(db).foods.remove(id)
}

export async function pendingContributions(db: Db) {
  return repos(db).foods.pending()
}

export async function reviewContribution(db: Db, id: string, decision: 'approve' | 'reject', note: string | null) {
  const r = await repos(db).foods.review(id, decision === 'approve' ? 'active' : 'rejected', note)
  if (!r) throw notFound('contribution')
  return r
}

/** API shape of a catalogue record. */
export function foodDto(f: Food) {
  const { searchText: _s, importRunId: _r, ...rest } = f
  return rest
}
