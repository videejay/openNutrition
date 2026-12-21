import { describe, expect, it } from 'vitest'
import en from '@/i18n/en'
import de from '@/i18n/de'
import { SETTINGS_INDEX, searchSettings } from '@/app/(app)/settings/search'
import type { MessageKey } from '@/i18n'

const t = (pack: Record<string, string>) => (k: MessageKey) => pack[k]
const all = { local: false, admin: true }

describe('search in settings', () => {
  it('every entry has words to show', () => {
    for (const e of SETTINGS_INDEX) {
      expect(en[e.key], e.key).toBeTruthy()
      if (e.page) expect(en[e.page], e.page).toBeTruthy()
    }
  })
  it('finds a setting by its words and opens the page it is on', () => {
    const hits = searchSettings('quiet', t(en), all)
    expect(hits[0]).toMatchObject({ href: '/settings/notifications', key: 'notif.quiet' })
    expect(searchSettings('accent col', t(en), all)[0].href).toBe('/settings/look')
  })
  it('a page name lists the page first, then what is on it', () => {
    const hits = searchSettings('notifications', t(en), all)
    expect(hits[0]).toMatchObject({ key: 'notif.title' })
    expect(hits.length).toBeGreaterThan(3)
  })
  it('works in the person\'s language and ignores case and accents', () => {
    expect(searchSettings('SPRACHE', t(de), all).some((h) => h.href === '/settings/general')).toBe(true)
    expect(searchSettings('zzzz', t(en), all)).toEqual([])
    expect(searchSettings('  ', t(en), all)).toEqual([])
  })
  it('finds the tutorials, and each one by its name', () => {
    expect(searchSettings('tutorials', t(en), all)[0]).toMatchObject({ href: '/settings/tutorials', key: 'tour.tutorials' })
    expect(searchSettings('recipe', t(en), all).some((h) => h.href === '/settings/tutorials')).toBe(true)
    expect(searchSettings('anleitung', t(de), all)[0].href).toBe('/settings/tutorials')
  })
  it('leaves out what this person cannot open', () => {
    expect(searchSettings('claude code', t(en), { local: false, admin: false })).toEqual([])
    expect(searchSettings('passkeys', t(en), { local: true, admin: true })).toEqual([])
    expect(searchSettings('invites', t(en), all)[0].href).toBe('/settings/account')
  })
})
