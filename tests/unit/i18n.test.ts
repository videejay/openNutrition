import { describe, expect, it } from 'vitest'
import en from '@/i18n/en'
import de from '@/i18n/de'
import fr from '@/i18n/fr'
import it_ from '@/i18n/it'
import es from '@/i18n/es'
import pt from '@/i18n/pt'
import vi from '@/i18n/vi'
import { translator } from '@/i18n'
import { intlLocale, pickLocale } from '@/i18n/locales'

const PACKS = { de, fr, it: it_, es, pt, vi }

describe('translations', () => {
  for (const [lang, pack] of Object.entries(PACKS)) {
    it(`${lang} defines every English key, none empty, same placeholders`, () => {
      expect(Object.keys(pack).sort()).toEqual(Object.keys(en).sort())
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
      for (const k of Object.keys(en) as (keyof typeof en)[]) {
        expect(pack[k].trim(), k).not.toBe('')
        expect(vars(pack[k]), `${lang} ${k}`).toBe(vars(en[k]))
      }
      expect(pack['meta.locale']).toBe(lang)
      expect(pack['weekday.short'].split(',')).toHaveLength(7)
    })
  }
  it('interpolates and falls back to English for unknown locales', () => {
    expect(translator('de')('add.logged', { name: 'Hafer' })).toBe('Hafer eingetragen')
    expect(translator('fr')('add.logged', { name: 'Avoine' })).toBe('Avoine enregistré')
    expect(translator('xx')('common.save')).toBe('Save')
  })
  it('uses no em dashes in UI copy', () => {
    for (const pack of [en, ...Object.values(PACKS)]) for (const [k, v] of Object.entries(pack)) expect(v.includes('—'), k).toBe(false)
  })
  it('picks the first browser language we speak, with Swiss formats for the Swiss languages', () => {
    expect(pickLocale(['it-CH', 'de-CH'])).toBe('it')
    expect(pickLocale('pt-BR,pt;q=0.9,en;q=0.8')).toBe('pt')
    expect(pickLocale('vi-VN,vi;q=0.9,en;q=0.8')).toBe('vi')
    expect(pickLocale(['ja-JP'])).toBe('en')
    expect(intlLocale('fr')).toBe('fr-CH')
    expect(intlLocale('xx')).toBe('en-GB')
  })
})
