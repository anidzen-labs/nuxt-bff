const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export interface OriginRequest {
  method: string
  origin: string | undefined
  fetchSite: string | undefined
  self: string
  allowed: readonly string[]
}

export function normalizeOrigin(origin: string): string | undefined {
  try {
    const url = new URL(origin)
    return url.origin === 'null' ? undefined : url.origin
  }
  catch {
    return undefined
  }
}

export function isForeignWrite({ method, origin, fetchSite, self, allowed }: OriginRequest): boolean {
  if (!UNSAFE.has(method.toUpperCase()) || fetchSite === 'same-origin') return false
  if (origin === undefined || origin === '') return fetchSite === 'same-site' || fetchSite === 'cross-site'

  const from = normalizeOrigin(origin)
  return from === undefined || (from !== normalizeOrigin(self) && !allowed.includes(from))
}
