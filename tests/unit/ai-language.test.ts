// The AI prompts must ask for the user's language: without a zh-Hans or zh-Hant entry, a Chinese
// user's photo analysis would come back in English.
import { describe, expect, it } from 'vitest'
import { describePrompt } from '@/modules/ai/describe'
import { promptFor } from '@/modules/ai/schema'

describe('AI prompts in Chinese', () => {
  it('asks for Simplified Chinese labels and notes', () => {
    expect(describePrompt('一个蛋', 'zh-Hans')).toContain('Simplified Chinese')
    expect(promptFor('zh-Hans')).toContain('Simplified Chinese')
  })
  it('asks for Traditional Chinese as written in Taiwan', () => {
    expect(describePrompt('一顆蛋', 'zh-Hant')).toContain('Traditional Chinese as written in Taiwan')
    expect(promptFor('zh-Hant')).toContain('Traditional Chinese as written in Taiwan')
  })
})
