import { createServer, request, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface RunningServer {
  url: string
  close: () => Promise<void>
}

export async function listen(listener: RequestListener): Promise<RunningServer & { server: Server }> {
  const server = createServer(listener)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    server,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    }),
  }
}

export interface RecordedRequest {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: Buffer
}

export type UpstreamHandler = (req: RecordedRequest, res: ServerResponse) => void | Promise<void>

/** A fake backend that records every request it receives. */
export async function startUpstream(handler: UpstreamHandler) {
  const requests: RecordedRequest[] = []
  const running = await listen(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const recorded = { method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) }
    requests.push(recorded)
    try {
      await handler(recorded, res)
    }
    catch (error) {
      res.statusCode = 599
      res.end(String(error))
    }
  })
  return { ...running, requests }
}

export function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}

/**
 * Sends `path` exactly as written. `fetch()` runs the WHATWG URL parser first, which turns
 * `%2e%2e` into `..` and collapses it, so a traversal attempt never leaves the client.
 */
export function rawRequest(baseUrl: string, path: string, method = 'GET'): Promise<{ status: number, body: string }> {
  const { hostname, port } = new URL(baseUrl)
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path, method }, async (res) => {
      const chunks: Buffer[] = []
      for await (const chunk of res) chunks.push(chunk as Buffer)
      resolve({ status: res.statusCode!, body: Buffer.concat(chunks).toString() })
    })
    req.on('error', reject)
    req.end()
  })
}

/** A URL nothing listens on: bind a port, then release it. */
export async function unusedUrl(): Promise<string> {
  const running = await listen(() => {})
  await running.close()
  return running.url
}
