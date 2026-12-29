import { useNuxtApp } from '#app'
import { createUseFetch } from '#app/composables/fetch'

export const useBff = createUseFetch(callerOptions => ({
  $fetch: callerOptions.$fetch ?? (useNuxtApp().$bff as typeof $fetch),
}))

export const useLazyBff = createUseFetch(callerOptions => ({
  $fetch: callerOptions.$fetch ?? (useNuxtApp().$bff as typeof $fetch),
  lazy: callerOptions.lazy ?? true,
}))
