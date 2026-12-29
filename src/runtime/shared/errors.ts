export const BffErrorCode = {
  NotConfigured: 'BFF_NOT_CONFIGURED',
  MethodNotAllowed: 'BFF_METHOD_NOT_ALLOWED',
  ResourceNotAllowed: 'BFF_RESOURCE_NOT_ALLOWED',
  InvalidPath: 'BFF_INVALID_PATH',
  BodyTooLarge: 'BFF_BODY_TOO_LARGE',
  RateLimited: 'BFF_RATE_LIMITED',
  UpstreamTimeout: 'BFF_UPSTREAM_TIMEOUT',
  UpstreamUnreachable: 'BFF_UPSTREAM_UNREACHABLE',
  UpstreamError: 'BFF_UPSTREAM_ERROR',
  UpstreamRedirect: 'BFF_UPSTREAM_REDIRECT',
  ClientClosed: 'BFF_CLIENT_CLOSED',
  ForeignOrigin: 'BFF_FOREIGN_ORIGIN',
} as const

export type BffErrorCode = typeof BffErrorCode[keyof typeof BffErrorCode]

const CODES = new Set<string>(Object.values(BffErrorCode))

export interface BffErrorData {
  code: BffErrorCode
  requestId?: string
  upstream?: string
  body?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function asBffData(value: unknown): BffErrorData | undefined {
  return isRecord(value) && typeof value.code === 'string' && CODES.has(value.code)
    ? value as unknown as BffErrorData
    : undefined
}

export function getBffErrorData(error: unknown): BffErrorData | undefined {
  if (!isRecord(error)) return undefined
  return asBffData(error.data) ?? (isRecord(error.data) ? asBffData(error.data.data) : undefined)
}

export function getBffErrorCode(error: unknown): BffErrorCode | undefined {
  return getBffErrorData(error)?.code
}

export function isBffError(error: unknown, code?: BffErrorCode): boolean {
  const found = getBffErrorCode(error)
  return found !== undefined && (code === undefined || found === code)
}
