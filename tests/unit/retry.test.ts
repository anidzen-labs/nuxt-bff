import { describe, expect, it } from 'vitest'
import { canRetryRequest, computeRetryDelay, sleep } from '../../src/runtime/shared/retry'
import type { ResolvedRetry } from '../../src/runtime/shared/types'

const retry: ResolvedRetry = { attempts: 2, delay: 100, maxDelay: 1000, methods: ['GET', 'HEAD'], statusCodes: [503], onTimeout: false }

describe('canRetryRequest', () => {
  it('retries an idempotent method with a replayable body', () => {
    expect(canRetryRequest('GET', true, retry)).toBe(true)
  })

  it('never retries a method outside the list, e.g. a POST that may have created something', () => {
    expect(canRetryRequest('POST', true, retry)).toBe(false)
  })

  it('never retries a streamed body, which cannot be read twice', () => {
    expect(canRetryRequest('GET', false, retry)).toBe(false)
  })

  it('never retries with zero attempts', () => {
    expect(canRetryRequest('GET', true, { ...retry, attempts: 0 })).toBe(false)
  })
})

describe('computeRetryDelay', () => {
  it('doubles the delay per attempt and caps it', () => {
    expect([1, 2, 3, 4, 5].map(attempt => computeRetryDelay(attempt, retry))).toEqual([100, 200, 400, 800, 1000])
  })

  it('prefers Retry-After but still caps it', () => {
    expect(computeRetryDelay(1, retry, 500)).toBe(500)
    expect(computeRetryDelay(1, retry, 3_600_000)).toBe(1000)
  })
})

describe('sleep', () => {
  it('rejects with the abort reason as soon as the signal aborts', async () => {
    const controller = new AbortController()
    const pending = sleep(10_000, controller.signal)

    controller.abort(new Error('client gone'))

    await expect(pending).rejects.toThrow('client gone')
  })
})
