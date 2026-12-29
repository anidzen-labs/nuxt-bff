import type { BffErrorCode } from './errors'

export type TrailingSlash = 'preserve' | 'always' | 'never'

export type MaskMode = 'production' | 'always' | 'never'

export interface ResolvedRetry {
  attempts: number
  delay: number
  maxDelay: number
  methods: string[]
  statusCodes: number[]
  onTimeout: boolean
}

export interface ResolvedCache {
  maxAge: number
  staleMaxAge: number
  maxEntrySize: number
  varyHeaders: string[]
  storage: string
}

export interface ResolvedRateLimit {
  max: number
  window: number
}

export interface ResolvedUpstream {
  name: string
  route: string
  baseURL: string
  prefix: string
  resources: Record<string, string[]>
  methods: string[]
  timeout: number
  retry: ResolvedRetry
  headers: Record<string, string>
  requestHeaders: string[]
  responseHeaders: string[]
  cookies: boolean | string[]
  setCookie: boolean
  forwardClientIp: boolean
  trailingSlash: TrailingSlash
  maxBodySize: number
  cache: ResolvedCache | false
  rateLimit: ResolvedRateLimit | false
  maskServerErrors: MaskMode
  healthPath: string
}

export interface ResolvedBffConfig {
  basePath: string
  requestIdHeader: string | false
  trustProxy: boolean | number
  origins: string[] | false
  serverTiming: boolean
  health: { route: string } | false
  upstreams: Record<string, ResolvedUpstream>
}

export interface BffClientErrorContext {
  request: RequestInfo
  response: Response
  status: number
  code: BffErrorCode | undefined
  data: unknown
}

export interface PublicBffConfig {
  basePath: string
  forwardHeaders: string[]
  forwardSetCookie: boolean
}
