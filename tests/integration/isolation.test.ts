import { afterEach, describe, expect, it } from 'vitest'
import type { BffModuleOptions, BffUpstreamOptions } from '../../src/runtime/shared/config'
import { createTestRuntime, startBff } from '../helpers/bff'
import { json, startUpstream, type UpstreamHandler } from '../helpers/servers'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

async function setup(handler: UpstreamHandler, upstream: Partial<BffUpstreamOptions> = {}, extra: BffModuleOptions = {}) {
  const backend = await startUpstream(handler)
  const runtime = createTestRuntime({
    ...extra,
    upstreams: { api: { baseURL: backend.url, resources: ['documents', 'login'], ...upstream } },
  })
  const bff = await startBff(runtime)
  cleanups.push(backend.close, bff.close)
  return { backend, bff }
}

const echoKey: UpstreamHandler = (req, res) => json(res, 200, { key: req.headers['x-api-key'] ?? null })

describe('the shared cache never crosses callers', () => {
  it('bypasses the cache for a forwarded header that is not part of the key', async () => {
    const { bff, backend } = await setup(echoKey, { cache: true, forwardHeaders: ['x-api-key'] })

    const first = await fetch(`${bff.url}/api/documents/`, { headers: { 'x-api-key': 'alice' } })
    const second = await fetch(`${bff.url}/api/documents/`, { headers: { 'x-api-key': 'bob' } })

    expect(await first.json()).toEqual({ key: 'alice' })
    expect(await second.json()).toEqual({ key: 'bob' })
    expect(second.headers.get('x-bff-cache')).toBe('BYPASS')
    expect(backend.requests).toHaveLength(2)
  })

  it('keys by a header named in varyHeaders', async () => {
    const { bff, backend } = await setup(echoKey, { cache: { varyHeaders: ['x-api-key'] }, forwardHeaders: ['x-api-key'] })

    await fetch(`${bff.url}/api/documents/`, { headers: { 'x-api-key': 'alice' } })
    const other = await fetch(`${bff.url}/api/documents/`, { headers: { 'x-api-key': 'bob' } })
    const again = await fetch(`${bff.url}/api/documents/`, { headers: { 'x-api-key': 'alice' } })

    expect(await other.json()).toEqual({ key: 'bob' })
    expect(again.headers.get('x-bff-cache')).toBe('HIT')
    expect(backend.requests).toHaveLength(2)
  })

  it('does not store an answer that varies by a header outside the key', async () => {
    const { bff, backend } = await setup((_req, res) => json(res, 200, {}, { vary: 'User-Agent' }), { cache: true })

    await fetch(`${bff.url}/api/documents/`)
    await fetch(`${bff.url}/api/documents/`)

    expect(backend.requests).toHaveLength(2)
  })

  it('passes an answer larger than maxEntrySize through whole without storing it', async () => {
    const large = 'x'.repeat(5000)
    const { bff, backend } = await setup((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.write(large)
      res.end(large)
    }, { cache: { maxEntrySize: 100 } })

    const first = await fetch(`${bff.url}/api/documents/`)
    expect(await first.text()).toBe(large + large)
    await (await fetch(`${bff.url}/api/documents/`)).text()

    expect(backend.requests).toHaveLength(2)
  })
})

describe('the rate limit behind a trusted proxy', () => {
  const ok: UpstreamHandler = (_req, res) => json(res, 200, {})
  const hit = (url: string, forwardedFor: string) => fetch(`${url}/api/login/`, { headers: { 'x-forwarded-for': forwardedFor } })

  it('counts the address the proxy appended, not the one the client wrote', async () => {
    const { bff } = await setup(ok, { rateLimit: { max: 1 } }, { trustProxy: true })

    expect((await hit(bff.url, '1.1.1.1, 9.9.9.9')).status).toBe(200)
    expect((await hit(bff.url, '2.2.2.2, 9.9.9.9')).status).toBe(429)
  })

  it('looks past as many proxies as trustProxy names', async () => {
    const { bff } = await setup(ok, { rateLimit: { max: 1 } }, { trustProxy: 2 })

    expect((await hit(bff.url, '7.7.7.7, 10.1.1.1')).status).toBe(200)
    expect((await hit(bff.url, '8.8.8.8, 10.1.1.1')).status).toBe(200)
  })
})

describe('redirects of an upstream mounted under a path', () => {
  it('takes the path of baseURL off the Location', async () => {
    const backend = await startUpstream((_req, res) => {
      res.writeHead(302, { location: '/backend/documents/1/' })
      res.end()
    })
    const bff = await startBff(createTestRuntime({ upstreams: { api: { baseURL: `${backend.url}/backend`, resources: ['documents'] } } }))
    cleanups.push(backend.close, bff.close)

    const response = await fetch(`${bff.url}/api/documents/`, { redirect: 'manual' })

    expect(response.headers.get('location')).toBe('/api/documents/1/')
  })
})
