import { describe, expect, it } from 'vitest'
import {
  allowedMethodsFor,
  DisallowedResourceError,
  findUpstreamByPath,
  InvalidProxyPathError,
  parseProxyPath,
  splitRequestPath,
} from '../../src/runtime/shared/path'
import type { TrailingSlash } from '../../src/runtime/shared/types'

function upstream(trailingSlash: TrailingSlash = 'preserve') {
  return { resources: { 'documents': [], 'api-keys': ['GET'] }, trailingSlash }
}

describe('parseProxyPath', () => {
  it('accepts an allowed resource and rebuilds an encoded path', () => {
    const parsed = parseProxyPath('/documents/terms/', upstream())

    expect(parsed.resource).toBe('documents')
    expect(parsed.segments).toEqual(['documents', 'terms'])
    expect(parsed.encodedPath).toBe('/documents/terms/')
  })

  it('rejects an empty path', () => {
    expect(() => parseProxyPath('', upstream())).toThrow(InvalidProxyPathError)
    expect(() => parseProxyPath('/', upstream())).toThrow(InvalidProxyPathError)
  })

  it('rejects a resource that is not on the allowlist', () => {
    expect(() => parseProxyPath('/panel/sellers/', upstream())).toThrow(DisallowedResourceError)
  })

  it('does not treat Object.prototype keys as allowed resources', () => {
    expect(() => parseProxyPath('/constructor/', upstream())).toThrow(DisallowedResourceError)
    expect(() => parseProxyPath('/__proto__/', upstream())).toThrow(DisallowedResourceError)
  })

  it('rejects a literal dot segment', () => {
    expect(() => parseProxyPath('/documents/../panel/', upstream())).toThrow(InvalidProxyPathError)
  })

  it('rejects a percent-encoded dot segment after decoding (F-01 regression)', () => {
    // A check on the raw string (`rawPath.includes('..')`) misses this. `fetch()` decodes it
    // before collapsing dot segments, so the upstream request would leave the prefix.
    expect(() => parseProxyPath('/documents/%2e%2e/%2e%2e/panel/sellers/', upstream())).toThrow(InvalidProxyPathError)
  })

  it('rejects a segment smuggling an encoded slash or backslash', () => {
    expect(() => parseProxyPath('/documents/terms%2fsecret/', upstream())).toThrow(InvalidProxyPathError)
    expect(() => parseProxyPath('/documents/..%5c..%5cpanel/', upstream())).toThrow(InvalidProxyPathError)
  })

  it('rejects invalid percent-encoding instead of throwing a URIError', () => {
    expect(() => parseProxyPath('/documents/%E0%A4%A/', upstream())).toThrow(InvalidProxyPathError)
  })

  it('re-encodes segments so a value containing a literal % is forwarded safely', () => {
    const parsed = parseProxyPath('/documents/100%25-off/', upstream())

    expect(parsed.segments).toEqual(['documents', '100%-off'])
    expect(parsed.encodedPath).toBe('/documents/100%25-off/')
  })

  it.each([
    ['preserve', '/documents/terms', '/documents/terms'],
    ['preserve', '/documents/terms/', '/documents/terms/'],
    ['always', '/documents/terms', '/documents/terms/'],
    ['never', '/documents/terms/', '/documents/terms'],
  ] as const)('trailingSlash %s turns %s into %s', (mode, raw, expected) => {
    expect(parseProxyPath(raw, upstream(mode)).encodedPath).toBe(expected)
  })
})

describe('allowedMethodsFor', () => {
  const config = { resources: { documents: [], faq: ['GET'] }, methods: ['GET', 'POST'] }

  it('falls back to the upstream methods and adds HEAD next to GET', () => {
    expect(allowedMethodsFor(config, 'documents')).toEqual(['GET', 'POST', 'HEAD'])
  })

  it('uses the resource list when the resource has one', () => {
    expect(allowedMethodsFor(config, 'faq')).toEqual(['GET', 'HEAD'])
  })
})

describe('findUpstreamByPath', () => {
  const upstreams = {
    api: { route: '/api' },
    cms: { route: '/content' },
    cmsDraft: { route: '/content-draft' },
  }

  it('matches on whole segments, not on a string prefix', () => {
    expect(findUpstreamByPath(upstreams, '/content-draft/pages')?.route).toBe('/content-draft')
    expect(findUpstreamByPath(upstreams, '/content/pages?x=1')?.route).toBe('/content')
    expect(findUpstreamByPath(upstreams, '/apiary/x')).toBeUndefined()
  })
})

describe('splitRequestPath', () => {
  it('cuts the mount route and keeps the raw query', () => {
    expect(splitRequestPath('/api/documents/?page=2&q=a%20b', '/api')).toEqual({ rawPath: '/documents/', search: 'page=2&q=a%20b' })
  })
})
