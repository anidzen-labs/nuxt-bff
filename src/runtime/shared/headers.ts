export const HOP_BY_HOP_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

export const BLOCKED_REQUEST_HEADERS: ReadonlySet<string> = new Set([
  ...HOP_BY_HOP_HEADERS,
  'host',
  'content-length',
  'accept-encoding',
  'expect',
  'cookie',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
])

export const BLOCKED_RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  ...HOP_BY_HOP_HEADERS,
  'content-encoding',
  'content-length',
  'set-cookie',
  'location',
])

export const DEFAULT_REQUEST_HEADERS: readonly string[] = [
  'accept',
  'accept-language',
  'authorization',
  'content-type',
  'content-language',
  'if-match',
  'if-none-match',
  'if-modified-since',
  'if-unmodified-since',
  'range',
  'user-agent',
]

export const DEFAULT_RESPONSE_HEADERS: readonly string[] = [
  'accept-ranges',
  'cache-control',
  'content-disposition',
  'content-language',
  'content-range',
  'content-type',
  'etag',
  'expires',
  'last-modified',
  'link',
  'retry-after',
  'vary',
  'www-authenticate',
]

export type HeaderSource = Headers | Record<string, string | string[] | undefined>

function entriesOf(source: HeaderSource): [string, string][] {
  if (source instanceof Headers) return [...source.entries()]
  return Object.entries(source)
    .filter((entry): entry is [string, string | string[]] => entry[1] !== undefined)
    .map(([name, value]) => [name.toLowerCase(), Array.isArray(value) ? value.join(', ') : value])
}

export function connectionTokens(source: HeaderSource): Set<string> {
  const connection = entriesOf(source).find(([name]) => name === 'connection')?.[1]
  return new Set((connection ?? '').split(',').map(token => token.trim().toLowerCase()).filter(Boolean))
}

export function pickHeaders(source: HeaderSource, allow: Iterable<string>, blocked: ReadonlySet<string>): Headers {
  const allowed = new Set([...allow].map(name => name.toLowerCase()))
  const perMessage = connectionTokens(source)
  const headers = new Headers()
  for (const [name, value] of entriesOf(source)) {
    if (!allowed.has(name) || blocked.has(name) || perMessage.has(name)) continue
    headers.set(name, value)
  }
  return headers
}

export function filterCookieHeader(cookieHeader: string | undefined, allow: boolean | string[]): string | undefined {
  if (!cookieHeader || allow === false) return undefined
  if (allow === true) return cookieHeader
  const names = new Set(allow)
  const kept = cookieHeader
    .split(';')
    .map(pair => pair.trim())
    .filter(pair => names.has(pair.slice(0, pair.indexOf('=') === -1 ? pair.length : pair.indexOf('=')).trim()))
  return kept.length ? kept.join('; ') : undefined
}

export function buildForwardedFor(incoming: string | undefined, clientIp: string | undefined, trustProxy: boolean | number): string | undefined {
  const chain = trustProxy && incoming
    ? incoming.split(',').map(ip => ip.trim()).filter(Boolean)
    : []
  if (clientIp && chain.at(-1) !== clientIp) chain.push(clientIp)
  return chain.length ? chain.join(', ') : undefined
}

export function clientAddress(forwardedFor: string | undefined, peer: string | undefined, trustProxy: boolean | number): string | undefined {
  const hops = trustProxy === true ? 1 : Number(trustProxy)
  if (!hops) return peer
  const chain = (forwardedFor ?? '').split(',').map(ip => ip.trim()).filter(Boolean)
  return chain.at(-hops) ?? chain[0] ?? peer
}

export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  return Number.isNaN(date) ? undefined : Math.max(0, date - now)
}

const REQUEST_ID_PATTERN = /^[\w.:-]{1,128}$/

export function resolveRequestId(incoming: string | undefined | null): string {
  return incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID()
}
