import { describe, expect, it } from 'vitest'
import { BffConfigError, normalizeBffOptions, type BffModuleOptions } from '../../src/runtime/shared/config'

function issuesOf(options: BffModuleOptions): string[] {
  try {
    normalizeBffOptions(options)
  }
  catch (error) {
    if (error instanceof BffConfigError) return error.issues
    throw error
  }
  throw new Error('expected normalizeBffOptions to throw')
}

describe('normalizeBffOptions', () => {
  it('mounts a single upstream at basePath with the documented defaults', () => {
    const { config, client } = normalizeBffOptions({
      upstreams: { api: { baseURL: 'http://localhost:8000/', resources: ['documents'] } },
    })

    const api = config.upstreams.api!
    expect(api.route).toBe('/api')
    expect(api.baseURL).toBe('http://localhost:8000')
    expect(api.resources).toEqual({ documents: [] })
    expect(api.methods).toEqual(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])
    expect(api.timeout).toBe(15_000)
    expect(api.retry).toMatchObject({ attempts: 1, methods: ['GET', 'HEAD', 'OPTIONS'], statusCodes: [502, 503, 504], onTimeout: false })
    expect(api.trailingSlash).toBe('preserve')
    expect(api.maskServerErrors).toBe('production')
    expect(api.cache).toBe(false)
    expect(api.rateLimit).toBe(false)
    expect(api.requestHeaders).toContain('authorization')
    expect(api.requestHeaders).not.toContain('cookie')
    expect(config.requestIdHeader).toBe('x-request-id')
    expect(config.health).toBe(false)
    expect(client).toEqual({ basePath: '/api', forwardHeaders: ['accept-language', 'authorization', 'cookie'], forwardSetCookie: true })
  })

  it('takes the origins that may change data next to its own, or turns the check off', () => {
    const api = { api: { baseURL: 'http://localhost:8000', resources: ['documents'] } }

    expect(normalizeBffOptions({ upstreams: api }).config.origins).toEqual([])
    expect(normalizeBffOptions({ upstreams: api, origins: ['https://App.example.com/'] }).config.origins).toEqual(['https://app.example.com'])
    expect(normalizeBffOptions({ upstreams: api, origins: false }).config.origins).toBe(false)
    expect(issuesOf({ upstreams: api, origins: ['app.example.com'] })).toEqual(['`origins` takes full origins like https://app.example.com, not "app.example.com".'])
  })

  it('mounts several upstreams under basePath by name', () => {
    const { config } = normalizeBffOptions({
      basePath: 'bff/',
      upstreams: {
        api: { baseURL: 'http://api.internal', resources: ['orders'] },
        cms: { baseURL: 'http://cms.internal', resources: ['pages'], route: '/content' },
      },
    })

    expect(config.basePath).toBe('/bff')
    expect(config.upstreams.api!.route).toBe('/bff/api')
    expect(config.upstreams.cms!.route).toBe('/content')
  })

  it('normalizes per-resource methods and extra headers to one casing', () => {
    const { config } = normalizeBffOptions({
      upstreams: {
        api: {
          baseURL: 'http://localhost:8000',
          resources: { faq: ['get'] as never, orders: true },
          headers: { 'X-Api-Key': 'secret' },
          forwardHeaders: ['X-Tenant'],
          exposeHeaders: ['X-Total-Count'],
        },
      },
    })

    const api = config.upstreams.api!
    expect(api.resources).toEqual({ faq: ['GET'], orders: [] })
    expect(api.headers).toEqual({ 'x-api-key': 'secret' })
    expect(api.requestHeaders).toContain('x-tenant')
    expect(api.responseHeaders).toContain('x-total-count')
  })

  it('reports every problem at once instead of stopping at the first', () => {
    const issues = issuesOf({
      upstreams: {
        api: {
          baseURL: 'localhost:8000',
          resources: ['../panel', '_bff', 'ok'],
          timeout: 0,
          methods: ['FETCH' as never],
          retry: { attempts: 20 },
          rateLimit: { max: 0 },
        },
      },
    })

    expect(issues).toHaveLength(7)
    expect(issues.join('\n')).toMatch(/baseURL.*absolute/)
    expect(issues.join('\n')).toMatch(/invalid name "\.\.\/panel"/)
    expect(issues.join('\n')).toMatch(/"_bff", it is reserved/)
    expect(issues.join('\n')).toMatch(/timeout/)
    expect(issues.join('\n')).toMatch(/unsupported methods: FETCH/)
    expect(issues.join('\n')).toMatch(/retry.attempts/)
    expect(issues.join('\n')).toMatch(/rateLimit.max/)
  })

  it('refuses an upstream without resources, since there is no allow-everything default', () => {
    expect(issuesOf({ upstreams: { api: { baseURL: 'http://a.test', resources: [] } } }))
      .toEqual([expect.stringContaining('must list at least one resource')])
  })

  it('refuses routes that overlap, because one handler would shadow the other', () => {
    const issues = issuesOf({
      upstreams: {
        api: { baseURL: 'http://a.test', resources: ['x'], route: '/api' },
        cms: { baseURL: 'http://b.test', resources: ['y'], route: '/api/cms' },
      },
    })

    expect(issues).toEqual(['Upstreams "api" (/api) and "cms" (/api/cms) have overlapping routes.'])
  })

  it('refuses a basePath of "/"', () => {
    expect(issuesOf({ basePath: '/', upstreams: { api: { baseURL: 'http://a.test', resources: ['x'] } } }))
      .toContainEqual(expect.stringContaining('`basePath` cannot be `/`'))
  })

  it('warns with the exact env variable name when baseURL is left for runtime', () => {
    const { warnings } = normalizeBffOptions({ upstreams: { 'my-cms': { resources: ['pages'] } } })

    expect(warnings).toEqual([expect.stringContaining('NUXT_BFF_UPSTREAMS_MY_CMS_BASE_URL')])
  })

  it('accepts shorthand retry and cache options', () => {
    const { config } = normalizeBffOptions({
      upstreams: {
        a: { baseURL: 'http://a.test', resources: ['x'], retry: false, cache: true },
        b: { baseURL: 'http://b.test', resources: ['x'], retry: 3 },
      },
    })

    expect(config.upstreams.a!.retry.attempts).toBe(0)
    expect(config.upstreams.a!.cache).toEqual({ maxAge: 60, staleMaxAge: 0, maxEntrySize: 1024 * 1024, varyHeaders: ['accept', 'accept-language'], storage: 'cache' })
    expect(config.upstreams.b!.retry.attempts).toBe(3)
  })

  it('mounts the health endpoint under the reserved _bff segment', () => {
    const { config } = normalizeBffOptions({ health: true, upstreams: { api: { baseURL: 'http://a.test', resources: ['x'] } } })

    expect(config.health).toEqual({ route: '/api/_bff/health' })
  })

  it('skips the client runtime config when client is false', () => {
    const { client } = normalizeBffOptions({ client: false, upstreams: { api: { baseURL: 'http://a.test', resources: ['x'] } } })

    expect(client).toBe(false)
  })
})
