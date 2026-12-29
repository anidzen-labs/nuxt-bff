import type { ResolvedRateLimit } from './types'

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  resetAt: number
}

export interface RateLimiter {
  hit: (key: string) => RateLimitResult
}

export function createMemoryRateLimiter(
  options: ResolvedRateLimit,
  { now = Date.now, maxKeys = 10_000 }: { now?: () => number, maxKeys?: number } = {},
): RateLimiter {
  const windows = new Map<string, { count: number, resetAt: number }>()

  function evictExpired(time: number) {
    for (const [key, entry] of windows) {
      if (entry.resetAt <= time) windows.delete(key)
    }
    for (const key of windows.keys()) {
      if (windows.size < maxKeys) break
      windows.delete(key)
    }
  }

  return {
    hit(key) {
      const time = now()
      let entry = windows.get(key)
      if (!entry || entry.resetAt <= time) {
        if (!entry && windows.size >= maxKeys) evictExpired(time)
        entry = { count: 0, resetAt: time + options.window }
        windows.set(key, entry)
      }
      entry.count++
      return {
        allowed: entry.count <= options.max,
        limit: options.max,
        remaining: Math.max(0, options.max - entry.count),
        resetAt: entry.resetAt,
      }
    },
  }
}
