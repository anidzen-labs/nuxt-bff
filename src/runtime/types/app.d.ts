import type { $Fetch } from 'ofetch'
import type { BffClientErrorContext } from '../shared/types'

declare module '#app' {
  interface NuxtApp {
    $bff: $Fetch
  }
  interface RuntimeNuxtHooks {
    'bff:error': (ctx: BffClientErrorContext) => void | Promise<void>
  }
}

export {}
