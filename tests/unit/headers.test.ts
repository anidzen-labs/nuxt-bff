import { describe, expect, it } from 'vitest'
import {
  BLOCKED_REQUEST_HEADERS,
  BLOCKED_RESPONSE_HEADERS,
  buildForwardedFor,
  DEFAULT_REQUEST_HEADERS,
  filterCookieHeader,
  parseRetryAfter,
  pickHeaders,
  resolveRequestId,
} from '../../src/runtime/shared/headers'

describe('pickHeaders', () => {
  it('copies only allowlisted headers', () => {
    const picked = pickHeaders(
      { 'accept-language': 'hy', 'authorization': 'Bearer t', 'x-internal': 'no' },
      DEFAULT_REQUEST_HEADERS,
      BLOCKED_REQUEST_HEADERS,
    )

    expect([...picked.entries()]).toEqual([['accept-language', 'hy'], ['authorization', 'Bearer t']])
  })

  it('keeps blocked headers out even when an app allowlists them', () => {
    const picked = pickHeaders({ 'host': 'evil.test', 'cookie': 'a=1', 'x-forwarded-for': '1.2.3.4' }, ['host', 'cookie', 'x-forwarded-for'], BLOCKED_REQUEST_HEADERS)

    expect([...picked.keys()]).toEqual([])
  })

  it('drops headers that the Connection header marks as hop-by-hop for this message', () => {
    const picked = pickHeaders({ 'connection': 'keep-alive, X-Tenant', 'x-tenant': 'a' }, ['x-tenant'], BLOCKED_REQUEST_HEADERS)

    expect(picked.has('x-tenant')).toBe(false)
  })

  it('never passes content-encoding back, since fetch already decoded the body', () => {
    const source = new Headers({ 'content-encoding': 'gzip', 'content-length': '10', 'content-type': 'text/plain' })

    const picked = pickHeaders(source, ['content-encoding', 'content-length', 'content-type'], BLOCKED_RESPONSE_HEADERS)

    expect([...picked.entries()]).toEqual([['content-type', 'text/plain']])
  })

  it('joins array values from node headers', () => {
    expect(pickHeaders({ accept: ['a', 'b'] }, ['accept'], BLOCKED_REQUEST_HEADERS).get('accept')).toBe('a, b')
  })
})

describe('filterCookieHeader', () => {
  const header = 'session=abc; theme=dark; csrftoken=xyz'

  it('keeps only named cookies', () => {
    expect(filterCookieHeader(header, ['session', 'csrftoken'])).toBe('session=abc; csrftoken=xyz')
  })

  it('does not match a cookie whose name only starts with an allowed name', () => {
    expect(filterCookieHeader('session_backup=1', ['session'])).toBeUndefined()
  })

  it('passes the header through for true and drops it for false', () => {
    expect(filterCookieHeader(header, true)).toBe(header)
    expect(filterCookieHeader(header, false)).toBeUndefined()
  })
})

describe('buildForwardedFor', () => {
  it('ignores an incoming chain unless the proxy is trusted', () => {
    expect(buildForwardedFor('6.6.6.6', '10.0.0.5', false)).toBe('10.0.0.5')
  })

  it('appends the socket address to a trusted chain', () => {
    expect(buildForwardedFor('203.0.113.7, 10.0.0.2', '10.0.0.5', true)).toBe('203.0.113.7, 10.0.0.2, 10.0.0.5')
  })

  it('returns undefined when there is nothing to send', () => {
    expect(buildForwardedFor(undefined, undefined, false)).toBeUndefined()
  })
})

describe('parseRetryAfter', () => {
  it('reads delta-seconds', () => {
    expect(parseRetryAfter('120')).toBe(120_000)
  })

  it('reads an HTTP date relative to now', () => {
    const now = Date.parse('2026-09-13T10:00:00Z')

    expect(parseRetryAfter('Sun, 13 Sep 2026 10:00:30 GMT', now)).toBe(30_000)
  })

  it('returns undefined for garbage', () => {
    expect(parseRetryAfter('soon')).toBeUndefined()
    expect(parseRetryAfter(null)).toBeUndefined()
  })
})

describe('resolveRequestId', () => {
  it('keeps a well-formed incoming id', () => {
    expect(resolveRequestId('req-01HZX.3:a')).toBe('req-01HZX.3:a')
  })

  it('replaces an id that could inject into logs or headers', () => {
    const id = resolveRequestId('abc\r\nx-admin: 1')

    expect(id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('replaces an id longer than 128 characters', () => {
    expect(resolveRequestId('a'.repeat(129))).not.toBe('a'.repeat(129))
  })
})
