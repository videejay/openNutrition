// Claude as the photo provider: what the app sends, what it takes back, and that every way the
// API can say no becomes one of our error kinds (which the app translates for the person).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiProviderError, visionProvider, type AiConfig } from '@/modules/ai/providers'
import { parseAnalysis } from '@/modules/ai/schema'

const cfg: AiConfig = { provider: 'anthropic', ollamaBaseUrl: '', ollamaModel: '', baseUrl: '', apiKey: 'sk-other-service', model: '', anthropicApiKey: 'sk-ant-test', anthropicModel: 'claude-opus-5-5', claudeCodeToken: '', claudeCodeUserId: '', claudeCodeUserIds: [], thirdParty: true }

const answer = { isFood: true, foods: [{ name: 'banana', label: 'Banane', searchTerms: ['bananas raw'], estimatedGrams: 110, portionDescription: null, confidence: 'high', notes: null }], uncertainties: [] }

function message(over: Record<string, unknown> = {}) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
    ...over,
  }
}

type Call = { url: string; headers: Headers; body: Record<string, unknown> | null }

function stubFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : null
    const call: Call = {
      url: req ? req.url : String(input),
      headers: new Headers(req ? req.headers : init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    }
    calls.push(call)
    return respond(call)
  })
  return calls
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } })
const apiError = (status: number, type: string) => json(status, { type: 'error', error: { type, message: 'no' } })

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(AiProviderError)
    return (e as AiProviderError).kind
  }
  throw new Error('did not fail')
}

afterEach(() => vi.unstubAllGlobals())

describe('Claude photo provider', () => {
  it('sends the photo with the JSON schema and its own key, and returns what the schema asked for', async () => {
    const calls = stubFetch(() => json(200, message()))
    const p = visionProvider(cfg)!
    expect(p.id).toBe('anthropic')
    expect(p.thirdParty).toBe(true)
    const out = await p.analyze('QUJD', AbortSignal.timeout(5000), 'de')
    expect(parseAnalysis(out).foods[0].name).toBe('banana')

    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages')
    // the Anthropic key, never the key saved for another service
    expect(calls[0].headers.get('authorization')).toBe('Bearer sk-ant-test')
    const body = calls[0].body!
    expect(body.model).toBe('claude-opus-5-5')
    const content = (body.messages as { content: { type: string; source?: { media_type: string; data: string } }[] }[])[0].content
    expect(content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } })
    expect(content[1].type).toBe('text')
    const cfgOut = body.output_config as { effort: string; format: { type: string; schema: { required: string[] } } }
    expect(cfgOut.format.type).toBe('json_schema')
    expect(cfgOut.format.schema.required).toContain('foods')
    // these models reject a thinking budget and sampling settings: none are sent
    expect(body.thinking).toBeUndefined()
    expect(body.temperature).toBeUndefined()
  })

  it('fails with "auth" before any request when no key is set', async () => {
    const calls = stubFetch(() => json(200, message()))
    const p = visionProvider({ ...cfg, anthropicApiKey: '' })!
    expect(await kindOf(p.analyze('QUJD', AbortSignal.timeout(5000)))).toBe('auth')
    expect(calls).toHaveLength(0)
  })

  it.each([
    [401, 'authentication_error', 'auth'],
    [403, 'permission_error', 'auth'],
    [402, 'billing_error', 'billing'],
    [404, 'not_found_error', 'model'],
    [413, 'request_too_large', 'too_large'],
    [429, 'rate_limit_error', 'rate_limit'],
    [500, 'api_error', 'overloaded'],
    [529, 'overloaded_error', 'overloaded'],
    [400, 'invalid_request_error', 'bad_response'],
  ])('HTTP %i (%s) becomes "%s"', async (status, type, kind) => {
    stubFetch(() => apiError(status, type))
    expect(await kindOf(visionProvider(cfg)!.analyze('QUJD', AbortSignal.timeout(5000)))).toBe(kind)
  })

  it('a refusal and a cut-off answer are errors, not empty results', async () => {
    stubFetch(() => json(200, message({ stop_reason: 'refusal', content: [] })))
    expect(await kindOf(visionProvider(cfg)!.analyze('QUJD', AbortSignal.timeout(5000)))).toBe('refused')
    stubFetch(() => json(200, message({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"isFood": tr' }] })))
    expect(await kindOf(visionProvider(cfg)!.analyze('QUJD', AbortSignal.timeout(5000)))).toBe('bad_response')
  })

  it('a cancelled analysis is a timeout', async () => {
    stubFetch((c) => new Promise<Response>((_, reject) => setTimeout(() => reject(new DOMException('aborted', 'AbortError')), 20)).then(() => json(200, c)))
    const cancel = new AbortController()
    const run = visionProvider(cfg)!.analyze('QUJD', cancel.signal)
    cancel.abort()
    expect(await kindOf(run)).toBe('timeout')
  })

  it('the test button says what is wrong with the key or the model', async () => {
    const calls = stubFetch(() => json(200, { id: 'claude-opus-5-5', type: 'model', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }))
    const p = visionProvider(cfg)!
    expect(await p.diagnose!(AbortSignal.timeout(5000))).toBeNull()
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/models/claude-opus-5-5')
    stubFetch(() => apiError(401, 'authentication_error'))
    expect(await p.diagnose!(AbortSignal.timeout(5000))).toBe('auth')
    expect(await p.ping(AbortSignal.timeout(5000))).toBe(false)
    stubFetch(() => apiError(404, 'not_found_error'))
    expect(await p.diagnose!(AbortSignal.timeout(5000))).toBe('model')
  })
})
