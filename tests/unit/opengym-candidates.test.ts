// #28: an IP address in APP_URL must not break /me/progress and /integration/opengym.
import { describe, expect, it } from 'vitest'
import { candidates } from '@/modules/integration/opengym'

describe('where openGym probably lives', () => {
  it('guesses gym./opengym. next to a real domain', () => {
    expect(candidates('https://nutrition.example.com', undefined)).toEqual(['https://gym.example.com', 'https://opengym.example.com', 'https://app.opengym.ch'])
  })
  it('makes no guess from an IPv4 or IPv6 address, and does not throw', () => {
    expect(candidates('http://192.168.1.20:8091', undefined)).toEqual([])
    expect(candidates('http://[fd00::20]:8091', undefined)).toEqual([])
    expect(candidates('http://192.168.1.20:8091', 'https://gym.example.com')).toEqual(['https://gym.example.com'])
  })
  it('drops a configured value that is no address instead of failing', () => {
    expect(candidates('http://nas:8091', 'https://gym.168.1.20')).toEqual([])
  })
})
