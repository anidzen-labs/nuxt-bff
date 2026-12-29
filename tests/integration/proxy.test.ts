import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import type { BffUpstreamOptions } from '../../src/runtime/shared/config'
import { createTestRuntime, startBff, type TestRuntime } from '../helpers/bff'
import { json, rawRequest, startUpstream, unusedUrl, type RecordedRequest, type UpstreamHandler } from '../helpers/servers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

async function setup(handler: UpstreamHandler, upstream: Partial<BffUpstreamOptions> = {}, extra: Parameters<typeof createTestRuntime>[0] = {}) {
  const backend = await startUpstream(handler)
  const runtime = createTestRuntime({
    ...extra,
    upstreams: {
      api: { baseURL: backend.url, prefix: '/api/v1', resources: ['documents', 'uploads', 'orders'], ...upstream },
    },
  })
  const bff = await startBff(runtime)
  cleanups.push(backend.close, bff.close)
  return { backend, bff, runtime }
}

async function errorBody(response: Response) {
  return await response.json() as { statusCode: number, statusMessage: string, data: { code: string, requestId?: string } }
}

const ok: UpstreamHandler = (_req, res) => json(res, 200, { ok: true })

describe('routing and allowlist', () => {
  it('forwards an allowed resource under the prefix with the raw query string', async () => {
    const { backend, bff } = await setup(ok)

    const response = await fetch(`${bff.url}/api/documents/terms/?page=2&q=a%20b`)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(backend.requests[0]!.url).toBe('/api/v1/documents/terms/?page=2&q=a%20b')
  })

  it('answers 404 for a resource off the allowlist without touching the network', async () => {
    const { backend, bff } = await setup(ok)

    const response = await fetch(`${bff.url}/api/panel/sellers/`)

    expect(response.status).toBe(404)
    expect((await errorBody(response)).data.code).toBe('BFF_RESOURCE_NOT_ALLOWED')
    expect(backend.requests).toHaveLength(0)
  })

  it('answers 400 for an encoded traversal and never reaches the upstream', async () => {
    const { backend, bff } = await setup(ok)

    const response = await rawRequest(bff.url, '/api/documents/%2e%2e/%2e%2e/admin/')

    expect(response.status).toBe(400)
    expect(JSON.parse(response.body).data.code).toBe('BFF_INVALID_PATH')
    expect(backend.requests).toHaveLength(0)
  })

  it('answers 405 with an Allow header for a method the resource does not accept', async () => {
    const { backend, bff } = await setup(ok, { resources: { documents: ['GET'] } })

    const response = await fetch(`${bff.url}/api/documents/`, { method: 'DELETE' })

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
    expect(backend.requests).toHaveLength(0)
  })

  it('answers 500 with BFF_NOT_CONFIGURED while baseURL is empty', async () => {
    const runtime = createTestRuntime({ upstreams: { api: { resources: ['documents'] } } })
    const bff = await startBff(runtime)
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.status).toBe(500)
    expect((await errorBody(response)).data.code).toBe('BFF_NOT_CONFIGURED')
  })
})

describe('request headers', () => {
  it('forwards the allowlist, drops the rest and adds forwarding headers', async () => {
    const { backend, bff } = await setup(ok, { headers: { 'x-api-key': 'server-secret' } })

    await fetch(`${bff.url}/api/documents/`, {
      headers: {
        'accept-language': 'hy',
        'authorization': 'Bearer user-token',
        'cookie': 'session=abc',
        'x-forwarded-for': '6.6.6.6',
        'x-internal-debug': '1',
      },
    })

    const headers = backend.requests[0]!.headers
    expect(headers['accept-language']).toBe('hy')
    expect(headers.authorization).toBe('Bearer user-token')
    expect(headers['x-api-key']).toBe('server-secret')
    expect(headers.cookie).toBeUndefined()
    expect(headers['x-internal-debug']).toBeUndefined()
    // Not trusted, so the spoofed address is gone and the socket address takes its place.
    expect(headers['x-forwarded-for']).toBe('127.0.0.1')
    expect(headers['x-forwarded-proto']).toBe('http')
  })

  it('forwards only the cookies named in forwardCookies', async () => {
    const { backend, bff } = await setup(ok, { forwardCookies: ['sessionid'] })

    await fetch(`${bff.url}/api/documents/`, { headers: { cookie: 'sessionid=s1; nuxt-session=private' } })

    expect(backend.requests[0]!.headers.cookie).toBe('sessionid=s1')
  })

  it('propagates a valid incoming request id both ways', async () => {
    const { backend, bff } = await setup(ok)

    const response = await fetch(`${bff.url}/api/documents/`, { headers: { 'x-request-id': 'trace-42' } })

    expect(backend.requests[0]!.headers['x-request-id']).toBe('trace-42')
    expect(response.headers.get('x-request-id')).toBe('trace-42')
  })

  it('lets a bff:request hook set Authorization before the request leaves', async () => {
    const { backend, bff, runtime } = await setup(ok)
    runtime.hooks['bff:request'].push((ctx) => {
      ctx.headers.set('authorization', `Bearer from-session-${ctx.resource}`)
    })

    await fetch(`${bff.url}/api/orders/`)

    expect(backend.requests[0]!.headers.authorization).toBe('Bearer from-session-orders')
  })
})

