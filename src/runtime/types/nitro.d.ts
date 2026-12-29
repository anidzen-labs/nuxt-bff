import type { BffErrorContext, BffRequestContext, BffResponseContext } from '../server/core/context'

declare module 'nitropack/types' {
  interface NitroRuntimeHooks {
    'bff:request': (ctx: BffRequestContext) => void | Promise<void>
    'bff:response': (ctx: BffResponseContext) => void | Promise<void>
    'bff:error': (ctx: BffErrorContext) => void | Promise<void>
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    'bff:request': (ctx: BffRequestContext) => void | Promise<void>
    'bff:response': (ctx: BffResponseContext) => void | Promise<void>
    'bff:error': (ctx: BffErrorContext) => void | Promise<void>
  }
}

export {}
