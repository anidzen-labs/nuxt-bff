import type { IncomingMessage } from 'node:http'
import { getRequestHeader, getRequestWebStream, readRawBody, type H3Event } from 'h3'

export class BodyTooLargeError extends Error {
  override name = 'BodyTooLargeError'
}

export interface ProxyBody {
  body: BodyInit | undefined
  replayable: boolean
}

export const BUFFER_LIMIT = 1024 * 1024

const BODYLESS = new Set(['GET', 'HEAD'])

function isSocketRequest(req: IncomingMessage): boolean {
  return !('__unenv__' in req) && !('body' in req) && !('rawBody' in req) && typeof req.on === 'function'
}

function readSocketLimited(req: IncomingMessage, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0

    function cleanup() {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
    }
    function onData(chunk: Buffer) {
      size += chunk.byteLength
      if (size > limit) {
        cleanup()
        req.resume()
        reject(new BodyTooLargeError(`Body exceeds ${limit} bytes.`))
        return
      }
      chunks.push(chunk)
    }
    function onEnd() {
      cleanup()
      const merged = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      resolve(merged)
    }
    function onError(error: Error) {
      cleanup()
      reject(error)
    }

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
  })
}

export async function readProxyBody(event: H3Event, maxBodySize: number): Promise<ProxyBody> {
  if (BODYLESS.has(event.method)) return { body: undefined, replayable: true }

  const lengthHeader = getRequestHeader(event, 'content-length')
  const declared = lengthHeader === undefined ? undefined : Number(lengthHeader)
  const chunked = /chunked/i.test(getRequestHeader(event, 'transfer-encoding') ?? '')

  if (declared !== undefined && declared > maxBodySize) {
    throw new BodyTooLargeError(`Content-Length ${declared} exceeds ${maxBodySize} bytes.`)
  }

  const req = event.node?.req
  const socket = req ? isSocketRequest(req) : false

  if (declared === 0 || (socket && declared === undefined && !chunked)) return { body: undefined, replayable: true }

  if (declared !== undefined && declared > BUFFER_LIMIT) {
    const stream = getRequestWebStream(event) as ReadableStream<Uint8Array> | undefined
    return { body: stream, replayable: stream === undefined }
  }

  if (socket && req) {
    const bytes = await readSocketLimited(req, maxBodySize)
    return { body: bytes.byteLength ? bytes : undefined, replayable: true }
  }

  const raw = await readRawBody(event, false)
  if (!raw?.byteLength) return { body: undefined, replayable: true }
  if (raw.byteLength > maxBodySize) throw new BodyTooLargeError(`Body exceeds ${maxBodySize} bytes.`)
  return { body: new Uint8Array(raw), replayable: true }
}

export type BoundedRead
  = | { bytes: Uint8Array, stream?: undefined }
    | { bytes?: undefined, stream: ReadableStream<Uint8Array> }

export async function readUpTo(source: ReadableStream<Uint8Array> | null, limit: number): Promise<BoundedRead> {
  if (!source) return { bytes: new Uint8Array() }
  const reader = source.getReader()
  const chunks: Uint8Array[] = []
  let size = 0

  while (size <= limit) {
    const { done, value } = await reader.read()
    if (done) return { bytes: new Uint8Array(Buffer.concat(chunks)) }
    chunks.push(value)
    size += value.byteLength
  }

  return {
    stream: new ReadableStream<Uint8Array>({
      async pull(controller) {
        const buffered = chunks.shift()
        if (buffered) return controller.enqueue(buffered)
        const { done, value } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      },
      cancel: reason => reader.cancel(reason),
    }),
  }
}