describe('bodies', () => {
  it('forwards a binary multipart upload byte for byte with its own content-type', async () => {
    const { backend, bff } = await setup(ok)
    const bytes = new Uint8Array([0, 255, 1, 254, 137, 80, 78, 71])
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: 'image/png' }), 'pixel.png')

    await fetch(`${bff.url}/api/uploads/`, { method: 'POST', body: form })

    const received = backend.requests[0]!
    expect(received.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    expect(received.body.includes(Buffer.from(bytes))).toBe(true)
  })

  it('streams a body larger than the buffer limit', async () => {
    const { backend, bff } = await setup(ok, { maxBodySize: 5 * 1024 * 1024 })
    const payload = Buffer.alloc(2 * 1024 * 1024, 7)

    const response = await fetch(`${bff.url}/api/uploads/`, { method: 'PUT', body: payload, headers: { 'content-type': 'application/octet-stream' } })

    expect(response.status).toBe(200)
    expect(backend.requests[0]!.body.equals(payload)).toBe(true)
  })

  it('answers 413 when Content-Length is over maxBodySize, before reading the body', async () => {
    const { backend, bff } = await setup(ok, { maxBodySize: 10 })

    const response = await fetch(`${bff.url}/api/uploads/`, { method: 'POST', body: 'x'.repeat(11) })

    expect(response.status).toBe(413)
    expect((await errorBody(response)).data.code).toBe('BFF_BODY_TOO_LARGE')
    expect(backend.requests).toHaveLength(0)
  })

  it('answers 413 for a chunked body that grows past maxBodySize', async () => {
    const { backend, bff } = await setup(ok, { maxBodySize: 10 })
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123456'))
        controller.enqueue(new TextEncoder().encode('789012'))
        controller.close()
      },
    })

    const response = await fetch(`${bff.url}/api/uploads/`, { method: 'POST', body, duplex: 'half' } as RequestInit)

    expect(response.status).toBe(413)
    expect(backend.requests).toHaveLength(0)
  })
})

