import { defineEventHandler } from 'h3'
import { BffErrorCode } from '../../shared/errors'
import { findUpstreamByPath } from '../../shared/path'
import { createBffError } from '../core/errors'
import { proxyUpstreamRequest } from '../core/proxy'
import { useBffRuntime } from '../nitro'

export default defineEventHandler((event) => {
  const runtime = useBffRuntime(event)
  const upstream = findUpstreamByPath(runtime.config.upstreams, event.path)
  if (!upstream) {
    throw createBffError({ statusCode: 404, code: BffErrorCode.ResourceNotAllowed, dev: runtime.dev })
  }
  return proxyUpstreamRequest(event, upstream, runtime)
})
