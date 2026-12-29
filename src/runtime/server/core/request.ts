import {
  getRequestHeader,
  getRequestHeaders,
  getRequestHost,
  getRequestIP,
  getRequestProtocol,
  setResponseHeader,
  setResponseHeaders,
  type H3Error,
  type H3Event,
} from 'h3'
import { BffErrorCode } from '../../shared/errors'
import {
  BLOCKED_REQUEST_HEADERS,
  buildForwardedFor,
  clientAddress,
  filterCookieHeader,
  pickHeaders,
  resolveRequestId,
} from '../../shared/headers'
import { buildUpstreamUrl } from '../../shared/url'
import type { MaskMode, ResolvedBffConfig, ResolvedUpstream } from '../../shared/types'
import type { BffRequestContext, BffRuntime } from './context'
import { createBffError, toH3Error } from './errors'
import type { ProxyBody } from './body'
import { ClientAbortedError, fetchUpstream, UpstreamNetworkError, UpstreamTimeoutError } from './upstream-fetch'

declare module 'h3' {
  interface H3EventContext {
    bff?: { requestId?: string }
  }
}

export function ensureRequestId(event: H3Event, config: Pick<ResolvedBffConfig, 'requestIdHeader'>): string | undefined {
  if (!config.requestIdHeader) return undefined
  event.context.bff ??= {}
  if (!event.context.bff.requestId) {
    event.context.bff.requestId = resolveRequestId(getRequestHeader(event, config.requestIdHeader))
    setResponseHeader(event, config.requestIdHeader, event.context.bff.requestId)
  }
  return event.context.bff.requestId
}

export function enforceRateLimit(event: H3Event, upstream: ResolvedUpstream, runtime: BffRuntime, requestId: string | undefined): void {
  const limiter = runtime.getRateLimiter(upstream)
  if (!limiter) return

  const ip = clientAddress(getRequestHeader(event, 'x-forwarded-for'), getRequestIP(event), runtime.config.trustProxy) ?? 'unknown'
  const result = limiter.hit(`${upstream.name}:${ip}`)
  const resetSeconds = Math.max(0, Math.ceil((result.resetAt - runtime.now()) / 1000))

  setResponseHeaders(event, {
    'ratelimit-limit': String(result.limit),
    'ratelimit-remaining': String(result.remaining),
    'ratelimit-reset': String(resetSeconds),
  })

  if (!result.allowed) {
    setResponseHeader(event, 'retry-after', resetSeconds)
    throw createBffError({ statusCode: 429, code: BffErrorCode.RateLimited, requestId, upstream: upstream.name, dev: runtime.dev })
  }
}

export interface PrepareRequestOptions {
  method: string
  encodedPath: string
  search: string
  resource: string | undefined
  requestId: string | undefined
  forwardHeaders?: readonly string[]
}

export async function prepareUpstreamRequest(
  event: H3Event,
  upstream: ResolvedUpstream,
  runtime: BffRuntime,
  options: PrepareRequestOptions,
): Promise<BffRequestContext> {
  const { config } = runtime
  const headers = pickHeaders(getRequestHeaders(event), options.forwardHeaders ?? upstream.requestHeaders, BLOCKED_REQUEST_HEADERS)

  const cookie = filterCookieHeader(getRequestHeader(event, 'cookie'), upstream.cookies)
  if (cookie) headers.set('cookie', cookie)

  if (upstream.forwardClientIp) {
    const forwardedFor = buildForwardedFor(getRequestHeader(event, 'x-forwarded-for'), getRequestIP(event), config.trustProxy)
    if (forwardedFor) headers.set('x-forwarded-for', forwardedFor)
    headers.set('x-forwarded-proto', getRequestProtocol(event, { xForwardedProto: !!config.trustProxy }))
    headers.set('x-forwarded-host', getRequestHost(event, { xForwardedHost: !!config.trustProxy }))
  }

  for (const [name, value] of Object.entries(upstream.headers)) {
    if (value) headers.set(name, value)
  }

  if (options.requestId && config.requestIdHeader) headers.set(config.requestIdHeader, options.requestId)

  const ctx: BffRequestContext = {
    event,
    upstream,
    requestId: options.requestId,
    method: options.method,
    url: buildUpstreamUrl(upstream, options.encodedPath, options.search),
    headers,
    resource: options.resource,
  }
  await runtime.callHook('bff:request', ctx)
  return ctx
}

