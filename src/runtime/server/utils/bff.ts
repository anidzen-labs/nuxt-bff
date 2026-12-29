import { createError, type H3Event } from 'h3'
import type { ResolvedUpstream } from '../../shared/types'
import { fetchFromUpstream, type BffFetchOptions } from '../core/fetch'
import { proxyUpstreamRequest } from '../core/proxy'
import { useBffConfig, useBffRuntime } from '../nitro'

export { createBffError } from '../core/errors'
export type { BffFetchOptions } from '../core/fetch'

export function getBffUpstream(name?: string, event?: H3Event): ResolvedUpstream {
  const { upstreams } = useBffConfig(event)
  const names = Object.keys(upstreams)
  const key = name ?? (names.length === 1 ? names[0] : undefined)
  const upstream = key ? upstreams[key] : undefined
  if (!upstream) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal Server Error',
      message: name
        ? `[nuxt-bff] Unknown upstream "${name}". Configured: ${names.join(', ')}.`
        : `[nuxt-bff] Several upstreams are configured (${names.join(', ')}), pass \`upstream\`.`,
    })
  }
  return upstream
}

export function bffFetch<T = unknown>(event: H3Event, path: string, options: BffFetchOptions & { upstream?: string } = {}): Promise<T> {
  const { upstream, ...rest } = options
  return fetchFromUpstream<T>(event, getBffUpstream(upstream, event), path, rest, useBffRuntime(event))
}

export function proxyBffRequest(event: H3Event, options: { upstream?: string, path?: string } = {}): Promise<unknown> {
  return proxyUpstreamRequest(event, getBffUpstream(options.upstream, event), useBffRuntime(event), { path: options.path })
}

export function getBffRequestId(event: H3Event): string | undefined {
  return event.context.bff?.requestId
}
