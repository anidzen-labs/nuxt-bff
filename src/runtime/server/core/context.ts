import type { H3Error, H3Event } from 'h3'
import type { RateLimiter } from '../../shared/rate-limit'
import type { CacheState } from '../../shared/cache'
import type { ResolvedBffConfig, ResolvedUpstream } from '../../shared/types'

export interface BffRequestContext {
  event: H3Event
  upstream: ResolvedUpstream
  requestId: string | undefined
  method: string
  url: string
  headers: Headers
  resource: string | undefined
}

export interface BffResponseContext {
  event: H3Event
  upstream: ResolvedUpstream
  request: BffRequestContext
  status: number
  headers: Headers
  cache: CacheState
  duration: number
}

export interface BffErrorContext {
  event: H3Event
  upstream: ResolvedUpstream | undefined
  requestId: string | undefined
  error: H3Error
}

export interface BffServerHooks {
  'bff:request': (ctx: BffRequestContext) => void | Promise<void>
  'bff:response': (ctx: BffResponseContext) => void | Promise<void>
  'bff:error': (ctx: BffErrorContext) => void | Promise<void>
}

export interface BffStorage {
  getItem: (key: string) => Promise<unknown>
  setItem: (key: string, value: unknown) => Promise<void>
}

export interface BffLogger {
  debug: (message: string) => void
  warn: (message: string) => void
  error: (message: string, error?: unknown) => void
}

export interface BffRuntime {
  config: ResolvedBffConfig
  dev: boolean
  callHook: <Name extends keyof BffServerHooks>(name: Name, ctx: Parameters<BffServerHooks[Name]>[0]) => Promise<unknown>
  getStorage: (mount: string) => BffStorage | undefined
  getRateLimiter: (upstream: ResolvedUpstream) => RateLimiter | undefined
  logger: BffLogger
  fetch: typeof fetch
  now: () => number
}
