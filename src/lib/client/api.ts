'use client'
// Browser-side API client: typed errors, offline detection, a tiny cache with revalidation.
import { uuid } from '@/lib/client/uuid'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { apiFetch } from './transport'
import type { NutrientMap } from '@/lib/nutrients/registry'
import { enqueue, entryPreview, outboxReady, overlay, PENDING, pendingOps, queueable, subscribeOutbox, type Preview } from './outbox'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
  }
  get offline() {
    // status 0: no answer at all; 503 "offline": the service worker answering in its place
    return this.status === 0 || this.code === 'offline'
  }
}

interface Opts {
  method?: string
  body?: unknown
  form?: FormData
  signal?: AbortSignal
  /** for a diary entry logged while offline: its name and nutrients, shown until it is synced */
  hint?: { name?: string; nutrients?: NutrientMap }
}

/** What a queued write looks like in the day it belongs to until it is sent. */
function previewFor(method: string, path: string, body: unknown, hint: Opts['hint']): Preview | undefined {
  const id = (re: RegExp) => decodeURIComponent(re.exec(path)?.[1] ?? '')
  const b = (body ?? {}) as Record<string, unknown>
  if (method === 'POST' && path === '/api/v1/diary/entries') return entryPreview(b, hint)
  if (method === 'DELETE' && /\/diary\/entries\//.test(path)) return { kind: 'remove', id: id(/entries\/([^/]+)/) }
  if (method === 'PATCH' && /\/diary\/entries\//.test(path)) return { kind: 'patch', id: id(/entries\/([^/]+)/), amount: b.amount as number, unit: b.unit as string, mealSlot: b.mealSlot as string }
  if (path.endsWith('/duplicate')) return { kind: 'duplicate', id: id(/entries\/([^/]+)\/duplicate/) }
  if (method === 'POST' && path === '/api/v1/intakes') return { kind: 'intake', date: b.date as string, supplementId: b.supplementId as string, time: b.scheduledTime as string | undefined }
  return undefined
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const method = opts.method ?? (opts.form || opts.body !== undefined ? 'POST' : 'GET')
  if (!opts.form && outboxReady() && queueable(method, path)) return (await queued(method, path, opts)) as T
  return send<T>(path, opts)
}

/**
 * A write that may wait: sent at once when online (with an idempotency key), stored in the
 * outbox when there is no connection, when the request fails on the way, or when older writes
 * are still waiting (so the order stays right).
 */
async function queued(method: string, path: string, opts: Opts) {
  const op = { id: uuid(), method, path, body: opts.body, at: Date.now(), preview: previewFor(method, path, opts.body, opts.hint), label: opts.hint?.name ?? ((opts.body as { custom?: { name?: string }; snapshot?: { name?: string } } | undefined)?.custom?.name ?? (opts.body as { snapshot?: { name?: string } } | undefined)?.snapshot?.name) }
  if (path.includes(PENDING) || path.includes(encodeURIComponent(PENDING)) || navigator.onLine === false || pendingOps().length) return enqueue(op)
  try {
    return await send(path, { ...opts, method, key: op.id, timeout: 15000 })
  } catch (e) {
    if (e instanceof ApiError && e.offline) return enqueue(op)
    throw e
  }
}

async function send<T>(path: string, opts: Opts & { key?: string; timeout?: number }): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (opts.key) headers['idempotency-key'] = opts.key
  let body: BodyInit | undefined
  if (opts.form) body = opts.form
  else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body)
    headers['content-type'] = 'application/json'
  }
  let res: Response
  try {
    res = await apiFetch(path, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin', signal: opts.timeout ? AbortSignal.any([AbortSignal.timeout(opts.timeout), ...(opts.signal ? [opts.signal] : [])]) : opts.signal })
  } catch (e) {
    // the caller cancelled; anything else (no network, our own timeout) counts as offline
    if (opts.signal?.aborted) throw e
    throw new ApiError(0, 'offline', 'offline')
  }
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error
    if (res.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('on:unauthenticated'))
    throw new ApiError(res.status, err?.code ?? (data as { status?: string } | null)?.status ?? 'http_' + res.status, err?.message ?? res.statusText, err?.details ?? data)
  }
  return data as T
}

// ------------------------------------------------------------------- cache --
// A small external store: one entry per GET path, shared by every component that reads it.
// Stale data stays on screen while a refetch runs.

interface Entry {
  data?: unknown
  /** the server's answer; `data` is this with the waiting offline writes applied */
  raw?: unknown
  error: ApiError | null
}
const EMPTY: Entry = { error: null }
const entries = new Map<string, Entry>()
const mounted = new Map<string, number>()
const subs = new Set<() => void>()
const notify = () => subs.forEach((f) => f())

async function fetchPath(path: string) {
  try {
    const raw = await api(path)
    entries.set(path, { raw, data: overlay(path, raw), error: null })
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError(0, 'offline', String(e))
    const prev = entries.get(path)
    entries.set(path, { raw: prev?.raw, data: prev?.data, error: err })
  }
  notify()
}

// the outbox changed: show waiting writes in every cached answer they belong to
if (typeof window !== 'undefined')
  subscribeOutbox(() => {
    for (const [path, e] of entries) if (e.raw !== undefined) entries.set(path, { ...e, data: overlay(path, e.raw) })
    notify()
  })

/** Refetch every mounted path that starts with one of the prefixes; drop the others from the cache. */
export function invalidate(...prefixes: string[]) {
  for (const key of [...entries.keys()]) {
    if (!prefixes.some((p) => key.startsWith(p))) continue
    if (mounted.get(key)) void fetchPath(key)
    else entries.delete(key)
  }
}

if (typeof window !== 'undefined') {
  const refreshAll = () => mounted.forEach((n, key) => n > 0 && void fetchPath(key))
  window.addEventListener('online', refreshAll)
  window.addEventListener('focus', refreshAll)
}

export interface ApiState<T> {
  data: T | undefined
  error: ApiError | null
  loading: boolean
  reload: () => Promise<void>
  setData: (d: T) => void
}

const subscribe = (cb: () => void) => {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}

export function useApi<T>(path: string | null): ApiState<T> {
  const entry = useSyncExternalStore(subscribe, () => (path ? (entries.get(path) ?? EMPTY) : EMPTY), () => EMPTY)
  useEffect(() => {
    if (!path) return
    mounted.set(path, (mounted.get(path) ?? 0) + 1)
    void fetchPath(path)
    return () => {
      mounted.set(path, (mounted.get(path) ?? 1) - 1)
    }
  }, [path])
  const reload = useCallback(() => (path ? fetchPath(path) : Promise.resolve()), [path])
  const setData = useCallback(
    (d: T) => {
      if (!path) return
      entries.set(path, { raw: d, data: overlay(path, d), error: null })
      notify()
    },
    [path],
  )
  const data = entry.data as T | undefined
  return { data, error: entry.error, loading: !!path && data === undefined && !entry.error, reload, setData }
}

// ----------------------------------------------------------------- online --

function subscribeOnline(cb: () => void) {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
}
