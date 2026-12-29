import { describe, expect, it } from 'vitest'
import { createMemoryRateLimiter } from '../../src/runtime/shared/rate-limit'

describe('createMemoryRateLimiter', () => {
  it('allows max hits per window, then blocks until the window ends', () => {
    let time = 0
    const limiter = createMemoryRateLimiter({ max: 2, window: 1000 }, { now: () => time })

    expect(limiter.hit('ip').allowed).toBe(true)
    expect(limiter.hit('ip')).toEqual({ allowed: true, limit: 2, remaining: 0, resetAt: 1000 })
    expect(limiter.hit('ip').allowed).toBe(false)

    time = 1000
    expect(limiter.hit('ip')).toEqual({ allowed: true, limit: 2, remaining: 1, resetAt: 2000 })
  })

  it('counts keys separately', () => {
    const limiter = createMemoryRateLimiter({ max: 1, window: 1000 }, { now: () => 0 })

    limiter.hit('a')

    expect(limiter.hit('a').allowed).toBe(false)
    expect(limiter.hit('b').allowed).toBe(true)
  })

  it('evicts old keys instead of growing past maxKeys', () => {
    const limiter = createMemoryRateLimiter({ max: 1, window: 60_000 }, { now: () => 0, maxKeys: 2 })

    limiter.hit('a')
    limiter.hit('b')
    limiter.hit('c')

    // "a" was evicted to make room, so its counter starts again.
    expect(limiter.hit('a').allowed).toBe(true)
  })
})
