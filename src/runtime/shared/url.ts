import type { ResolvedUpstream } from './types'

export function buildUpstreamUrl(
  upstream: Pick<ResolvedUpstream, 'baseURL' | 'prefix'>,
  encodedPath: string,
  search?: string,
): string {
  const base = upstream.baseURL.replace(/\/+$/, '')
  const query = search ? `?${search.replace(/^\?/, '')}` : ''
  return `${base}${upstream.prefix}${encodedPath}${query}`
}

export function rewriteLocation(
  location: string,
  upstream: Pick<ResolvedUpstream, 'baseURL' | 'prefix' | 'route'>,
  requestUrl: string,
): string | null {
  let target: URL
  try {
    target = new URL(location, requestUrl)
  }
  catch {
    return null
  }

  const base = new URL(upstream.baseURL)
  if (target.origin !== base.origin) return location

  const prefix = `${base.pathname.replace(/\/+$/, '')}${upstream.prefix}`
  if (prefix && target.pathname !== prefix && !target.pathname.startsWith(`${prefix}/`)) return null

  return `${upstream.route}${target.pathname.slice(prefix.length)}${target.search}${target.hash}`
}

export function isExternalUrl(url: string): boolean {
  return /^\s*(?:[a-z][a-z\d+.-]*:|[/\\]{2})/i.test(url)
}

export function withAppBase(appBase: string, path: string): string {
  return `${appBase.replace(/\/+$/, '')}${path}`
}
