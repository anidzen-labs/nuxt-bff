import type { BffRuntime } from './context'

export interface UpstreamHealth {
  status: 'ok' | 'down' | 'unconfigured'
  statusCode?: number
  duration: number
}

export interface BffHealthReport {
  status: 'ok' | 'degraded'
  upstreams: Record<string, UpstreamHealth>
}

const HEALTH_TIMEOUT = 5000

export async function checkUpstreamHealth(runtime: BffRuntime): Promise<BffHealthReport> {
  const checks = Object.values(runtime.config.upstreams)
    .filter(upstream => upstream.healthPath)
    .map(async (upstream): Promise<[string, UpstreamHealth]> => {
      if (!upstream.baseURL) return [upstream.name, { status: 'unconfigured', duration: 0 }]
      const started = runtime.now()
      try {
        const response = await runtime.fetch(`${upstream.baseURL}${upstream.prefix}${upstream.healthPath}`, {
          headers: upstream.headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(Math.min(upstream.timeout, HEALTH_TIMEOUT)),
        })
        await response.body?.cancel().catch(() => {})
        return [upstream.name, { status: response.ok ? 'ok' : 'down', statusCode: response.status, duration: runtime.now() - started }]
      }
      catch {
        return [upstream.name, { status: 'down', duration: runtime.now() - started }]
      }
    })

  const upstreams = Object.fromEntries(await Promise.all(checks))
  const healthy = Object.values(upstreams).every(check => check.status === 'ok')
  return { status: healthy ? 'ok' : 'degraded', upstreams }
}
