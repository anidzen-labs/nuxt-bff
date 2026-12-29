import type { H3Event } from 'h3'
import { useNitroApp, useRuntimeConfig, useStorage } from 'nitropack/runtime'
import { createMemoryRateLimiter, type RateLimiter } from '../shared/rate-limit'
import type { ResolvedBffConfig, ResolvedUpstream } from '../shared/types'
import type { BffRuntime, BffServerHooks, BffStorage } from './core/context'
import { createBffLogger } from './core/logger'

const rateLimiters = new Map<string, RateLimiter>()
const logger = createBffLogger(import.meta.dev)

export function useBffConfig(event?: H3Event): ResolvedBffConfig {
  return useRuntimeConfig(event).bff as ResolvedBffConfig
}

export function useBffRuntime(event?: H3Event): BffRuntime {
  const config = useBffConfig(event)
  const nitroApp = useNitroApp()
  const hooks = nitroApp.hooks as unknown as { callHook: (name: keyof BffServerHooks, ctx: unknown) => Promise<unknown> }

  return {
    config,
    dev: import.meta.dev,
    callHook: (name, ctx) => hooks.callHook(name, ctx),
    getStorage: mount => useStorage(mount) as unknown as BffStorage,
    getRateLimiter(upstream: ResolvedUpstream) {
      if (!upstream.rateLimit) return undefined
      const key = `${upstream.name}:${upstream.rateLimit.max}:${upstream.rateLimit.window}`
      let limiter = rateLimiters.get(key)
      if (!limiter) {
        limiter = createMemoryRateLimiter(upstream.rateLimit)
        rateLimiters.set(key, limiter)
      }
      return limiter
    },
    logger,
    fetch: globalThis.fetch,
    now: Date.now,
  }
}
