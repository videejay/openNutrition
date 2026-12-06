// #29: ids without crypto.randomUUID (plain http on a LAN address is no secure context).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uuid } from '@/lib/client/uuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
afterEach(() => vi.unstubAllGlobals())

describe('uuid', () => {
  it('uses randomUUID where it exists', () => expect(uuid()).toMatch(V4))
  it('falls back to getRandomValues when randomUUID is missing', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    const ids = new Set(Array.from({ length: 200 }, uuid))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(id).toMatch(V4)
  })
})
