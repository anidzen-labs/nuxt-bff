import { createApp, eventHandler, toNodeListener, type H3Event } from 'h3'
import { normalizeBffOptions, type BffModuleOptions } from '../../src/runtime/shared/config'
import { createMemoryRateLimiter, type RateLimiter } from '../../src/runtime/shared/rate-limit'
import { BffErrorCode } from '../../src/runtime/shared/errors'
import { findUpstreamByPath } from '../../src/runtime/shared/path'
import type { BffRuntime, BffServerHooks, BffStorage } from '../../src/runtime/server/core/context'
import { createBffError } from '../../src/runtime/server/core/errors'
import { proxyUpstreamRequest } from '../../src/runtime/server/core/proxy'
import { listen } from './servers'

export interface TestRuntime extends BffRuntime {
  hooks: { [Name in keyof BffServerHooks]: BffServerHooks[Name][] }
  store: Map<string, unknown>
  logs: { level: 'debug' | 'warn' | 'error', message: string }[]
}

export function createTestRuntime(options: BffModuleOptions, overrides: Partial<BffRuntime> = {}): TestRuntime {
  const { config } = normalizeBffOptions(options)
  const hooks: TestRuntime['hooks'] = { 'bff:request': [], 'bff:response': [], 'bff:error': [] }
  const store = new Map<string, unknown>()
  const storage: BffStorage = {
    getItem: async key => store.get(key) ?? null,
    setItem: async (key, value) => {
      // Storage drivers serialize; a test that passes only with live objects would lie.
      store.set(key, JSON.parse(JSON.stringify(value)))
    },
  }
  const limiters = new Map<string, RateLimiter>()
  const logs: TestRuntime['logs'] = []

  return {
    config,
    dev: false,
    hooks,
    store,
    logs,
    async callHook(name, ctx) {
      for (const hook of hooks[name]) await (hook as (ctx: unknown) => unknown)(ctx)
    },
    getStorage: () => storage,
    getRateLimiter(upstream) {
      if (!upstream.rateLimit) return undefined
      let limiter = limiters.get(upstream.name)
      if (!limiter) {
        limiter = createMemoryRateLimiter(upstream.rateLimit)
        limiters.set(upstream.name, limiter)
      }
      return limiter
    },
    logger: {
      debug: message => logs.push({ level: 'debug', message }),
      warn: message => logs.push({ level: 'warn', message }),
      error: message => logs.push({ level: 'error', message }),
    },
    fetch: globalThis.fetch,
    now: Date.now,
    ...overrides,
  }
}

export type RouteHandler = (event: H3Event, runtime: TestRuntime) => unknown

/**
 * The proxy core on a bare h3 app, mounted the way the Nitro handler mounts it.
 * `routes` adds app routes in front of the proxy, like `server/api/*.ts` files would.
 */
export async function startBff(runtime: TestRuntime, routes: Record<string, RouteHandler> = {}) {
  const app = createApp()
  app.use(eventHandler((event) => {
    const custom = routes[event.path.split('?')[0]!]
    if (custom) return custom(event, runtime)
    const upstream = findUpstreamByPath(runtime.config.upstreams, event.path)
    if (!upstream) throw createBffError({ statusCode: 404, code: BffErrorCode.ResourceNotAllowed })
    return proxyUpstreamRequest(event, upstream, runtime)
  }))
  return listen(toNodeListener(app))
}
