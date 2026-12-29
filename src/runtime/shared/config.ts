import { DEFAULT_REQUEST_HEADERS, DEFAULT_RESPONSE_HEADERS } from './headers'
import { normalizeOrigin } from './origin'
import type {
  MaskMode,
  PublicBffConfig,
  ResolvedBffConfig,
  ResolvedCache,
  ResolvedRateLimit,
  ResolvedRetry,
  ResolvedUpstream,
  TrailingSlash,
} from './types'

export const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const
export type HttpMethod = typeof HTTP_METHODS[number]

export interface BffRetryOptions {
  attempts?: number
  delay?: number
  maxDelay?: number
  methods?: HttpMethod[]
  statusCodes?: number[]
  onTimeout?: boolean
}

export interface BffCacheOptions {
  maxAge?: number
  staleMaxAge?: number
  maxEntrySize?: number
  varyHeaders?: string[]
  storage?: string
}

export interface BffRateLimitOptions {
  max: number
  window?: number
}

export interface BffUpstreamOptions {
  baseURL?: string
  prefix?: string
  route?: string
  resources: string[] | Record<string, true | HttpMethod[]>
  methods?: HttpMethod[]
  timeout?: number
  retry?: false | number | BffRetryOptions
  headers?: Record<string, string>
  forwardHeaders?: string[]
  exposeHeaders?: string[]
  forwardCookies?: boolean | string[]
  forwardSetCookie?: boolean
  forwardClientIp?: boolean
  trailingSlash?: TrailingSlash
  maxBodySize?: number
  cache?: false | true | BffCacheOptions
  rateLimit?: false | BffRateLimitOptions
  maskServerErrors?: MaskMode
  healthPath?: string
}

export interface BffClientOptions {
  forwardHeaders?: string[]
  forwardSetCookie?: boolean
}

export interface BffModuleOptions {
  basePath?: string
  upstreams?: Record<string, BffUpstreamOptions>
  requestIdHeader?: string | false
  trustProxy?: boolean | number
  origins?: false | string[]
  serverTiming?: boolean
  health?: boolean | { route?: string }
  client?: false | BffClientOptions
}

export class BffConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`[@anidzen/nuxt-bff] Invalid configuration:\n${issues.map(issue => `  - ${issue}`).join('\n')}`)
    this.name = 'BffConfigError'
  }
}

export interface NormalizedBffOptions {
  config: ResolvedBffConfig
  client: PublicBffConfig | false
  warnings: string[]
}

const DEFAULT_METHODS: HttpMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']
const RESERVED_RESOURCE = '_bff'
const MIB = 1024 * 1024

function normalizeRoute(value: string): string {
  const withSlash = value.startsWith('/') ? value : `/${value}`
  return withSlash.replace(/\/+$/, '')
}

function uniqueLower(...lists: (readonly string[] | undefined)[]): string[] {
  return [...new Set(lists.flatMap(list => list ?? []).map(name => name.toLowerCase()))]
}

export function normalizeBffOptions(options: BffModuleOptions): NormalizedBffOptions {
  const issues: string[] = []
  const warnings: string[] = []

  const basePath = normalizeRoute(options.basePath ?? '/api')
  if (!basePath) issues.push('`basePath` cannot be `/`: the proxy would swallow every page route.')

  const upstreamOptions = options.upstreams ?? {}

  const names = Object.keys(upstreamOptions)
  if (!names.length) issues.push('`upstreams` must define at least one upstream.')

  const upstreams: Record<string, ResolvedUpstream> = {}
  for (const name of names) {
    upstreams[name] = normalizeUpstream(name, upstreamOptions[name]!, {
      basePath,
      single: names.length === 1,
      issues,
      warnings,
    })
  }

  const routes = Object.values(upstreams).map(upstream => [upstream.name, upstream.route] as const)
  for (const [nameA, routeA] of routes) {
    for (const [nameB, routeB] of routes) {
      if (nameA < nameB && (routeA === routeB || routeA.startsWith(`${routeB}/`) || routeB.startsWith(`${routeA}/`))) {
        issues.push(`Upstreams "${nameA}" (${routeA}) and "${nameB}" (${routeB}) have overlapping routes.`)
      }
    }
  }

  const requestIdHeader = options.requestIdHeader === undefined ? 'x-request-id' : options.requestIdHeader
  if (typeof requestIdHeader === 'string' && !/^[a-z0-9-]+$/i.test(requestIdHeader)) {
    issues.push('`requestIdHeader` must be a valid header name.')
  }

  const hops = options.trustProxy
  if (typeof hops === 'number' && (!Number.isInteger(hops) || hops < 0)) issues.push('`trustProxy` must be a boolean or the number of proxies in front of the app.')

  const health = options.health
    ? { route: normalizeRoute(typeof options.health === 'object' && options.health.route ? options.health.route : `${basePath}/${RESERVED_RESOURCE}/health`) }
    : false

  const origins = options.origins === false ? false : (options.origins ?? []).map(origin => [origin, normalizeOrigin(origin)] as const)
  for (const [origin, normalized] of origins || []) {
    if (normalized === undefined) issues.push(`\`origins\` takes full origins like https://app.example.com, not ${JSON.stringify(origin)}.`)
  }

  if (issues.length) throw new BffConfigError(issues)

  const client = options.client === false
    ? false
    : {
        basePath,
        forwardHeaders: uniqueLower(options.client?.forwardHeaders ?? ['accept-language', 'authorization', 'cookie']),
        forwardSetCookie: options.client?.forwardSetCookie ?? true,
      }

  return {
    config: {
      basePath,
      requestIdHeader: typeof requestIdHeader === 'string' ? requestIdHeader.toLowerCase() : false,
      trustProxy: options.trustProxy ?? false,
      origins: origins === false ? false : origins.map(([, normalized]) => normalized as string),
      serverTiming: options.serverTiming ?? false,
      health,
      upstreams,
    },
    client,
    warnings,
  }
}

