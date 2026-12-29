import { afterEach, describe, expect, it } from 'vitest'
import { fetchFromUpstream } from '../../src/runtime/server/core/fetch'
import { checkUpstreamHealth } from '../../src/runtime/server/core/health'
import { createTestRuntime, startBff } from '../helpers/bff'
import { json, startUpstream, unusedUrl } from '../helpers/servers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

describe('fetchFromUpstream', () => {
  async function setup(handler: Parameters<typeof startUpstream>[0]) {
    const backend = await startUpstream(handler)
    const runtime = createTestRuntime({
      upstreams: { api: { baseURL: backend.url, prefix: '/v1', resources: ['unused'], headers: { 'x-api-key': 'k' } } },
    })
    cleanups.push(backend.close)
    return { backend, runtime, upstream: runtime.config.upstreams.api! }
  }

  it('combines several upstream calls in one route with shared request id and forwarded auth', async () => {
    const { backend, runtime, upstream } = await setup((req, res) => {
      json(res, 200, req.url!.startsWith('/v1/users') ? { name: 'Ani' } : { amount: 10 })
    })
    const bff = await startBff(runtime, {
      '/api/dashboard': async (event) => {
        const [user, balance] = await Promise.all([
          fetchFromUpstream(event, upstream, '/users/me/', {}, runtime),
          fetchFromUpstream(event, upstream, '/balance/', { query: { currency: 'AMD', tags: ['a', 'b'], skip: undefined } }, runtime),
        ])
        return { user, balance }
      },
    })
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/dashboard`, { headers: { 'authorization': 'Bearer t', 'x-request-id': 'dash-1', 'range': 'bytes=0-10' } })

    expect(await response.json()).toEqual({ user: { name: 'Ani' }, balance: { amount: 10 } })
    const balanceCall = backend.requests.find(req => req.url.startsWith('/v1/balance'))!
    expect(balanceCall.url).toBe('/v1/balance/?currency=AMD&tags=a&tags=b')
    expect(backend.requests.map(req => req.headers.authorization)).toEqual(['Bearer t', 'Bearer t'])
    expect(backend.requests.map(req => req.headers['x-request-id'])).toEqual(['dash-1', 'dash-1'])
    expect(balanceCall.headers['x-api-key']).toBe('k')
    // `range` belonged to the page request, not to these calls.
    expect(balanceCall.headers.range).toBeUndefined()
  })

  it('forwards the headers the app named for its upstream, such as client hints, and no other header of the page', async () => {
    const backend = await startUpstream((_req, res) => json(res, 200, {}))
    cleanups.push(backend.close)
    const runtime = createTestRuntime({
      upstreams: { api: { baseURL: backend.url, resources: ['unused'], forwardHeaders: ['sec-ch-ua-platform'] } },
    })
    const upstream = runtime.config.upstreams.api!
    const bff = await startBff(runtime, { '/api/login': event => fetchFromUpstream(event, upstream, '/login', { method: 'post' }, runtime) })
    cleanups.push(bff.close)

    await fetch(`${bff.url}/api/login`, { method: 'POST', headers: { 'sec-ch-ua-platform': '"Windows"', 'sec-ch-ua-mobile': '?0', 'user-agent': 'Chrome', 'if-match': '"v1"' } })

    const call = backend.requests[0]!
    expect(call.headers['sec-ch-ua-platform']).toBe('"Windows"')
    expect(call.headers['user-agent']).toBe('Chrome')
    expect(call.headers['sec-ch-ua-mobile']).toBeUndefined()
    expect(call.headers['if-match']).toBeUndefined()
  })

  it('sends plain objects as JSON', async () => {
    const { backend, runtime, upstream } = await setup((_req, res) => json(res, 201, { id: 7 }))
    const bff = await startBff(runtime, {
      '/api/create': event => fetchFromUpstream(event, upstream, '/orders/', { method: 'post', body: { sku: 'A1', qty: 2 } }, runtime),
    })
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/create`, { method: 'POST' })

    expect(await response.json()).toEqual({ id: 7 })
    expect(backend.requests[0]!.method).toBe('POST')
    expect(backend.requests[0]!.headers['content-type']).toBe('application/json')
    expect(JSON.parse(backend.requests[0]!.body.toString())).toEqual({ sku: 'A1', qty: 2 })
  })

  it('throws an error that carries the upstream 4xx status and body', async () => {
    const { runtime, upstream } = await setup((_req, res) => json(res, 409, { detail: 'already paid' }))
    const bff = await startBff(runtime, {
      '/api/pay': event => fetchFromUpstream(event, upstream, '/payments/', { method: 'POST', body: {} }, runtime),
    })
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/pay`, { method: 'POST' })
    const body = await response.json() as { data: { code: string, body: unknown } }

    expect(response.status).toBe(409)
    expect(body.data).toMatchObject({ code: 'BFF_UPSTREAM_ERROR', body: { detail: 'already paid' } })
  })

  it('rejects a path with an encoded traversal', async () => {
    const { backend, runtime, upstream } = await setup((_req, res) => json(res, 200, {}))
    const bff = await startBff(runtime, {
      '/api/doc': event => fetchFromUpstream(event, upstream, '/documents/%2e%2e/admin/', {}, runtime),
    })
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/doc`)

    expect(response.status).toBe(400)
    expect(backend.requests).toHaveLength(0)
  })
})

describe('checkUpstreamHealth', () => {
  it('reports each upstream by name and degrades when one is down', async () => {
    const healthy = await startUpstream((_req, res) => json(res, 200, { ok: true }))
    cleanups.push(healthy.close)
    const runtime = createTestRuntime({
      upstreams: {
        api: { baseURL: healthy.url, resources: ['x'], healthPath: '/health/' },
        cms: { baseURL: await unusedUrl(), resources: ['x'], healthPath: '/ping' },
        search: { baseURL: healthy.url, resources: ['x'] },
      },
    })

    const report = await checkUpstreamHealth(runtime)

    expect(report.status).toBe('degraded')
    expect(Object.keys(report.upstreams)).toEqual(['api', 'cms'])
    expect(report.upstreams.api).toMatchObject({ status: 'ok', statusCode: 200 })
    expect(report.upstreams.cms).toMatchObject({ status: 'down' })
    expect(JSON.stringify(report)).not.toContain('127.0.0.1')
    expect(healthy.requests[0]!.url).toBe('/health/')
  })
})
