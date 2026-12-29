import { appendResponseHeader } from 'h3'
import { defineNuxtPlugin, useRequestEvent, useRequestHeaders, useRuntimeConfig } from '#app'
import { getBffErrorCode } from '../../shared/errors'
import type { PublicBffConfig } from '../../shared/types'
import { isExternalUrl, withAppBase } from '../../shared/url'

export default defineNuxtPlugin({
  name: 'nuxt-bff',
  setup(nuxtApp) {
    const runtimeConfig = useRuntimeConfig()
    const config = runtimeConfig.public.bff as PublicBffConfig
    const baseURL = withAppBase(runtimeConfig.app.baseURL, config.basePath)
    const leavesApp = (request: RequestInfo, base: string | undefined) => base !== baseURL || isExternalUrl(typeof request === 'string' ? request : request.url)

    const forwarded = import.meta.server ? useRequestHeaders(config.forwardHeaders) : {}
    const event = import.meta.server ? useRequestEvent() : undefined

    const bff = $fetch.create({
      baseURL,
      onRequest({ request, options }) {
        if (leavesApp(request, options.baseURL)) return
        for (const [name, value] of Object.entries(forwarded)) {
          if (value && !options.headers.has(name)) options.headers.set(name, value)
        }
      },
      onResponse({ request, response, options }) {
        if (import.meta.server && event && config.forwardSetCookie && !leavesApp(request, options.baseURL)) {
          const page = event as unknown as Parameters<typeof appendResponseHeader>[0]
          for (const cookie of response.headers.getSetCookie()) appendResponseHeader(page, 'set-cookie', cookie)
        }
      },
      async onResponseError({ request, response }) {
        await nuxtApp.callHook('bff:error', {
          request,
          response,
          status: response.status,
          code: getBffErrorCode({ data: response._data }),
          data: response._data,
        })
      },
    })

    return { provide: { bff } }
  },
})
