// A database password with URL characters must still connect (Discord: '#' in a generated password).
import { describe, expect, it } from 'vitest'
import { safeDatabaseUrl } from '@/db/url'

describe('DATABASE_URL with a raw password', () => {
  it('encodes # @ / ? % in the password', () => {
    const u = safeDatabaseUrl('postgres://opennutrition:a#b@c/d?e%f@db:5432/opennutrition')
    expect(u).toBe('postgres://opennutrition:a%23b%40c%2Fd%3Fe%25f@db:5432/opennutrition')
    const parsed = new URL(u)
    expect(decodeURIComponent(parsed.password)).toBe('a#b@c/d?e%f')
    expect(parsed.hostname).toBe('db')
    expect(parsed.pathname).toBe('/opennutrition')
  })
  it('leaves a clean or already encoded URL alone, and keeps query options', () => {
    expect(safeDatabaseUrl('postgres://u:simple@db:5432/x')).toBe('postgres://u:simple@db:5432/x')
    expect(safeDatabaseUrl('postgres://u:a%23b@db/x?sslmode=require')).toBe('postgres://u:a%23b@db/x?sslmode=require')
    expect(safeDatabaseUrl('pglite:./data')).toBe('pglite:./data')
  })
})
