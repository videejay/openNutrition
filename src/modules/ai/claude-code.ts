// Claude Code, run in this process through Anthropic's Claude Agent SDK (the same way openGym does).
// Two ways to sign in, both chosen by the admin in Settings, Photo analysis:
//
//  - 'login': the Claude Code login already on this server (`claude`, then /login, as the user that
//    runs this app). Nothing is stored here.
//  - 'token': a token from `claude setup-token`, pasted once and kept in the app's settings.
//
// The model gets one message (the photo and the question) and no tools at all: it cannot read a
// file, run a command or reach a server, however it is prompted. Only a whitelist of environment
// variables reaches the Claude Code process, so the database and the app's secrets do not.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { query, type Options, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AiErrorKind } from './providers'

export const CLAUDE_CODE_TIMEOUT_MS = 120_000

export type ClaudeCodeResult = { output: unknown } | { error: AiErrorKind; message: string }

export interface ClaudeCodeAsk {
  prompt: string
  /** the answer must match this JSON schema; without it the answer is text */
  schema?: Record<string, unknown>
  /** a base64 JPEG; without it the question is asked in words only */
  image?: string
  /** a setup token; empty means the Claude Code login on this server */
  token: string
  /** an alias ("sonnet") or a model name; empty is the Claude Code default */
  model?: string
  timeoutMs?: number
  signal?: AbortSignal
}

const KEEP_ENV = ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'TMPDIR', 'TEMP', 'TMP', 'LANG']

/** The only environment the Claude Code process gets: what it needs to run, and the token if any. */
export function childEnv(token: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const k of KEEP_ENV) {
    const v = process.env[k]
    if (v) env[k] = v
  }
  if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token
  return env
}

async function* oneMessage(prompt: string, image?: string): AsyncGenerator<SDKUserMessage> {
  const content = [
    ...(image ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: image } }] : []),
    { type: 'text' as const, text: prompt },
  ]
  yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: '' }
}

const SIGN_IN = 'Claude Code is not signed in on this server. Sign in again in Settings, Photo analysis.'

/** What an error text or an SDK error code means, as one of the app's error kinds. */
export function classify(text: string, code = ''): ClaudeCodeResult {
  const t = text.toLowerCase()
  if (/authentication_failed|oauth_org|account_on_hold|verification_required/.test(code) || /log ?in|not logged|authenticat|unauthori|invalid api key|oauth/.test(t))
    return { error: 'auth', message: SIGN_IN }
  if (code === 'billing_error' || /credit balance|billing/.test(t)) return { error: 'billing', message: 'The Claude account has no credit left' }
  if (code === 'rate_limit' || /usage limit|rate limit|limit reached/.test(t)) return { error: 'rate_limit', message: 'Your Claude plan has reached its limit for now' }
  if (code === 'overloaded' || code === 'server_error' || /overloaded/.test(t)) return { error: 'overloaded', message: 'Claude is busy right now' }
  if (code === 'model_not_found') return { error: 'model', message: 'Claude Code does not know the model it was asked for' }
  return { error: 'bad_response', message: 'Claude Code could not finish the answer' }
}

/** Asks Claude Code once. Never throws: a failure comes back as an error kind and a sentence. */
export async function askClaudeCode(a: ClaudeCodeAsk): Promise<ClaudeCodeResult> {
  const dir = await mkdtemp(path.join(tmpdir(), 'on-claude-'))
  const ac = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    ac.abort()
  }, a.timeoutMs ?? CLAUDE_CODE_TIMEOUT_MS)
  const onAbort = () => ac.abort()
  a.signal?.addEventListener('abort', onAbort)
  const timeout: ClaudeCodeResult = { error: 'timeout', message: 'Claude Code did not answer in time' }
  let stderr = ''
  let output: unknown
  let failure: ClaudeCodeResult | null = null
  try {
    const options: Options = {
      // no built-in tool at all, no settings, hooks or MCP servers from the account, no session kept
      tools: [],
      settingSources: [],
      maxTurns: 1,
      persistSession: false,
      permissionMode: 'dontAsk',
      cwd: dir,
      abortController: ac,
      env: childEnv(a.token),
      ...(a.model ? { model: a.model } : {}),
      stderr: (d: string) => {
        if (stderr.length < 4000) stderr += d
      },
      ...(a.schema ? { outputFormat: { type: 'json_schema' as const, schema: a.schema } } : {}),
    }
    for await (const m of query({ prompt: oneMessage(a.prompt, a.image || undefined), options })) {
      if (m.type === 'assistant' && m.error) failure = classify(m.error, m.error)
      if (m.type !== 'result') continue
      if (m.subtype === 'success' && !m.is_error) {
        const v = m as unknown as { structured_output?: unknown; result?: unknown }
        output = v.structured_output ?? v.result
      } else {
        failure = classify(JSON.stringify(m).slice(0, 2000))
      }
    }
  } catch (e) {
    if (timedOut || a.signal?.aborted) return timeout
    return classify(stderr || (e instanceof Error ? e.message : String(e)))
  } finally {
    clearTimeout(timer)
    a.signal?.removeEventListener('abort', onAbort)
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
  if (timedOut) return timeout
  if (failure) return failure
  if (output == null || output === '') return { error: 'bad_response', message: 'Claude Code returned no answer' }
  return { output }
}

/** Is Claude Code signed in and answering? A one-word round trip, the cheapest real check there is. */
export async function checkClaudeCode(token: string, signal?: AbortSignal): Promise<ClaudeCodeResult | { ok: true }> {
  const r = await askClaudeCode({ prompt: 'Reply with the single word OK.', token, timeoutMs: 90_000, signal })
  return 'output' in r ? { ok: true } : r
}
