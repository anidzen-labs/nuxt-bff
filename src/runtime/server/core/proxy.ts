import {
  appendResponseHeader,
  send,
  sendNoContent,
  sendStream,
  setResponseHeader,
  setResponseStatus,
  type H3Event,
} from 'h3'
import {
  cacheEntryState,
  cacheTtl,
  createCacheEntry,
  createCacheKey,
  isCacheableRequest,
  isCacheEntry,
  type CacheState,
} from '../../shared/cache'
import { BffErrorCode } from '../../shared/errors'
import { BLOCKED_RESPONSE_HEADERS, pickHeaders } from '../../shared/headers'
import {
  allowedMethodsFor,
  decodePathSegments,
  DisallowedResourceError,
  encodePathSegments,
  InvalidProxyPathError,
  parseProxyPath,
  splitRequestPath,
} from '../../shared/path'
import { rewriteLocation } from '../../shared/url'
import type { ResolvedCache, ResolvedUpstream } from '../../shared/types'
import { BodyTooLargeError, readProxyBody, readUpTo } from './body'
import type { BffRequestContext, BffRuntime, BffStorage } from './context'
import { createBffError } from './errors'
import {
  assertConfigured,
  enforceRateLimit,
  ensureRequestId,
  prepareUpstreamRequest,
  reportError,
  runInBackground,
  sendToUpstream,
  shouldMask,
} from './request'

export interface ProxyOptions {
  path?: string
}

interface ResolvedTarget {
  encodedPath: string
  search: string
  resource: string | undefined
}

function resolveTarget(event: H3Event, upstream: ResolvedUpstream, options: ProxyOptions, runtime: BffRuntime, requestId: string | undefined): ResolvedTarget {
  const common = { requestId, upstream: upstream.name, dev: runtime.dev }
  try {
    if (options.path !== undefined) {
      const queryIndex = options.path.indexOf('?')
      const rawPath = queryIndex === -1 ? options.path : options.path.slice(0, queryIndex)
      const search = queryIndex === -1 ? splitRequestPath(event.path, '').search : options.path.slice(queryIndex + 1)
      return { encodedPath: encodePathSegments(decodePathSegments(rawPath), upstream.trailingSlash, rawPath), search, resource: undefined }
    }
    const { rawPath, search } = splitRequestPath(event.path, upstream.route)
    const parsed = parseProxyPath(rawPath, upstream)
    return { encodedPath: parsed.encodedPath, search, resource: parsed.resource }
  }
  catch (error) {
    if (error instanceof DisallowedResourceError) {
      throw createBffError({ ...common, statusCode: 404, code: BffErrorCode.ResourceNotAllowed, devMessage: error.message })
    }
    if (error instanceof InvalidProxyPathError) {
      throw createBffError({ ...common, statusCode: 400, code: BffErrorCode.InvalidPath, devMessage: error.message })
    }
    throw error
  }
}

export async function proxyUpstreamRequest(event: H3Event, upstream: ResolvedUpstream, runtime: BffRuntime, options: ProxyOptions = {}): Promise<unknown> {
  const requestId = ensureRequestId(event, runtime.config)
  try {
    assertConfigured(upstream, runtime, requestId)
    enforceRateLimit(event, upstream, runtime, requestId)

    const target = resolveTarget(event, upstream, options, runtime, requestId)
    const allowed = allowedMethodsFor(upstream, target.resource)
    if (!allowed.includes(event.method)) {
      setResponseHeader(event, 'allow', allowed.join(', '))
      throw createBffError({ statusCode: 405, code: BffErrorCode.MethodNotAllowed, requestId, upstream: upstream.name, dev: runtime.dev })
    }

    let body
    try {
      body = await readProxyBody(event, upstream.maxBodySize)
    }
    catch (error) {
      if (!(error instanceof BodyTooLargeError)) throw error
      throw createBffError({ statusCode: 413, code: BffErrorCode.BodyTooLarge, requestId, upstream: upstream.name, dev: runtime.dev, devMessage: error.message })
    }

    const ctx = await prepareUpstreamRequest(event, upstream, runtime, { method: event.method, requestId, ...target })

    const scope = upstream.cache ? { varyHeaders: upstream.cache.varyHeaders, staticHeaders: upstream.headers, requestIdHeader: runtime.config.requestIdHeader } : undefined
    const cache = upstream.cache && scope && isCacheableRequest(ctx.method, ctx.headers, scope) ? upstream.cache : false
    const storage = cache ? runtime.getStorage(cache.storage) : undefined
    const cacheKey = cache && storage ? await createCacheKey(upstream.name, ctx.url, ctx.headers, cache.varyHeaders) : undefined

    if (cache && storage && cacheKey) {
      const entry = await storage.getItem(cacheKey).catch((error) => {
        runtime.logger.error(`${upstream.name}: cache read failed`, error)
        return null
      })
      if (isCacheEntry(entry)) {
        const state = cacheEntryState(entry, runtime.now())
        if (state !== 'expired') {
          if (state === 'stale') runInBackground(event, refreshCache(ctx, runtime, cache, storage, cacheKey), runtime)
          return await respond(ctx, runtime, {
            status: entry.status,
            headers: new Headers(entry.headers),
            setCookies: [],
            payload: Buffer.from(entry.body, 'base64'),
            cache: state === 'fresh' ? 'HIT' : 'STALE',
            duration: 0,
          })
        }
      }
    }

    const { response, duration } = await sendToUpstream(ctx, body, runtime)
    return await respondFromUpstream(ctx, runtime, response, duration, cache && storage && cacheKey ? { cache, storage, cacheKey } : undefined)
  }
  catch (error) {
    throw await reportError(event, upstream, requestId, error, runtime)
  }
}