interface UpstreamContext {
  basePath: string
  single: boolean
  issues: string[]
  warnings: string[]
}

function normalizeUpstream(name: string, options: BffUpstreamOptions, ctx: UpstreamContext): ResolvedUpstream {
  const { issues } = ctx
  const label = `upstreams.${name}`

  if (!/^[a-z][\w-]*$/i.test(name)) {
    issues.push(`Upstream name "${name}" must start with a letter and contain only letters, digits, "_" and "-", so it maps to an env variable.`)
  }

  const baseURL = (options.baseURL ?? '').replace(/\/+$/, '')
  if (baseURL && !/^https?:\/\/[^/]/.test(baseURL)) {
    issues.push(`\`${label}.baseURL\` must be an absolute http(s) URL, got "${baseURL}".`)
  }
  if (!baseURL) {
    ctx.warnings.push(`\`${label}.baseURL\` is empty. Requests will fail with 500 until it is set at runtime (NUXT_BFF_UPSTREAMS_${name.replace(/-/g, '_').toUpperCase()}_BASE_URL).`)
  }

  const prefix = options.prefix ? normalizeRoute(options.prefix) : ''
  const route = normalizeRoute(options.route ?? (ctx.single ? ctx.basePath : `${ctx.basePath}/${name}`))
  if (!route) issues.push(`\`${label}.route\` cannot be \`/\`.`)

  const methods = normalizeMethods(options.methods ?? DEFAULT_METHODS, `${label}.methods`, issues)
  const resources = normalizeResources(options.resources, label, issues)

  const timeout = options.timeout ?? 15_000
  if (!Number.isInteger(timeout) || timeout <= 0) issues.push(`\`${label}.timeout\` must be a positive integer (ms).`)

  const maxBodySize = options.maxBodySize ?? 10 * MIB
  if (!Number.isInteger(maxBodySize) || maxBodySize <= 0) issues.push(`\`${label}.maxBodySize\` must be a positive integer (bytes).`)

  const trailingSlash = options.trailingSlash ?? 'preserve'
  if (!['preserve', 'always', 'never'].includes(trailingSlash)) issues.push(`\`${label}.trailingSlash\` must be preserve, always or never.`)

  const maskServerErrors = options.maskServerErrors ?? 'production'
  if (!['production', 'always', 'never'].includes(maskServerErrors)) issues.push(`\`${label}.maskServerErrors\` must be production, always or never.`)

  const headers: Record<string, string> = {}
  for (const [header, value] of Object.entries(options.headers ?? {})) {
    if (typeof value !== 'string') issues.push(`\`${label}.headers.${header}\` must be a string.`)
    else headers[header.toLowerCase()] = value
  }

  const cookies = options.forwardCookies ?? false
  if (Array.isArray(cookies) && cookies.some(cookie => typeof cookie !== 'string' || !cookie)) {
    issues.push(`\`${label}.forwardCookies\` must be a boolean or a list of cookie names.`)
  }

  return {
    name,
    route,
    baseURL,
    prefix,
    resources,
    methods,
    timeout,
    retry: normalizeRetry(options.retry, label, issues),
    headers,
    requestHeaders: uniqueLower(DEFAULT_REQUEST_HEADERS, options.forwardHeaders),
    responseHeaders: uniqueLower(DEFAULT_RESPONSE_HEADERS, options.exposeHeaders),
    cookies,
    setCookie: options.forwardSetCookie ?? false,
    forwardClientIp: options.forwardClientIp ?? true,
    trailingSlash,
    maxBodySize,
    cache: normalizeCache(options.cache, label, issues),
    rateLimit: normalizeRateLimit(options.rateLimit, label, issues),
    maskServerErrors,
    healthPath: options.healthPath ? normalizeRoute(options.healthPath) + (options.healthPath.endsWith('/') ? '/' : '') : '',
  }
}

