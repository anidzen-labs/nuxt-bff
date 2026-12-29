import { parseRetryAfter } from '../../shared/headers'
import { canRetryRequest, computeRetryDelay, sleep } from '../../shared/retry'
import type { ResolvedRetry } from '../../shared/types'

export class UpstreamTimeoutError extends Error {
  override name = 'UpstreamTimeoutError'
}

export class UpstreamNetworkError extends Error {
  override name = 'UpstreamNetworkError'
}

export class ClientAbortedError extends Error {
  override name = 'ClientAbortedError'
}

export interface UpstreamFetchInput {
  url: string
  method: string
  headers: Headers
  body?: BodyInit
  replayable: boolean
}

export interface UpstreamFetchOptions {
  timeout: number
  retry: ResolvedRetry
  signal?: AbortSignal
  fetch: typeof fetch
  onRetry?: (attempt: number, reason: string) => void
}

export interface UpstreamFetchResult {
  response: Response
  attempts: number
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError'
}

export async function fetchUpstream(input: UpstreamFetchInput, options: UpstreamFetchOptions): Promise<UpstreamFetchResult> {
  const retryable = canRetryRequest(input.method, input.replayable, options.retry)
  const maxAttempts = retryable ? options.retry.attempts + 1 : 1

  for (let attempt = 1; ; attempt++) {
    const headersDue = new AbortController()
    const timer = setTimeout(() => headersDue.abort(new DOMException('The upstream sent no headers in time.', 'TimeoutError')), options.timeout)
    const timeoutSignal = headersDue.signal
    const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal
    const isLast = attempt >= maxAttempts

    let response: Response
    try {
      response = await options.fetch(input.url, {
        method: input.method,
        headers: input.headers,
        body: input.body,
        redirect: 'manual',
        signal,
        ...(input.body instanceof ReadableStream ? { duplex: 'half' } : {}),
      } as RequestInit)
    }
    catch (error) {
      clearTimeout(timer)
      if (options.signal?.aborted) throw new ClientAbortedError('The client closed the connection.', { cause: error })

      const timedOut = isTimeout(error) || timeoutSignal.aborted
      const failure = timedOut
        ? new UpstreamTimeoutError(`No response within ${options.timeout} ms.`, { cause: error })
        : new UpstreamNetworkError(error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : String(error), { cause: error })

      if (isLast || (timedOut && !options.retry.onTimeout)) throw failure
      options.onRetry?.(attempt, failure.message)
      await sleep(computeRetryDelay(attempt, options.retry), options.signal).catch(() => {
        throw new ClientAbortedError('The client closed the connection.')
      })
      continue
    }

    clearTimeout(timer)

    if (isLast || !options.retry.statusCodes.includes(response.status)) {
      return { response, attempts: attempt }
    }

    const retryAfter = parseRetryAfter(response.headers.get('retry-after'))
    await response.body?.cancel().catch(() => {})
    options.onRetry?.(attempt, `status ${response.status}`)
    await sleep(computeRetryDelay(attempt, options.retry, retryAfter), options.signal).catch(() => {
      throw new ClientAbortedError('The client closed the connection.')
    })
  }
}
