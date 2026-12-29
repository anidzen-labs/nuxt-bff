import { createError, isError, type H3Error } from 'h3'
import { BffErrorCode, type BffErrorData } from '../../shared/errors'

const PUBLIC_MESSAGES: Record<BffErrorCode, string> = {
  BFF_NOT_CONFIGURED: 'The API is not configured.',
  BFF_METHOD_NOT_ALLOWED: 'Method not allowed.',
  BFF_RESOURCE_NOT_ALLOWED: 'Not found.',
  BFF_INVALID_PATH: 'Invalid path.',
  BFF_BODY_TOO_LARGE: 'Request body is too large.',
  BFF_RATE_LIMITED: 'Too many requests.',
  BFF_UPSTREAM_TIMEOUT: 'The API did not respond in time.',
  BFF_UPSTREAM_UNREACHABLE: 'The API is unreachable.',
  BFF_UPSTREAM_ERROR: 'The API failed to process the request.',
  BFF_UPSTREAM_REDIRECT: 'The API redirected to a location this app does not expose.',
  BFF_CLIENT_CLOSED: 'The client closed the connection.',
  BFF_FOREIGN_ORIGIN: 'A page of another origin may not change data here.',
}

const STATUS_MESSAGES: Partial<Record<number, string>> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  413: 'Content Too Large',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

export interface BffErrorOptions {
  statusCode: number
  code: BffErrorCode
  requestId?: string
  upstream?: string
  body?: unknown
  devMessage?: string
  dev?: boolean
  cause?: unknown
}

export function createBffError(options: BffErrorOptions): H3Error<BffErrorData> {
  const data: BffErrorData = { code: options.code }
  if (options.requestId) data.requestId = options.requestId
  if (options.upstream) data.upstream = options.upstream
  if (options.body !== undefined) data.body = options.body

  return createError<BffErrorData>({
    statusCode: options.statusCode,
    statusMessage: STATUS_MESSAGES[options.statusCode] ?? 'Error',
    message: options.dev && options.devMessage ? options.devMessage : PUBLIC_MESSAGES[options.code],
    data,
    cause: options.cause,
  })
}

export function toH3Error(error: unknown, fallback: Omit<BffErrorOptions, 'statusCode' | 'code'>): H3Error {
  if (isError(error)) return error
  return createBffError({
    ...fallback,
    statusCode: 500,
    code: BffErrorCode.UpstreamError,
    devMessage: error instanceof Error ? error.message : String(error),
    cause: error,
  })
}