function normalizeMethods(methods: readonly string[], label: string, issues: string[]): string[] {
  const upper = [...new Set(methods.map(method => method.toUpperCase()))]
  const unknown = upper.filter(method => !(HTTP_METHODS as readonly string[]).includes(method))
  if (unknown.length) issues.push(`\`${label}\` has unsupported methods: ${unknown.join(', ')}.`)
  if (!upper.length) issues.push(`\`${label}\` cannot be empty.`)
  return upper
}

function normalizeResources(resources: BffUpstreamOptions['resources'] | undefined, label: string, issues: string[]): Record<string, string[]> {
  const entries: [string, true | readonly string[]][] = Array.isArray(resources)
    ? resources.map(resource => [resource, true])
    : Object.entries(resources ?? {})

  if (!entries.length) {
    issues.push(`\`${label}.resources\` must list at least one resource. There is no "allow everything" default: name every resource this app is meant to reach.`)
  }

  const normalized: Record<string, string[]> = {}
  for (const [resource, rule] of entries) {
    if (typeof resource !== 'string' || !resource || resource === '.' || resource === '..' || /[/\\?#]/.test(resource)) {
      issues.push(`\`${label}.resources\` has an invalid name "${String(resource)}": one path segment, no slashes, no dot segments.`)
      continue
    }
    if (resource === RESERVED_RESOURCE) {
      issues.push(`\`${label}.resources\` cannot contain "${RESERVED_RESOURCE}", it is reserved for the module's own endpoints.`)
      continue
    }
    normalized[resource] = rule === true ? [] : normalizeMethods(rule, `${label}.resources.${resource}`, issues)
  }
  return normalized
}

function normalizeRetry(retry: BffUpstreamOptions['retry'], label: string, issues: string[]): ResolvedRetry {
  const options: BffRetryOptions = retry === false ? { attempts: 0 } : typeof retry === 'number' ? { attempts: retry } : retry ?? {}
  const resolved: ResolvedRetry = {
    attempts: options.attempts ?? 1,
    delay: options.delay ?? 250,
    maxDelay: options.maxDelay ?? 2000,
    methods: normalizeMethods(options.methods ?? ['GET', 'HEAD', 'OPTIONS'], `${label}.retry.methods`, issues),
    statusCodes: options.statusCodes ?? [502, 503, 504],
    onTimeout: options.onTimeout ?? false,
  }
  if (!Number.isInteger(resolved.attempts) || resolved.attempts < 0 || resolved.attempts > 10) {
    issues.push(`\`${label}.retry.attempts\` must be an integer from 0 to 10.`)
  }
  if (resolved.delay < 0 || resolved.maxDelay < resolved.delay) {
    issues.push(`\`${label}.retry\` needs 0 <= delay <= maxDelay.`)
  }
  return resolved
}

function normalizeCache(cache: BffUpstreamOptions['cache'], label: string, issues: string[]): ResolvedCache | false {
  if (!cache) return false
  const options = cache === true ? {} : cache
  const resolved: ResolvedCache = {
    maxAge: options.maxAge ?? 60,
    staleMaxAge: options.staleMaxAge ?? 0,
    maxEntrySize: options.maxEntrySize ?? MIB,
    varyHeaders: uniqueLower(options.varyHeaders ?? ['accept', 'accept-language']),
    storage: options.storage ?? 'cache',
  }
  if (!(resolved.maxAge > 0)) issues.push(`\`${label}.cache.maxAge\` must be a positive number of seconds.`)
  if (resolved.staleMaxAge < 0) issues.push(`\`${label}.cache.staleMaxAge\` cannot be negative.`)
  return resolved
}

function normalizeRateLimit(rateLimit: BffUpstreamOptions['rateLimit'], label: string, issues: string[]): ResolvedRateLimit | false {
  if (!rateLimit) return false
  const resolved = { max: rateLimit.max, window: rateLimit.window ?? 60_000 }
  if (!Number.isInteger(resolved.max) || resolved.max < 1) issues.push(`\`${label}.rateLimit.max\` must be a positive integer.`)
  if (!Number.isInteger(resolved.window) || resolved.window < 1000) issues.push(`\`${label}.rateLimit.window\` must be at least 1000 ms.`)
  return resolved
}
