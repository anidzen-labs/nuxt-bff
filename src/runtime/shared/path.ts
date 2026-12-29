import type { ResolvedUpstream, TrailingSlash } from './types'

export class InvalidProxyPathError extends Error {}
export class DisallowedResourceError extends Error {}

export interface ParsedProxyPath {
  resource: string
  segments: string[]
  encodedPath: string
}

export function decodePathSegments(rawPath: string): string[] {
  let segments: string[]
  try {
    segments = rawPath.split('/').filter(Boolean).map(decodeURIComponent)
  }
  catch {
    throw new InvalidProxyPathError('Path contains invalid percent-encoding.')
  }

  if (segments.length === 0) throw new InvalidProxyPathError('Path is empty.')

  if (segments.some(segment => segment === '.' || segment === '..' || /[/\\]/.test(segment))) {
    throw new InvalidProxyPathError('Path contains a disallowed segment.')
  }

  return segments
}

export function encodePathSegments(segments: string[], trailingSlash: TrailingSlash, rawPath: string): string {
  const path = `/${segments.map(encodeURIComponent).join('/')}`
  const wantsSlash = trailingSlash === 'always' || (trailingSlash === 'preserve' && rawPath.endsWith('/'))
  return wantsSlash ? `${path}/` : path
}

export function parseProxyPath(
  rawPath: string,
  upstream: Pick<ResolvedUpstream, 'resources' | 'trailingSlash'>,
): ParsedProxyPath {
  const segments = decodePathSegments(rawPath)
  const resource = segments[0]!

  if (!Object.hasOwn(upstream.resources, resource)) {
    throw new DisallowedResourceError(`Resource "${resource}" is not allowed.`)
  }

  return {
    resource,
    segments,
    encodedPath: encodePathSegments(segments, upstream.trailingSlash, rawPath),
  }
}

export function allowedMethodsFor(upstream: Pick<ResolvedUpstream, 'resources' | 'methods'>, resource?: string): string[] {
  const own = resource ? upstream.resources[resource] : undefined
  const methods = own?.length ? own : upstream.methods
  return methods.includes('GET') && !methods.includes('HEAD') ? [...methods, 'HEAD'] : methods
}

export function findUpstreamByPath<T extends Pick<ResolvedUpstream, 'route'>>(upstreams: Record<string, T>, fullPath: string): T | undefined {
  const pathname = fullPath.split('?')[0]!
  let found: T | undefined
  for (const upstream of Object.values(upstreams)) {
    const matches = pathname === upstream.route || pathname.startsWith(`${upstream.route}/`)
    if (matches && (!found || upstream.route.length > found.route.length)) found = upstream
  }
  return found
}

export function splitRequestPath(fullPath: string, route: string): { rawPath: string, search: string } {
  const queryIndex = fullPath.indexOf('?')
  const pathname = queryIndex === -1 ? fullPath : fullPath.slice(0, queryIndex)
  const search = queryIndex === -1 ? '' : fullPath.slice(queryIndex + 1)
  const rawPath = pathname.startsWith(route) ? pathname.slice(route.length) : pathname
  return { rawPath, search }
}
