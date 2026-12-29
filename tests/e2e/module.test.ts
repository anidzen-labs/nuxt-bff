import { fileURLToPath } from 'node:url'
import { $fetch, fetch, setup, url } from '@nuxt/test-utils/e2e'
import { afterAll, describe, expect, it } from 'vitest'
import { json, rawRequest, startUpstream } from '../helpers/servers'

const backend = await startUpstream((req, res) => {
  if (req.url === '/v1/health/') return json(res, 200, { ok: true })
  if (req.url === '/v1/users/me/') return json(res, 200, { name: 'Ani' })
  if (req.url === '/v1/documents/terms/') {
    return json(res, 200, { title: 'Terms', lang: req.headers['accept-language'] ?? '' }, { 'x-total-count': '1' })
  }
  json(res, 404, { detail: 'Not found.' })
})

afterAll(() => backend.close())

process.env.NUXT_BFF_UPSTREAMS_API_BASE_URL = backend.url
process.env.NUXT_BFF_UPSTREAMS_API_HEADERS_X_API_KEY = 'key-from-env'

await setup({
  rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  server: true,
  browser: false,
})

describe('module in a built Nuxt app', () => {
  it('proxies an allowed resource to the base URL given at runtime', async () => {
    const response = await fetch('/api/documents/terms/', { headers: { 'accept-language': 'hy' } })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ title: 'Terms', lang: 'hy' })
    expect(response.headers.get('x-total-count')).toBe('1')
    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/)
    const received = backend.requests.find(req => req.url === '/v1/documents/terms/' && req.headers['accept-language'] === 'hy')!
    expect(received.headers['x-from-hook']).toBe('documents')
    expect(received.headers['x-api-key']).toBe('key-from-env')
  })

  it('rejects a resource that is not listed and a method the resource does not allow', async () => {
    expect((await fetch('/api/panel/')).status).toBe(404)
    expect((await fetch('/api/documents/terms/', { method: 'POST', body: '{}' })).status).toBe(405)
  })

  it('refuses a change sent by a page of another origin, a sibling subdomain too', async () => {
    const own = new URL(url('/')).origin
    const post = (headers: Record<string, string>) => fetch('/api/echo', { method: 'POST', headers })

    const foreign = await post({ 'origin': 'https://landing.example.com', 'sec-fetch-site': 'same-site' })
    expect(foreign.status).toBe(403)
    expect(await foreign.json()).toMatchObject({ data: { code: 'BFF_FOREIGN_ORIGIN' } })
    expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post({ origin: 'null' })).status).toBe(403)

    expect((await post({ origin: own })).status).toBe(200)
    expect((await post({ 'sec-fetch-site': 'same-origin', 'origin': 'https://landing.example.com' })).status).toBe(200)
    expect((await post({ origin: 'https://partner.example.com' })).status).toBe(200)
    expect((await post({})).status).toBe(200)
    expect((await fetch('/api/documents/terms/', { headers: { origin: 'https://landing.example.com' } })).status).toBe(200)
  })

  it('rejects an encoded traversal', async () => {
    expect((await rawRequest(url('/'), '/api/documents/%2e%2e/%2e%2e/admin/')).status).toBe(400)
  })

  it('serves the health endpoint ahead of the proxy route it sits under', async () => {
    const report = await $fetch<{ status: string, upstreams: Record<string, { status: string }> }>('/api/_bff/health')

    expect(report).toMatchObject({ status: 'ok', upstreams: { api: { status: 'ok' } } })
  })

  it('auto-imports bffFetch into server routes', async () => {
    const result = await $fetch<{ user: { name: string }, requestId: string }>('/api/dashboard')

    expect(result.user).toEqual({ name: 'Ani' })
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('renders useBff data during SSR with the page request headers forwarded', async () => {
    const html = await $fetch<string>('/', { headers: { 'accept-language': 'ru' } })

    expect(html).toMatch(/<p id="title">\s*Terms\s*<\/p>/)
    expect(html).toMatch(/<p id="lang">\s*ru\s*<\/p>/)
    expect(html).toMatch(/<p id="error-status">\s*404\s*<\/p>/)
    expect(html).toMatch(/<p id="dashboard">\s*Ani\s*<\/p>/)
  })
})
