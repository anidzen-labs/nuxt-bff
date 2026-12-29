import type { ResolvedRetry } from './types'

export function canRetryRequest(method: string, replayableBody: boolean, retry: ResolvedRetry): boolean {
  return retry.attempts > 0 && replayableBody && retry.methods.includes(method)
}

export function computeRetryDelay(attempt: number, retry: Pick<ResolvedRetry, 'delay' | 'maxDelay'>, retryAfterMs?: number): number {
  const exponential = retry.delay * 2 ** Math.max(0, attempt - 1)
  return Math.min(retry.maxDelay, retryAfterMs ?? exponential)
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