export function clientDisconnectSignal(event: H3Event): AbortSignal | undefined {
  const res = event.node?.res
  if (!res || typeof res.once !== 'function') return undefined
  const controller = new AbortController()
  res.once('close', () => {
    if (!res.writableFinished) controller.abort()
  })
  return controller.signal
}

export function pathForLogs(url: string): string {
  try {
    return new URL(url).pathname
  }
  catch {
    return url.split('?')[0]!
  }
}

export async function sendToUpstream(
  ctx: BffRequestContext,
  body: ProxyBody,
  runtime: BffRuntime,
  signal: AbortSignal | undefined = clientDisconnectSignal(ctx.event),
): Promise<{ response: Response, duration: number }> {
  const { upstream } = ctx
  const started = runtime.now()
  try {
    const { response } = await fetchUpstream(
      { url: ctx.url, method: ctx.method, headers: ctx.headers, body: body.body, replayable: body.replayable },
      {
        timeout: upstream.timeout,
        retry: upstream.retry,
        signal,
        fetch: runtime.fetch,
        onRetry: (attempt, reason) => runtime.logger.warn(`${upstream.name}: retry ${attempt} for ${ctx.method} ${pathForLogs(ctx.url)} after ${reason}`),
      },
    )
    return { response, duration: runtime.now() - started }
  }
  catch (error) {
    const common = { requestId: ctx.requestId, upstream: upstream.name, dev: runtime.dev, cause: error }
    const detail = `${upstream.name}: ${ctx.method} ${pathForLogs(ctx.url)}: ${error instanceof Error ? error.message : String(error)}`
    if (error instanceof ClientAbortedError) {
      throw createBffError({ ...common, statusCode: 499, code: BffErrorCode.ClientClosed, devMessage: detail })
    }
    if (error instanceof UpstreamTimeoutError) {
      throw createBffError({ ...common, statusCode: 504, code: BffErrorCode.UpstreamTimeout, devMessage: detail })
    }
    if (error instanceof UpstreamNetworkError) {
      throw createBffError({ ...common, statusCode: 502, code: BffErrorCode.UpstreamUnreachable, devMessage: detail })
    }
    throw error
  }
}

export function shouldMask(mode: MaskMode, dev: boolean): boolean {
  return mode === 'always' || (mode === 'production' && !dev)
}

export function assertConfigured(upstream: ResolvedUpstream, runtime: BffRuntime, requestId: string | undefined): void {
  if (upstream.baseURL) return
  throw createBffError({
    statusCode: 500,
    code: BffErrorCode.NotConfigured,
    requestId,
    upstream: upstream.name,
    dev: runtime.dev,
    devMessage: `upstreams.${upstream.name}.baseURL is empty. Set it in nuxt.config or through the NUXT_BFF_UPSTREAMS_* env variable.`,
  })
}

export async function reportError(
  event: H3Event,
  upstream: ResolvedUpstream | undefined,
  requestId: string | undefined,
  error: unknown,
  runtime: BffRuntime,
): Promise<H3Error> {
  const h3Error = toH3Error(error, { requestId, upstream: upstream?.name, dev: runtime.dev })

  try {
    await runtime.callHook('bff:error', { event, upstream, requestId, error: h3Error })
  }
  catch (hookError) {
    runtime.logger.error('A `bff:error` hook threw', hookError)
  }

  const line = `${event.method} ${event.path.split('?')[0]} -> ${h3Error.statusCode}${upstream ? ` (${upstream.name})` : ''}${requestId ? ` [${requestId}]` : ''}`
  if (h3Error.statusCode >= 500 && h3Error.statusCode !== 499) {
    runtime.logger.error(line, h3Error.cause ?? h3Error.message)
  }
  else {
    runtime.logger.debug(line)
  }
  return h3Error
}

export function runInBackground(event: H3Event, task: Promise<unknown>, runtime: BffRuntime): void {
  const guarded = task.catch(error => runtime.logger.error('Background task failed', error))
  const withWaitUntil = event as H3Event & { waitUntil?: (promise: Promise<unknown>) => void }
  withWaitUntil.waitUntil?.(guarded)
}
