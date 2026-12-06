// Claude Code through the Claude Agent SDK: how it is asked (one message with the photo, no tools),
// which environment it gets, what its answers become, and that nobody else's photos go that way.
// The SDK is replaced by a stand-in, so no Claude Code process is started.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { askClaudeCode, childEnv, classify } from '@/modules/ai/claude-code'
import { AiProviderError, claudeCode, providerFor, type AiConfig } from '@/modules/ai/providers'
import { parseAnalysis } from '@/modules/ai/schema'

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: vi.fn() }))
const mockQuery = vi.mocked(query)

let seen: { prompt: AsyncIterable<unknown> | string; options: Record<string, unknown> } | null = null

/** Answers the way the SDK does: each message in turn, then the end. */
function answer(...messages: Record<string, unknown>[]) {
  mockQuery.mockImplementation(((params: { prompt: AsyncIterable<unknown> | string; options: Record<string, unknown> }) => {
    seen = { prompt: params.prompt, options: params.options }
    return (async function* () {
      for (const m of messages) yield m
    })()
  }) as unknown as typeof query)
}
const ok = (structured: unknown) => ({ type: 'result', subtype: 'success', is_error: false, result: 'text', structured_output: structured })
const failed = (result: string) => ({ type: 'result', subtype: 'error_during_execution', is_error: true, result })

afterEach(() => {
  mockQuery.mockReset()
  seen = null
})

const cfg = (over: Partial<AiConfig> = {}): AiConfig => ({ provider: 'ollama', ollamaBaseUrl: 'http://ollama:11434', ollamaModel: 'gemma3:4b', baseUrl: '', apiKey: '', model: '', anthropicApiKey: '', anthropicModel: '', claudeCodeToken: '', claudeCodeUserId: '', claudeCodeUserIds: [], thirdParty: false, ...over })

describe('who gets Claude Code', () => {
  const on = cfg({ claudeCodeUserId: 'owner' })
  it('the person who switched it on, and nobody else on the server', () => {
    expect(providerFor(on, 'owner')?.id).toBe('claude-code')
    // another account, an admin included, keeps the server's provider
    expect(providerFor(on, 'someone-else')?.id).toBe('ollama')
    expect(providerFor(cfg({ ...on, provider: 'none' }), 'someone-else')).toBeNull()
  })
  it('the other accounts the owner ticked as their own, and only while there is an owner', () => {
    const two = cfg({ ...on, claudeCodeUserIds: ['second'] })
    expect(providerFor(two, 'second')?.id).toBe('claude-code')
    expect(providerFor(two, 'someone-else')?.id).toBe('ollama')
    expect(providerFor(cfg({ ...two, claudeCodeUserId: '' }), 'second')?.id).toBe('ollama')
    // a stored setting from before the list existed
    expect(providerFor({ ...on, claudeCodeUserIds: undefined } as unknown as AiConfig, 'owner')?.id).toBe('claude-code')
  })
  it('nobody while it has no owner', () => {
    expect(providerFor(cfg(), '')?.id).toBe('ollama')
  })
})

