import type { H3Event } from 'h3'
import { BffErrorCode } from '../../shared/errors'
import { DEFAULT_REQUEST_HEADERS } from '../../shared/headers'
import { decodePathSegments, encodePathSegments } from '../../shared/path'
import type { ResolvedUpstream } from '../../shared/types'
import type { BffRuntime } from './context'
import { createBffError } from './errors'
import {
  assertConfigured,
  ensureRequestId,
  prepareUpstreamRequest,
  reportError,
  sendToUpstream,
  shouldMask,
} from './request'

export type BffQueryValue = string | number | boolean | null | undefined
export type BffQuery = Record<string, BffQueryValue | BffQueryValue[]>

export interface BffFetchOptions {
  method?: string
  query?: BffQuery
  body?: unknown
  headers?: HeadersInit
  forward?: boolean
  responseType?: 'json' | 'text' | 'raw'
}

const FETCH_FORWARDED_HEADERS = ['accept-language', 'authorization', 'user-agent']

function fetchForwarded(upstream: ResolvedUpstream): string[] {
  return upstream.requestHeaders.filter(name => FETCH_FORWARDED_HEADERS.includes(name) || !DEFAULT_REQUEST_HEADERS.includes(name))
}

function buildSearch(pathSearch: string, query: BffQuery | undefined): string {
  const params = new URLSearchParams(pathSearch)
  for (const [key, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined && item !== null) params.append(key, String(item))
    }
  }
  return params.toString()
}

function isJsonBody(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return false
  if (body instanceof Uint8Array || body instanceof ArrayBuffer || body instanceof ReadableStream) return false
  if (body instanceof FormData || body instanceof URLSearchParams || body instanceof Blob) return false
  return true
}

async function readPayload(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  if (!/[/+]json\b/i.test(response.headers.get('content-type') ?? '')) return text
  try {
    return JSON.parse(text)
  }
  catch {
    return text
  }
}

export async function fetchFromUpstream<T = unknown>(
  event: H3Event,
  upstream: ResolvedUpstream,
  path: string,
  options: BffFetchOptions,
  runtime: BffRuntime,
): Promise<T> {
  const requestId = ensureRequestId(event, runtime.config)
  const method = (options.method ?? 'GET').toUpperCase()
  const common = { requestId, upstream: upstream.name, dev: runtime.dev }

  try {
    assertConfigured(upstream, runtime, requestId)

    const queryIndex = path.indexOf('?')
    const rawPath = queryIndex === -1 ? path : path.slice(0, queryIndex)
    let encodedPath: string
    try {
      encodedPath = rawPath.replace(/\/+/g, '') === '' ? '/' : encodePathSegments(decodePathSegments(rawPath), upstream.trailingSlash, rawPath)
    }
    catch (error) {
      throw createBffError({ ...common, statusCode: 400, code: BffErrorCode.InvalidPath, devMessage: error instanceof Error ? error.message : String(error) })
    }

    const forward = options.forward !== false
    const ctx = await prepareUpstreamRequest(event, forward ? upstream : { ...upstream, cookies: false, forwardClientIp: false }, runtime, {
      method,
      encodedPath,
      search: buildSearch(queryIndex === -1 ? '' : path.slice(queryIndex + 1), options.query),
      resource: undefined,
      requestId,
      forwardHeaders: forward ? fetchForwarded(upstream) : [],
    })

    let body: BodyInit | undefined
    if (options.body !== undefined && options.body !== null) {
      if (isJsonBody(options.body)) {
        body = JSON.stringify(options.body)
        ctx.headers.set('content-type', 'application/json')
      }
      else {
        body = options.body as BodyInit
      }
    }
    if (!ctx.headers.has('accept') && options.responseType !== 'raw') ctx.headers.set('accept', 'application/json')
    for (const [name, value] of new Headers(options.headers)) ctx.headers.set(name, value)

    const { response, duration } = await sendToUpstream(ctx, { body, replayable: !(body instanceof ReadableStream) }, runtime, undefined)

    await runtime.callHook('bff:response', {
      event,
      upstream,
      request: ctx,
      status: response.status,
      headers: new Headers(response.headers),
      cache: 'BYPASS',
      duration,
    })

    if (options.responseType === 'raw') return response as T

    if (response.status >= 300) {
      const redirect = response.status < 400
      const masked = redirect || (response.status >= 500 && shouldMask(upstream.maskServerErrors, runtime.dev))
      const payload = masked ? await response.body?.cancel().catch(() => {}) : await readPayload(response)
      throw createBffError({
        ...common,
        statusCode: redirect ? 502 : response.status,
        code: redirect ? BffErrorCode.UpstreamRedirect : BffErrorCode.UpstreamError,
        body: masked ? undefined : payload,
        devMessage: `${upstream.name} answered ${response.status} for ${method} ${encodedPath}`,
      })
    }

    if (response.status === 204 || method === 'HEAD') return null as T
    if (options.responseType === 'text') return await response.text() as T
    return await readPayload(response) as T
  }
  catch (error) {
    throw await reportError(event, upstream, requestId, error, runtime)
  }
}