interface CacheTarget {
  cache: ResolvedCache
  storage: BffStorage
  cacheKey: string
}

async function refreshCache(ctx: BffRequestContext, runtime: BffRuntime, cache: ResolvedCache, storage: BffStorage, cacheKey: string): Promise<void> {
  const { response } = await sendToUpstream(ctx, { body: undefined, replayable: true }, runtime, undefined)
  const headers = pickHeaders(response.headers, ctx.upstream.responseHeaders, BLOCKED_RESPONSE_HEADERS)
  const ttl = isEndless(response) ? 0 : cacheTtl(response.status, response.headers, cache, ctx.headers)
  if (!ttl) {
    await response.body?.cancel()
    return
  }
  const read = await readUpTo(response.body, cache.maxEntrySize)
  if (read.bytes) {
    await storage.setItem(cacheKey, createCacheEntry(response.status, [...headers.entries()], read.bytes, ttl, cache, runtime.now()))
  }
  else {
    await read.stream.cancel()
  }
}

function isEndless(response: Response): boolean {
  return /^text\/event-stream\b/i.test(response.headers.get('content-type') ?? '')
}

async function respondFromUpstream(
  ctx: BffRequestContext,
  runtime: BffRuntime,
  response: Response,
  duration: number,
  cacheTarget: CacheTarget | undefined,
): Promise<unknown> {
  const { upstream } = ctx
  const common = { requestId: ctx.requestId, upstream: upstream.name, dev: runtime.dev }

  if (response.status >= 500 && shouldMask(upstream.maskServerErrors, runtime.dev)) {
    await response.body?.cancel().catch(() => {})
    const retryAfter = response.headers.get('retry-after')
    if (retryAfter) setResponseHeader(ctx.event, 'retry-after' as string, retryAfter)
    throw createBffError({ ...common, statusCode: response.status, code: BffErrorCode.UpstreamError, devMessage: `${upstream.name} answered ${response.status}` })
  }

  const headers = pickHeaders(response.headers, upstream.responseHeaders, BLOCKED_RESPONSE_HEADERS)

  const location = response.headers.get('location')
  if (location) {
    const rewritten = rewriteLocation(location, upstream, ctx.url)
    if (rewritten !== null) {
      headers.set('location', rewritten)
    }
    else if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {})
      throw createBffError({ ...common, statusCode: 502, code: BffErrorCode.UpstreamRedirect, devMessage: `${upstream.name} redirected to ${location}` })
    }
  }

  const setCookies = upstream.setCookie ? response.headers.getSetCookie() : []

  let payload: ReadableStream<Uint8Array> | Uint8Array | null = response.body
  let cache: CacheState = upstream.cache ? 'BYPASS' : 'MISS'

  if (cacheTarget) {
    cache = 'MISS'
    const ttl = cacheTtl(response.status, response.headers, cacheTarget.cache, ctx.headers)
    const declared = Number(response.headers.get('content-length'))
    if (ttl > 0 && !isEndless(response) && !(declared > cacheTarget.cache.maxEntrySize) && ctx.method === 'GET') {
      const read = await readUpTo(response.body, cacheTarget.cache.maxEntrySize)
      payload = read.bytes ?? read.stream
      if (read.bytes) {
        const entry = createCacheEntry(response.status, [...headers.entries()], read.bytes, ttl, cacheTarget.cache, runtime.now())
        await cacheTarget.storage.setItem(cacheTarget.cacheKey, entry).catch((error) => {
          runtime.logger.error(`${upstream.name}: cache write failed`, error)
        })
      }
    }
  }

  return respond(ctx, runtime, { status: response.status, statusText: response.statusText, headers, setCookies, payload, cache, duration })
}

interface Outgoing {
  status: number
  statusText?: string
  headers: Headers
  setCookies: string[]
  payload: ReadableStream<Uint8Array> | Uint8Array | null
  cache: CacheState
  duration: number
}

async function respond(ctx: BffRequestContext, runtime: BffRuntime, outgoing: Outgoing): Promise<unknown> {
  const { event, upstream } = ctx
  const responseCtx = {
    event,
    upstream,
    request: ctx,
    status: outgoing.status,
    headers: outgoing.headers,
    cache: outgoing.cache,
    duration: outgoing.duration,
  }
  await runtime.callHook('bff:response', responseCtx)

  setResponseStatus(event, responseCtx.status, outgoing.statusText)
  for (const [name, value] of responseCtx.headers) setResponseHeader(event, name, value)
  for (const cookie of outgoing.setCookies) appendResponseHeader(event, 'set-cookie', cookie)
  if (upstream.cache) setResponseHeader(event, 'x-bff-cache', responseCtx.cache)
  if (runtime.config.serverTiming) appendResponseHeader(event, 'server-timing', `upstream;desc="${upstream.name}";dur=${responseCtx.duration}`)

  runtime.logger.debug(`${ctx.method} ${event.path.split('?')[0]} -> ${responseCtx.status} (${upstream.name}, ${responseCtx.duration} ms${upstream.cache ? `, cache ${responseCtx.cache}` : ''})`)

  const { payload } = outgoing
  const bodyless = ctx.method === 'HEAD' || responseCtx.status === 204 || responseCtx.status === 304 || payload === null
  if (bodyless) {
    if (payload instanceof ReadableStream) await payload.cancel().catch(() => {})
    return sendNoContent(event, responseCtx.status)
  }
  if (payload instanceof Uint8Array) return send(event, payload)
  return sendStream(event, payload)
}
