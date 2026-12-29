import type { BffLogger } from './context'

export function createBffLogger(dev: boolean, sink: Pick<Console, 'info' | 'warn' | 'error'> = console): BffLogger {
  return {
    debug: message => dev && sink.info(`[nuxt-bff] ${message}`),
    warn: message => sink.warn(`[nuxt-bff] ${message}`),
    error: (message, error) => error === undefined
      ? sink.error(`[nuxt-bff] ${message}`)
      : sink.error(`[nuxt-bff] ${message}`, error instanceof Error ? error.message : error),
  }
}
