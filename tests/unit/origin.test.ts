import { describe, expect, it } from 'vitest'
import { isForeignWrite, normalizeOrigin } from '../../src/runtime/shared/origin'

const self = 'https://med.example.com'
const write = (over: Partial<Parameters<typeof isForeignWrite>[0]>) => isForeignWrite({ method: 'POST', origin: undefined, fetchSite: undefined, self, allowed: [], ...over })

describe('isForeignWrite', () => {
  it('lets reads through whatever their origin', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(write({ method, origin: 'https://evil.example.com', fetchSite: 'cross-site' })).toBe(false)
    }
  })

  it('takes a change from its own origin, a listed one or a client that is not a browser', () => {
    expect(write({ origin: 'https://med.example.com' })).toBe(false)
    expect(write({ origin: 'https://MED.example.com:443' })).toBe(false)
    expect(write({ origin: 'https://partner.example.com', allowed: ['https://partner.example.com'] })).toBe(false)
    expect(write({ fetchSite: 'same-origin', origin: 'https://evil.example.com' })).toBe(false)
    expect(write({ fetchSite: 'none' })).toBe(false)
    expect(write({ origin: '' })).toBe(false)
    expect(write({ method: 'delete' })).toBe(false)
  })

  it('refuses a change from a sibling subdomain, another site, an opaque or a broken origin', () => {
    expect(write({ origin: 'https://landing.example.com', fetchSite: 'same-site' })).toBe(true)
    expect(write({ origin: 'http://med.example.com' })).toBe(true)
    expect(write({ fetchSite: 'cross-site' })).toBe(true)
    expect(write({ fetchSite: 'same-site' })).toBe(true)
    expect(write({ origin: 'null' })).toBe(true)
    expect(write({ origin: 'not a url', method: 'PATCH' })).toBe(true)
  })
})

describe('normalizeOrigin', () => {
  it('keeps scheme, host and a port that is not the default', () => {
    expect(normalizeOrigin('https://App.Example.com/path?q=1')).toBe('https://app.example.com')
    expect(normalizeOrigin('http://localhost:3000')).toBe('http://localhost:3000')
    expect(normalizeOrigin('file:///etc/passwd')).toBeUndefined()
    expect(normalizeOrigin('nope')).toBeUndefined()
  })
})
