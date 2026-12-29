import { describe, expect, it } from 'vitest'
import { createBffError } from '../../src/runtime/server/core/errors'
import { BffErrorCode, getBffErrorCode, getBffErrorData, isBffError } from '../../src/runtime/shared/errors'

describe('createBffError', () => {
  it('sends a fixed public message outside dev, whatever the dev message says', () => {
    const error = createBffError({
      statusCode: 502,
      code: BffErrorCode.UpstreamUnreachable,
      requestId: 'r1',
      upstream: 'api',
      devMessage: 'api: GET /documents/: connect ECONNREFUSED 10.0.0.7:8000',
    })

    expect(error.statusCode).toBe(502)
    expect(error.statusMessage).toBe('Bad Gateway')
    expect(error.message).toBe('The API is unreachable.')
    expect(error.data).toEqual({ code: 'BFF_UPSTREAM_UNREACHABLE', requestId: 'r1', upstream: 'api' })
  })

  it('shows the dev message in dev', () => {
    const error = createBffError({ statusCode: 504, code: BffErrorCode.UpstreamTimeout, devMessage: 'api: no response within 15000 ms', dev: true })

    expect(error.message).toBe('api: no response within 15000 ms')
  })
})

describe('getBffErrorCode', () => {
  it('reads an H3Error on the server', () => {
    const error = createBffError({ statusCode: 404, code: BffErrorCode.ResourceNotAllowed })

    expect(getBffErrorCode(error)).toBe('BFF_RESOURCE_NOT_ALLOWED')
  })

  it('reads a FetchError or NuxtError on the client, where the h3 body sits in error.data', () => {
    const fetchError = { statusCode: 429, data: { statusCode: 429, message: 'Too many requests.', data: { code: 'BFF_RATE_LIMITED', requestId: 'r2' } } }

    expect(getBffErrorCode(fetchError)).toBe('BFF_RATE_LIMITED')
    expect(getBffErrorData(fetchError)?.requestId).toBe('r2')
  })

  it('ignores an upstream error body that happens to have a code field', () => {
    expect(getBffErrorCode({ data: { code: 'INVALID_EMAIL' } })).toBeUndefined()
    expect(getBffErrorCode(null)).toBeUndefined()
  })
})

describe('isBffError', () => {
  it('optionally narrows to one code', () => {
    const error = createBffError({ statusCode: 504, code: BffErrorCode.UpstreamTimeout })

    expect(isBffError(error)).toBe(true)
    expect(isBffError(error, BffErrorCode.UpstreamTimeout)).toBe(true)
    expect(isBffError(error, BffErrorCode.RateLimited)).toBe(false)
  })
})
