import { defineEventHandler, setResponseHeader, setResponseStatus } from 'h3'
import { checkUpstreamHealth } from '../core/health'
import { useBffRuntime } from '../nitro'

export default defineEventHandler(async (event) => {
  const report = await checkUpstreamHealth(useBffRuntime(event))
  setResponseHeader(event, 'cache-control', 'no-store')
  setResponseStatus(event, report.status === 'ok' ? 200 : 503)
  return report
})
