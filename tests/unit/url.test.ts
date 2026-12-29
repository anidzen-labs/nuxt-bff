import { describe, expect, it } from 'vitest'
import { buildUpstreamUrl, rewriteLocation } from '../../src/runtime/shared/url'

describe('buildUpstreamUrl', () => {
  it('joins base, prefix, path and query', () => {
    expect(buildUpstreamUrl({ baseURL: 'http://localhost:8000', prefix: '/api/v1/cabinet' }, '/packages/', 'page=2'))
      .toBe('http://localhost:8000/api/v1/cabinet/packages/?page=2')
  })

  it('does not double the slash when baseURL ends with one', () => {
    expect(buildUpstreamUrl({ baseURL: 'http://localhost:8000/', prefix: '' }, '/documents/'))
      .toBe('http://localhost:8000/documents/')
  })

  it('omits an empty query string entirely', () => {
    expect(buildUpstreamUrl({ baseURL: 'http://a.test', prefix: '' }, '/x', '')).toBe('http://a.test/x')
  })
})

describe('rewriteLocation', () => {
  const upstream = { baseURL: 'http://api.internal:8000', prefix: '/api/v1', route: '/api' }
  const requestUrl = 'http://api.internal:8000/api/v1/orders/'

  it('maps an absolute upstream URL inside the prefix back onto the route', () => {
    expect(rewriteLocation('http://api.internal:8000/api/v1/orders/42/?tab=items', upstream, requestUrl))
      .toBe('/api/orders/42/?tab=items')
  })

  it('resolves a relative location against the upstream request first', () => {
    expect(rewriteLocation('42/', upstream, requestUrl)).toBe('/api/orders/42/')
  })

  it('refuses a same-origin location outside the prefix', () => {
    expect(rewriteLocation('/admin/login/', upstream, requestUrl)).toBeNull()
  })

  it('does not treat a longer sibling path as inside the prefix', () => {
    expect(rewriteLocation('/api/v10/orders/', upstream, requestUrl)).toBeNull()
  })

  it('leaves a location on another origin unchanged', () => {
    expect(rewriteLocation('https://bucket.s3.amazonaws.com/file.pdf?X-Amz-Signature=1', upstream, requestUrl))
      .toBe('https://bucket.s3.amazonaws.com/file.pdf?X-Amz-Signature=1')
  })
})
