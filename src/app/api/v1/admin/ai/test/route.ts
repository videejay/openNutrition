import { testAiConfig, testClaudeCode } from '@/modules/ai/settings'
import { withUser } from '@/server/api'
import { HttpError, json, route } from '@/server/http'

export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  if (user.role !== 'admin') throw new HttpError(403, 'forbidden', 'Only the admin can change this')
  // ?what=claude-code asks Claude Code (signed in on this server or with a setup token) instead of the server's provider
  if (new URL(req.url).searchParams.get('what') === 'claude-code') return json(await testClaudeCode(db))
  return json(await testAiConfig(db))
})