describe('responses', () => {
  it('passes upstream 4xx bodies through untouched, so validation errors reach the form', async () => {
    const { bff } = await setup((_req, res) => json(res, 422, { email: ['Enter a valid email.'] }))

    const response = await fetch(`${bff.url}/api/orders/`, { method: 'POST', body: '{}' })

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ email: ['Enter a valid email.'] })
  })

  it('masks an upstream 5xx body outside dev', async () => {
    const { bff } = await setup((_req, res) => {
      res.writeHead(500, { 'content-type': 'text/html' })
      res.end('<h1>Traceback: settings.DATABASES password=hunter2</h1>')
    })

    const response = await fetch(`${bff.url}/api/documents/`)
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toContain('hunter2')
    expect(JSON.parse(text).data.code).toBe('BFF_UPSTREAM_ERROR')
  })

  it('passes a 5xx body through with maskServerErrors: never', async () => {
    const { bff } = await setup((_req, res) => json(res, 503, { detail: 'maintenance' }), { maskServerErrors: 'never', retry: false })

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ detail: 'maintenance' })
  })

  it('passes only allowlisted response headers and never Set-Cookie by default', async () => {
    const { bff } = await setup((_req, res) => json(res, 200, {}, {
      'etag': '"v1"',
      'x-powered-by': 'Django',
      'set-cookie': 'csrftoken=1',
      'server': 'gunicorn',
    }))

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.headers.get('etag')).toBe('"v1"')
    expect(response.headers.get('x-powered-by')).toBeNull()
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('passes every Set-Cookie with forwardSetCookie', async () => {
    const { bff } = await setup((_req, res) => {
      res.setHeader('set-cookie', ['a=1; Path=/', 'b=2; HttpOnly'])
      json(res, 200, {})
    }, { forwardSetCookie: true })

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; HttpOnly'])
  })

  it('serves a gzip upstream response decoded, without a stale content-encoding', async () => {
    const { bff } = await setup((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
      res.end(gzipSync(JSON.stringify({ zipped: true })))
    })

    const response = await fetch(`${bff.url}/api/documents/`, { headers: { 'accept-encoding': 'identity' } })

    expect(response.headers.get('content-encoding')).toBeNull()
    expect(await response.json()).toEqual({ zipped: true })
  })

  it('streams chunks as the upstream writes them instead of buffering', async () => {
    let release!: () => void
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    const { bff } = await setup(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: first\n\n')
      await released
      res.end('data: second\n\n')
    })

    const response = await fetch(`${bff.url}/api/documents/stream`)
    const reader = response.body!.getReader()
    const first = await reader.read()
    release()

    expect(new TextDecoder().decode(first.value)).toBe('data: first\n\n')
    await reader.cancel()
  })

  it('keeps a stream open past the timeout once the upstream has answered', async () => {
    const { bff } = await setup(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: first\n\n')
      await new Promise(resolve => setTimeout(resolve, 200))
      res.end('data: second\n\n')
    }, { timeout: 50 })

    const response = await fetch(`${bff.url}/api/documents/stream`)

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('data: first\n\ndata: second\n\n')
  })

  it('answers a 204 with no body', async () => {
    const { bff } = await setup((_req, res) => {
      res.writeHead(204)
      res.end()
    })

    const response = await fetch(`${bff.url}/api/orders/1/`, { method: 'DELETE' })

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
  })

  it('rewrites a redirect inside the prefix onto the proxy route', async () => {
    const { bff, backend } = await setup((_req, res) => {
      res.writeHead(301, { location: `${backend.url}/api/v1/documents/terms/` })
      res.end()
    })

    const response = await fetch(`${bff.url}/api/documents/terms`, { redirect: 'manual' })

    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/api/documents/terms/')
  })

  it('refuses a redirect to a backend path outside the prefix', async () => {
    const { bff } = await setup((_req, res) => {
      res.writeHead(302, { location: '/admin/login/?next=/api/v1/documents/' })
      res.end()
    })

    const response = await fetch(`${bff.url}/api/documents/`, { redirect: 'manual' })

    expect(response.status).toBe(502)
    expect((await errorBody(response)).data.code).toBe('BFF_UPSTREAM_REDIRECT')
  })

  it('lets a bff:response hook change the headers sent back', async () => {
    const { bff, runtime } = await setup(ok)
    runtime.hooks['bff:response'].push((ctx) => {
      ctx.headers.set('x-served-by', ctx.upstream.name)
    })

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.headers.get('x-served-by')).toBe('api')
  })
})

describe('failures', () => {
  it('answers 504 when the upstream is slower than the timeout', async () => {
    const { bff, runtime } = await setup(async (_req, res) => {
      await new Promise(resolve => setTimeout(resolve, 500))
      json(res, 200, {})
    }, { timeout: 50 })
    const seen: string[] = []
    runtime.hooks['bff:error'].push(ctx => void seen.push(String(ctx.error.data && (ctx.error.data as { code: string }).code)))

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(response.status).toBe(504)
    expect(await errorBody(response)).toMatchObject({ statusMessage: 'Gateway Timeout', data: { code: 'BFF_UPSTREAM_TIMEOUT' } })
    expect(seen).toEqual(['BFF_UPSTREAM_TIMEOUT'])
  })

  it('answers 502 without leaking the upstream address when nothing listens', async () => {
    const runtime = createTestRuntime({ upstreams: { api: { baseURL: await unusedUrl(), resources: ['documents'], retry: false } } })
    const bff = await startBff(runtime)
    cleanups.push(bff.close)

    const response = await fetch(`${bff.url}/api/documents/`)
    const body = await errorBody(response)

    expect(response.status).toBe(502)
    expect(body.data.code).toBe('BFF_UPSTREAM_UNREACHABLE')
    expect(JSON.stringify(body)).not.toContain('127.0.0.1')
    expect(runtime.logs.some(log => log.level === 'error')).toBe(true)
  })

  it('retries a GET on 503 and returns the successful answer', async () => {
    let calls = 0
    const { backend, bff } = await setup((_req, res) => {
      calls++
      if (calls === 1) json(res, 503, {})
      else json(res, 200, { attempt: calls })
    }, { retry: { attempts: 2, delay: 1 } })

    const response = await fetch(`${bff.url}/api/documents/`)

    expect(await response.json()).toEqual({ attempt: 2 })
    expect(backend.requests).toHaveLength(2)
  })

  it('does not retry a POST, which may already have created something', async () => {
    const { backend, bff } = await setup((_req, res) => json(res, 503, {}), { retry: { attempts: 2, delay: 1 }, maskServerErrors: 'never' })

    const response = await fetch(`${bff.url}/api/orders/`, { method: 'POST', body: '{}' })

    expect(response.status).toBe(503)
    expect(backend.requests).toHaveLength(1)
  })

  it('answers 429 with Retry-After once the rate limit is used up', async () => {
    const { backend, bff } = await setup(ok, { rateLimit: { max: 2, window: 60_000 } })

    const statuses = []
    for (let i = 0; i < 3; i++) statuses.push((await fetch(`${bff.url}/api/documents/`)).status)
    const limited = await fetch(`${bff.url}/api/documents/`)

    expect(statuses).toEqual([200, 200, 429])
    expect(limited.headers.get('retry-after')).toMatch(/^\d+$/)
    expect(limited.headers.get('ratelimit-remaining')).toBe('0')
    expect(backend.requests).toHaveLength(2)
  })
})

