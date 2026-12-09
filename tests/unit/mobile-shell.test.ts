// The iPhone app's server picker (mobile/shell/server.ts): what counts as a server address and what
// an openNutrition server answers.
import { describe, expect, it } from 'vitest'
import { classifyHealth, hostOf, isLocalHost, isOpenNutritionManifest, messages, normalizeServerUrl, PACK_KEYS, pickLocale } from '../../mobile/shell/server'

describe('server address', () => {
  it('adds https:// to a domain and keeps only the origin', () => {
    expect(normalizeServerUrl('food.example.org')).toEqual({ ok: true, url: 'https://food.example.org' })
    expect(normalizeServerUrl('  https://Food.Example.org/login?next=/  ')).toEqual({ ok: true, url: 'https://food.example.org' })
    expect(normalizeServerUrl('https://food.example.org:8443/')).toEqual({ ok: true, url: 'https://food.example.org:8443' })
    expect(normalizeServerUrl('https://food.example.org:443')).toEqual({ ok: true, url: 'https://food.example.org' })
  })

  it('takes plain http:// on the home network only, and guesses it there', () => {
    expect(normalizeServerUrl('192.168.1.20:3000')).toEqual({ ok: true, url: 'http://192.168.1.20:3000' })
    expect(normalizeServerUrl('nas:3000')).toEqual({ ok: true, url: 'http://nas:3000' })
    expect(normalizeServerUrl('http://nutrition.local')).toEqual({ ok: true, url: 'http://nutrition.local' })
    expect(normalizeServerUrl('https://192.168.1.20')).toEqual({ ok: true, url: 'https://192.168.1.20' })
    expect(normalizeServerUrl('http://food.example.org')).toEqual({ ok: false, reason: 'insecure' })
    expect(normalizeServerUrl('http://8.8.8.8')).toEqual({ ok: false, reason: 'insecure' })
  })

  it('refuses what is not a server address', () => {
    expect(normalizeServerUrl('')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeServerUrl('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeServerUrl('ftp://food.example.org')).toEqual({ ok: false, reason: 'invalid' })
    expect(normalizeServerUrl('javascript:alert(1)')).toEqual({ ok: false, reason: 'invalid' })
    expect(normalizeServerUrl('food example org')).toEqual({ ok: false, reason: 'invalid' })
    expect(normalizeServerUrl('https://me:secret@food.example.org')).toEqual({ ok: false, reason: 'credentials' })
  })

  it('knows the local hosts', () => {
    for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.0.1', '100.101.102.103', 'nas', 'pi.local', '[::1]', '[fd12:3456::1]', '[fe80::1]']) {
      expect(isLocalHost(h), h).toBe(true)
    }
    for (const h of ['example.org', '8.8.8.8', '172.32.0.1', '100.128.0.1', '[2001:db8::1]', 'nutrition.example.local.org']) {
      expect(isLocalHost(h), h).toBe(false)
    }
  })

  it('names the host with its port', () => {
    expect(hostOf('http://192.168.1.20:3000')).toBe('192.168.1.20:3000')
    expect(hostOf('https://food.example.org')).toBe('food.example.org')
  })
})

describe('what the server answers', () => {
  it('tells an openNutrition server from anything else', () => {
    expect(classifyHealth(200, { ok: true, app: 'openNutrition' })).toBe('ok')
    expect(classifyHealth(503, { ok: false })).toBe('down')
    expect(classifyHealth(200, { ok: true })).toBe('legacy')
    expect(classifyHealth(200, { ok: true, app: 'openGym' })).toBe('other')
    expect(classifyHealth(200, '<html>')).toBe('other')
    expect(classifyHealth(404, null)).toBe('other')
  })

  it('reads the manifest of a server from before the app field', () => {
    expect(isOpenNutritionManifest({ name: 'openNutrition', short_name: 'Nutrition' })).toBe(true)
    expect(isOpenNutritionManifest({ name: 'Something else' })).toBe(false)
    expect(isOpenNutritionManifest(null)).toBe(false)
  })
})

describe('picker words', () => {
  it('speaks the phone language, English otherwise', () => {
    expect(pickLocale(['de-CH', 'en'])).toBe('de')
    expect(pickLocale(['pt-BR'])).toBe('pt')
    expect(pickLocale(['vi-VN'])).toBe('vi')
    expect(pickLocale(['zh-CN'])).toBe('zh-Hans')
    expect(pickLocale(['zh-Hans-CN'])).toBe('zh-Hans')
    // Traditional by script or by region
    expect(pickLocale(['zh-TW'])).toBe('zh-Hant')
    expect(pickLocale(['zh-Hant'])).toBe('zh-Hant')
    expect(pickLocale(['zh-Hant-HK'])).toBe('zh-Hant')
    expect(pickLocale(['zh-MO'])).toBe('zh-Hant')
    expect(pickLocale(['ja-JP'])).toBe('en')
    expect(pickLocale([])).toBe('en')
  })

  it('has every message in every language, with the host filled in', () => {
    for (const [lang, keys] of Object.entries(PACK_KEYS.all)) expect(keys.sort(), lang).toEqual([...PACK_KEYS.en].sort())
    expect(messages('de')('err.other', { host: 'x.org' })).toBe('x.org antwortet, ist aber kein openNutrition-Server.')
  })

  it('uses no em dashes (openGym copy rule)', () => {
    for (const l of ['en', 'de', 'fr', 'it', 'es', 'pt', 'vi', 'zh-Hans', 'zh-Hant'] as const) {
      const t = messages(l)
      for (const k of PACK_KEYS.en) expect(t(k as Parameters<typeof t>[0]), `${l} ${k}`).not.toContain('—')
    }
  })
})
