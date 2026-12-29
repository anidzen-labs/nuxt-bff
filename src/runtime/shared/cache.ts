import type { ResolvedCache } from './types'

export interface CacheEntry {
  status: number
  headers: [string, string][]
  body: string
  expiresAt: number
  staleUntil: number
}

export type CacheState = 'HIT' | 'STALE' | 'MISS' | 'BYPASS'

const SHARED_HEADERS: ReadonlySet<string> = new Set([
  'accept',
  'accept-encoding',
  'accept-language',
  'content-language',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'range',
  'user-agent',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
])

const KEYED_HEADERS: readonly string[] = ['x-forwarded-host', 'x-forwarded-proto']

export interface CacheableScope {
  varyHeaders: readonly string[]
  staticHeaders: Record<string, string>
  requestIdHeader: string | false
}

export function isCacheableRequest(method: string, outgoing: Headers, scope: CacheableScope = { varyHeaders: [], staticHeaders: {}, requestIdHeader: false }): boolean {
  if (method !== 'GET' || outgoing.has('authorization') || outgoing.has('cookie')) return false
  return [...outgoing].every(([name, value]) =>
    SHARED_HEADERS.has(name)
    || name === scope.requestIdHeader
    || scope.varyHeaders.includes(name)
    || scope.staticHeaders[name] === value,
  )
}

function variesBeyondKey(headers: Headers, varyHeaders: readonly string[], sent: Headers): boolean {
  return (headers.get('vary') ?? '')
    .split(',')
    .map(name => name.trim().toLowerCase())
    .filter(Boolean)
    .some(name => name === '*' || (name !== 'accept-encoding' && sent.has(name) && !varyHeaders.includes(name) && !KEYED_HEADERS.includes(name)))
}

export function parseCacheControl(value: string | null | undefined): Map<string, string | true> {
  const directives = new Map<string, string | true>()
  for (const part of (value ?? '').split(',')) {
    const [rawName, ...rest] = part.split('=')
    const name = rawName?.trim().toLowerCase()
    if (!name) continue
    directives.set(name, rest.length ? rest.join('=').trim().replace(/^"|"$/g, '') : true)
  }
  return directives
}

export function cacheTtl(status: number, headers: Headers, cache: Pick<ResolvedCache, 'maxAge'> & Partial<Pick<ResolvedCache, 'varyHeaders'>>, sent: Headers = new Headers()): number {
  if (status !== 200 || headers.has('set-cookie') || variesBeyondKey(headers, cache.varyHeaders ?? [], sent)) return 0
  const directives = parseCacheControl(headers.get('cache-control'))
  if (directives.has('no-store') || directives.has('private') || directives.has('no-cache')) return 0

  const upstreamAge = Number(directives.get('s-maxage') ?? directives.get('max-age'))
  return Number.isFinite(upstreamAge) ? Math.max(0, Math.min(cache.maxAge, upstreamAge)) : cache.maxAge
}

export async function createCacheKey(upstream: string, url: string, headers: Headers, varyHeaders: string[]): Promise<string> {
  const vary = [...varyHeaders, ...KEYED_HEADERS].map(name => `${name}=${headers.get(name) ?? ''}`).join('\n')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${url}\n${vary}`))
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `nuxt-bff:${upstream}:${hex}`
}

export function createCacheEntry(
  status: number,
  headers: [string, string][],
  body: Uint8Array,
  ttlSeconds: number,
  cache: Pick<ResolvedCache, 'staleMaxAge'>,
  now = Date.now(),
): CacheEntry {
  const expiresAt = now + ttlSeconds * 1000
  return {
    status,
    headers,
    body: Buffer.from(body).toString('base64'),
    expiresAt,
    staleUntil: expiresAt + cache.staleMaxAge * 1000,
  }
}

export function cacheEntryState(entry: CacheEntry, now = Date.now()): 'fresh' | 'stale' | 'expired' {
  if (now < entry.expiresAt) return 'fresh'
  return now < entry.staleUntil ? 'stale' : 'expired'
}

export function isCacheEntry(value: unknown): value is CacheEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<CacheEntry>
  return typeof entry.status === 'number' && Array.isArray(entry.headers) && typeof entry.body === 'string'
    && typeof entry.expiresAt === 'number' && typeof entry.staleUntil === 'number'
}