describe('cache', () => {
  function counting(requests: RecordedRequest[]): UpstreamHandler {
    return (_req, res) => json(res, 200, { n: requests.length })
  }

  async function setupCache(upstream: Partial<BffUpstreamOptions> = {}) {
    const requests: RecordedRequest[] = []
    const context = await setup((req, res) => {
      requests.push(req)
      return counting(requests)(req, res)
    }, { cache: { maxAge: 60 }, ...upstream })
    return { ...context, requests }
  }

  it('serves the second anonymous GET from storage', async () => {
    const { bff, requests } = await setupCache()

    const first = await fetch(`${bff.url}/api/documents/`)
    const second = await fetch(`${bff.url}/api/documents/`)

    expect(first.headers.get('x-bff-cache')).toBe('MISS')
    expect(second.headers.get('x-bff-cache')).toBe('HIT')
    expect(await second.json()).toEqual({ n: 1 })
    expect(requests).toHaveLength(1)
  })

  it('keys the cache by Accept-Language', async () => {
    const { bff, requests } = await setupCache()

    await fetch(`${bff.url}/api/documents/`, { headers: { 'accept-language': 'en' } })
    const hy = await fetch(`${bff.url}/api/documents/`, { headers: { 'accept-language': 'hy' } })

    expect(hy.headers.get('x-bff-cache')).toBe('MISS')
    expect(requests).toHaveLength(2)
  })

  it('bypasses the cache for a request with Authorization', async () => {
    const { bff, requests } = await setupCache()

    await fetch(`${bff.url}/api/documents/`, { headers: { authorization: 'Bearer a' } })
    const second = await fetch(`${bff.url}/api/documents/`, { headers: { authorization: 'Bearer a' } })

    expect(second.headers.get('x-bff-cache')).toBe('BYPASS')
    expect(requests).toHaveLength(2)
  })

  it('bypasses the cache when a bff:request hook adds Authorization', async () => {
    const { bff, runtime, requests } = await setupCache()
    runtime.hooks['bff:request'].push(ctx => void ctx.headers.set('authorization', 'Bearer from-session'))

    await fetch(`${bff.url}/api/documents/`)
    await fetch(`${bff.url}/api/documents/`)

    expect(requests).toHaveLength(2)
  })

  it('does not store a response marked private', async () => {
    const requests: RecordedRequest[] = []
    const { bff } = await setup((req, res) => {
      requests.push(req)
      json(res, 200, {}, { 'cache-control': 'private, max-age=600' })
    }, { cache: { maxAge: 60 } })

    await fetch(`${bff.url}/api/documents/`)
    await fetch(`${bff.url}/api/documents/`)

    expect(requests).toHaveLength(2)
  })

  it('serves a stale entry and refreshes it in the background', async () => {
    const { bff, runtime, requests } = await setupCache({ cache: { maxAge: 1, staleMaxAge: 60 } })
    await fetch(`${bff.url}/api/documents/`)
    for (const [key, value] of runtime.store) {
      runtime.store.set(key, { ...(value as object), expiresAt: Date.now() - 1 })
    }

    const stale = await fetch(`${bff.url}/api/documents/`)

    expect(stale.headers.get('x-bff-cache')).toBe('STALE')
    expect(await stale.json()).toEqual({ n: 1 })
    await expect.poll(() => requests.length).toBe(2)
  })
})

describe('proxyUpstreamRequest with an explicit path', () => {
  it('reaches a path outside the allowlist from app code and keeps the query', async () => {
    const backend = await startUpstream(ok)
    const runtime: TestRuntime = createTestRuntime({ upstreams: { api: { baseURL: backend.url, resources: ['documents'] } } })
    const { proxyUpstreamRequest } = await import('../../src/runtime/server/core/proxy')
    const bff = await startBff(runtime, {
      '/api/me': (event, rt) => proxyUpstreamRequest(event, rt.config.upstreams.api!, rt, { path: '/users/me/' }),
    })
    cleanups.push(backend.close, bff.close)

    const response = await fetch(`${bff.url}/api/me?expand=roles`)

    expect(response.status).toBe(200)
    expect(backend.requests[0]!.url).toBe('/users/me/?expand=roles')
  })
})
