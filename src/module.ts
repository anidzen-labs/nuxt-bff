import {
  addImports,
  addPlugin,
  addServerHandler,
  addServerImports,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  useLogger,
} from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'
import { createDefu } from 'defu'
import { normalizeBffOptions, type BffModuleOptions } from './runtime/shared/config'

export type {
  BffCacheOptions,
  BffClientOptions,
  BffModuleOptions,
  BffRateLimitOptions,
  BffRetryOptions,
  BffUpstreamOptions,
  HttpMethod,
} from './runtime/shared/config'
export type { BffErrorContext, BffRequestContext, BffResponseContext, BffServerHooks } from './runtime/server/core/context'
export type { BffClientErrorContext } from './runtime/shared/types'
export type { BffFetchOptions } from './runtime/server/core/fetch'
export type { BffHealthReport } from './runtime/server/core/health'
export { BffErrorCode, type BffErrorData } from './runtime/shared/errors'

export type ModuleOptions = BffModuleOptions

const mergeConfig = createDefu((target, key, value) => {
  if (Array.isArray(target[key]) || Array.isArray(value)) {
    if (target[key] === undefined) target[key] = value
    return true
  }
  return false
})

const ERROR_UTILS = ['BffErrorCode', 'getBffErrorCode', 'getBffErrorData', 'isBffError']

const bff: NuxtModule<ModuleOptions, { basePath: string }, true> = defineNuxtModule<ModuleOptions>().with({
  meta: {
    name: '@anidzen/nuxt-bff',
    configKey: 'bff',
    compatibility: { nuxt: '>=4.2.0' },
  },
  defaults: {
    basePath: '/api',
  },
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const logger = useLogger('@anidzen/nuxt-bff')

    const { config, client, warnings } = normalizeBffOptions(options)
    for (const warning of warnings) logger.warn(warning)

    const runtimeConfig = nuxt.options.runtimeConfig as Record<string, unknown> & { public: Record<string, unknown> }
    runtimeConfig.bff = mergeConfig((runtimeConfig.bff ?? {}) as object, config)
    if (client) {
      runtimeConfig.public.bff = mergeConfig((runtimeConfig.public.bff ?? {}) as object, client)
    }

    nuxt.options.build.transpile.push(resolver.resolve('./runtime'))

    if (config.origins !== false) {
      addServerHandler({ middleware: true, handler: resolver.resolve('./runtime/server/handlers/origin') })
    }

    const proxyHandler = resolver.resolve('./runtime/server/handlers/proxy')
    for (const upstream of Object.values(config.upstreams)) {
      addServerHandler({ route: `${upstream.route}/**`, handler: proxyHandler })
    }
    if (config.health) {
      addServerHandler({ route: config.health.route, method: 'get', handler: resolver.resolve('./runtime/server/handlers/health') })
    }

    const serverUtils = resolver.resolve('./runtime/server/utils/bff')
    const sharedErrors = resolver.resolve('./runtime/shared/errors')
    const aliases = { '#bff': serverUtils }
    Object.assign(nuxt.options.alias, aliases)
    const nitro = (nuxt.options as unknown as { nitro: { alias?: Record<string, string> } }).nitro
    nitro.alias = { ...nitro.alias, ...aliases }
    addServerImports([
      ...['bffFetch', 'proxyBffRequest', 'getBffUpstream', 'getBffRequestId', 'createBffError'].map(name => ({ name, from: serverUtils })),
      ...ERROR_UTILS.map(name => ({ name, from: sharedErrors })),
    ])

    if (client) {
      addPlugin(resolver.resolve('./runtime/app/plugins/bff'))
      const composables = resolver.resolve('./runtime/app/composables/useBff')
      addImports([
        { name: 'useBff', from: composables },
        { name: 'useLazyBff', from: composables },
        ...ERROR_UTILS.map(name => ({ name, from: sharedErrors })),
      ])
    }

    addTypeTemplate({
      filename: 'types/nuxt-bff-nitro.d.ts',
      getContents: () => `/// <reference path=${JSON.stringify(resolver.resolve('./runtime/types/nitro.d.ts'))} />\nexport {}\n`,
    }, { nitro: true })
    if (client) {
      addTypeTemplate({
        filename: 'types/nuxt-bff-app.d.ts',
        getContents: () => `/// <reference path=${JSON.stringify(resolver.resolve('./runtime/types/app.d.ts'))} />\nexport {}\n`,
      }, { nuxt: true })
    }
  },
})

export default bff
