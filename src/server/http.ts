// Route-handler plumbing: JSON responses, typed errors, request validation, CSRF origin check.
import { ZodError, type ZodType } from 'zod'
import { ConversionError } from '@/lib/nutrients/units'
import { config } from './config'
import { hit, type Limit } from './ratelimit'

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public details?: unknown,
  ) {
    super(message ?? code)
  }
}

export const notFound = (what = 'resource') => new HttpError(404, 'not_found', `${what} not found`)

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store')
  return new Response(JSON.stringify(data), { ...init, headers })
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status })
  if (e instanceof ZodError)
    return json(
      { error: { code: 'invalid_input', message: 'Invalid input', details: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } },
      { status: 400 },
    )
  if (e instanceof ConversionError) return json({ error: { code: e.code, message: e.message } }, { status: 422 })
  console.error(e)
  return json({ error: { code: 'internal', message: 'Something went wrong' } }, { status: 500 })
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>

/** Wrap a route handler: converts thrown errors and enforces a same-origin check on writes. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) checkOrigin(req)
      return await fn(req, ctx)
    } catch (e) {
      return errorResponse(e)
    }
  }
}

/**
 * The browser origins allowed on the integration routes: INTEGRATION_ORIGINS (comma separated),
 * else the origin of OPENGYM_URL. Anything that is not a plain http(s) origin is dropped, and "*"
 * never counts: those requests carry a bearer token.
 */
export function integrationOrigins(): Set<string> {
  const c = config()
  const raw = c.INTEGRATION_ORIGINS?.trim() ? c.INTEGRATION_ORIGINS : (c.OPENGYM_URL ?? '')
  const out = new Set<string>()
  for (const part of raw.split(',')) {
    const s = part.trim()
    if (!s || s === '*') continue
    try {
      const u = new URL(s.includes('://') ? s : 'https://' + s)
      if (u.protocol === 'https:' || u.protocol === 'http:') out.add(u.origin)
    } catch {
      /* not an origin */
    }
  }
  return out
}

/**
 * With an allow-list, only its origins. Without one (no INTEGRATION_ORIGINS, no OPENGYM_URL), any
 * http(s) origin: these routes take no cookie, only a pairing code or a bearer token, which a page
 * on any origin needs to have first, so CORS adds no protection there, it only kept a self-hosted
 * openGym on its own subdomain from linking until OPENGYM_URL was set (#70).
 */
function originAllowed(origin: string): boolean {
  const list = integrationOrigins()
  if (list.size) return list.has(origin)
  return /^https?:\/\/[^/\s]+$/.test(origin)
}

function withCors(req: Request, res: Response): Response {
  const origin = req.headers.get('origin')
  const headers = new Headers(res.headers)
  headers.append('vary', 'Origin')
  if (origin && originAllowed(origin)) {
    headers.set('access-control-allow-origin', origin)
    headers.set('access-control-allow-headers', 'Authorization, Content-Type')
    headers.set('access-control-allow-methods', 'GET, POST, OPTIONS')
    headers.set('access-control-max-age', '600')
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

/**
 * A route another app's web page may call from its own origin (openGym reading the summary or
 * redeeming a pairing code). It answers with CORS headers for the allowed origins only, without
 * Allow-Credentials, so a browser never sends or reads a session cookie through it. These routes
 * authenticate by bearer token or pairing code, so there is no cookie to protect and the
 * same-origin check of route() does not apply.
 */
export function corsRoute<C = unknown>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    let res: Response
    try {
      res = await fn(req, ctx)
    } catch (e) {
      res = errorResponse(e)
    }
    return withCors(req, res)
  }
}

/** The OPTIONS preflight for a corsRoute. */
export const corsPreflight = corsRoute(async () => new Response(null, { status: 204 }))

/**
 * Cookie-authenticated writes must come from our own origin. SameSite=Lax already stops most
 * cross-site POSTs; this closes the rest. Requests with a bearer token are exempt because they
 * do not ride on ambient cookies.
 */
function checkOrigin(req: Request) {
  if (req.headers.get('authorization')?.startsWith('Bearer ')) return
  const origin = req.headers.get('origin')
  if (!origin) return // non-browser clients (curl, tests) send no Origin and carry no ambient cookie risk
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  let ok = false
  try {
    const o = new URL(origin)
    ok = o.host === host || origin === new URL(config().APP_URL).origin
  } catch {
    ok = false
  }
  if (!ok) throw new HttpError(403, 'bad_origin', 'Cross-origin request rejected')
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let data: unknown
  try {
    data = await req.json()
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must be JSON')
  }
  return schema.parse(data)
}

export function query<T>(req: Request, schema: ZodType<T>): T {
  const u = new URL(req.url)
  return schema.parse(Object.fromEntries(u.searchParams.entries()))
}

export function clientIp(req: Request): string {
  if (config().TRUST_PROXY) {
    const cf = req.headers.get('cf-connecting-ip')
    if (cf) return cf
    const xff = req.headers.get('x-forwarded-for')
    if (xff) return xff.split(',')[0].trim()
    const real = req.headers.get('x-real-ip')
    if (real) return real
  }
  return 'local'
}

export function limit(name: string, key: string, l: Limit) {
  const retry = hit(name, key, l)
  if (retry > 0) throw new HttpError(429, 'rate_limited', 'Too many requests, try again later', { retryAfter: retry })
}
