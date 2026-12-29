import { describe, expect, it } from 'vitest'
import { isExternalUrl, withAppBase } from '../../src/runtime/shared/url'

describe('which requests may carry the credentials of the page', () => {
  it.each(['https://evil.example/x', '//evil.example', '/\\evil.example', ' HTTP://evil.example', 'data:text/plain,x'])('treats %s as leaving the app', (url) => {
    expect(isExternalUrl(url)).toBe(true)
  })

  it.each(['/documents/', 'documents/', '/a?next=https://x.example'])('treats %s as staying', (url) => {
    expect(isExternalUrl(url)).toBe(false)
  })

  it('mounts a base path under the base of the app', () => {
    expect(withAppBase('/', '/api')).toBe('/api')
    expect(withAppBase('/cabinet/', '/api')).toBe('/cabinet/api')
  })
})
