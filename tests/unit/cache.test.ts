import { describe, expect, it } from 'vitest'
import {
  cacheEntryState,
  cacheTtl,
  createCacheEntry,
  createCacheKey,
  isCacheableRequest,
  isCacheEntry,
  parseCacheControl,
} from '../../src/runtime/shared/cache'

describe('isCacheableRequest', () => {
  it('shares anonymous GETs only', () => {
    expect(isCacheableRequest('GET', new Headers())).toBe(true)
    expect(isCacheableRequest('POST', new Headers())).toBe(false)
    expect(isCacheableRequest('GET', new Headers({ authorization: 'Bearer t' }))).toBe(false)
    expect(isCacheableRequest('GET', new Headers({ cookie: 'session=1' }))).toBe(false)
  })
})

describe('parseCacheControl', () => {
  it('reads flags and values, unquoting values', () => {
    const directives = parseCacheControl('public, max-age=300, no-cache="set-cookie"')

    expect(directives.get('public')).toBe(true)
    expect(directives.get('max-age')).toBe('300')
    expect(directives.get('no-cache')).toBe('set-cookie')
  })
})

describe('cacheTtl', () => {
  const cache = { maxAge: 60 }

  it('uses the configured maxAge when the upstream says nothing', () => {
    expect(cacheTtl(200, new Headers(), cache)).toBe(60)
  })

  it('lets the upstream shorten the TTL but never extend it', () => {
    expect(cacheTtl(200, new Headers({ 'cache-control': 'max-age=10' }), cache)).toBe(10)
    expect(cacheTtl(200, new Headers({ 'cache-control': 's-maxage=5, max-age=30' }), cache)).toBe(5)
    expect(cacheTtl(200, new Headers({ 'cache-control': 'max-age=86400' }), cache)).toBe(60)
  })

  it.each([
    ['private'],
    ['no-store'],
    ['no-cache'],
  ])('does not store a response marked %s', (directive) => {
    expect(cacheTtl(200, new Headers({ 'cache-control': directive }), cache)).toBe(0)
  })

  it('does not store non-200 responses or responses that set cookies', () => {
    expect(cacheTtl(404, new Headers(), cache)).toBe(0)
    expect(cacheTtl(200, new Headers({ 'set-cookie': 'a=1' }), cache)).toBe(0)
  })
})

describe('createCacheKey', () => {
  it('is stable for the same request and differs per vary header value', async () => {
    const url = 'http://a.test/documents/'
    const en = await createCacheKey('api', url, new Headers({ 'accept-language': 'en' }), ['accept-language'])
    const enAgain = await createCacheKey('api', url, new Headers({ 'accept-language': 'en' }), ['accept-language'])
    const hy = await createCacheKey('api', url, new Headers({ 'accept-language': 'hy' }), ['accept-language'])

    expect(en).toBe(enAgain)
    expect(en).not.toBe(hy)
    expect(en).toMatch(/^nuxt-bff:api:[0-9a-f]{64}$/)
  })
})

describe('cache entries', () => {
  it('go from fresh to stale to expired', () => {
    const now = 1_000_000
    const entry = createCacheEntry(200, [['content-type', 'text/plain']], new TextEncoder().encode('hi'), 10, { staleMaxAge: 20 }, now)

    expect(cacheEntryState(entry, now + 9_999)).toBe('fresh')
    expect(cacheEntryState(entry, now + 10_000)).toBe('stale')
    expect(cacheEntryState(entry, now + 30_000)).toBe('expired')
    expect(Buffer.from(entry.body, 'base64').toString()).toBe('hi')
  })

  it('are recognized after a round trip through JSON storage', () => {
    const entry = createCacheEntry(200, [], new Uint8Array([0, 255]), 1, { staleMaxAge: 0 })

    expect(isCacheEntry(JSON.parse(JSON.stringify(entry)))).toBe(true)
    expect(isCacheEntry({ status: 200 })).toBe(false)
    expect(isCacheEntry('nope')).toBe(false)
  })
})