describe('how Claude Code is asked', () => {
  it('one message with the photo and the question, no tools, no settings, no session kept', async () => {
    answer(ok({ isFood: true, foods: [], uncertainties: [] }))
    await askClaudeCode({ image: 'QUJD', prompt: 'What is on the plate?', schema: { type: 'object' }, token: '' })
    const o = seen!.options
    expect(o.tools).toEqual([])
    expect(o.settingSources).toEqual([])
    expect(o.maxTurns).toBe(1)
    expect(o.persistSession).toBe(false)
    expect(o.permissionMode).toBe('dontAsk')
    expect(o.outputFormat).toEqual({ type: 'json_schema', schema: { type: 'object' } })
    const messages: { message: { content: unknown } }[] = []
    for await (const m of seen!.prompt as AsyncIterable<{ message: { content: unknown } }>) messages.push(m)
    expect(messages).toHaveLength(1)
    expect(messages[0].message.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
      { type: 'text', text: 'What is on the plate?' },
    ])
  })

  it('a question in words only carries no picture', async () => {
    answer(ok({ isFood: true, foods: [], uncertainties: [] }))
    await askClaudeCode({ prompt: 'two eggs and toast', token: '' })
    const messages: { message: { content: unknown } }[] = []
    for await (const m of seen!.prompt as AsyncIterable<{ message: { content: unknown } }>) messages.push(m)
    expect(messages[0].message.content).toEqual([{ type: 'text', text: 'two eggs and toast' }])
  })

  it('gets only a short list of environment variables, and the token when there is one', () => {
    process.env.ON_TEST_SECRET = 'do-not-pass'
    try {
      const env = childEnv('tok-123')
      expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe('tok-123')
      expect(env.ON_TEST_SECRET).toBeUndefined()
      expect(env.DATABASE_URL).toBeUndefined()
      expect(childEnv('')).not.toHaveProperty('CLAUDE_CODE_OAUTH_TOKEN')
    } finally {
      delete process.env.ON_TEST_SECRET
    }
  })
})

describe('what Claude Code answers', () => {
  it('the photo answer becomes the app analysis, trimmed like every other provider', async () => {
    answer(ok({ isFood: true, foods: [{ name: 'margherita pizza', label: null, searchTerms: ['pizza'], estimatedGrams: 350, portionDescription: 'x'.repeat(400), confidence: 'high', notes: null }], uncertainties: [] }))
    const out = parseAnalysis(await claudeCode(cfg({ claudeCodeUserId: 'owner' })).analyze('QUJD', AbortSignal.timeout(20000), 'en'))
    expect(out.foods[0].name).toBe('margherita pizza')
    expect(out.foods[0].portionDescription!.length).toBeLessThanOrEqual(160)
  })

  it('a sign-in that has expired becomes the auth error, and the app says so', async () => {
    answer({ type: 'assistant', error: 'authentication_failed' }, failed('Invalid API key · Please run /login'))
    const p = claudeCode(cfg({ claudeCodeUserId: 'owner' }))
    await expect(p.analyze('QUJD', AbortSignal.timeout(20000), 'en')).rejects.toMatchObject({ kind: 'auth' })
    answer(failed('Invalid API key · Please run /login'))
    expect(await p.diagnose!(AbortSignal.timeout(5000))).toBe('auth')
  })

  it('a plan at its limit becomes rate_limit', async () => {
    answer(failed('Claude usage limit reached'))
    await expect(claudeCode(cfg({ claudeCodeUserId: 'owner' })).analyze('QUJD', AbortSignal.timeout(20000), 'en')).rejects.toBeInstanceOf(AiProviderError)
    answer(failed('Claude usage limit reached'))
    const r = await askClaudeCode({ prompt: 'p', token: '' })
    expect(r).toMatchObject({ error: 'rate_limit' })
  })

  it('a query that throws is read the same way', async () => {
    mockQuery.mockImplementation((() => (async function* () {
      throw new Error('Claude Code is not logged in')
    })()) as unknown as typeof query)
    expect(await askClaudeCode({ prompt: 'p', token: '' })).toMatchObject({ error: 'auth' })
  })

  it('an empty answer is a bad answer, and a working round trip is a passed check', async () => {
    answer({ type: 'result', subtype: 'success', is_error: false, result: '' })
    expect(await askClaudeCode({ prompt: 'p', token: '' })).toMatchObject({ error: 'bad_response' })
    answer(ok('OK'))
    expect(await claudeCode(cfg({ claudeCodeUserId: 'owner' })).diagnose!(AbortSignal.timeout(5000))).toBeNull()
  })

  it('reads the error text and the SDK error code', () => {
    expect(classify('something odd')).toMatchObject({ error: 'bad_response' })
    expect(classify('', 'billing_error')).toMatchObject({ error: 'billing' })
    expect(classify('', 'overloaded')).toMatchObject({ error: 'overloaded' })
    expect(classify('', 'authentication_failed')).toMatchObject({ error: 'auth' })
  })
})
