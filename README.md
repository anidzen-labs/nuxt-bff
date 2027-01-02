<div align="center">
  <img src="https://raw.githubusercontent.com/anidzen-labs/Design-assets/main/anidzen/TRANSPARENT_WHITE_RING.png" height="144px" alt="Anidzen Labs">
  <h1>
    @anidzen/nuxt-bff
  </h1>
</div>

<div align="center">

  <a href="https://github.com/anidzen-labs/nuxt-bff/actions/workflows/ci.yml">
    <img src="https://github.com/anidzen-labs/nuxt-bff/actions/workflows/ci.yml/badge.svg" alt="CI/CD"/>
  </a>
  <img src="https://img.shields.io/badge/Nuxt-4.2+-00DC82?style=flat-square&logo=nuxtdotjs&logoColor=white" alt="Nuxt 4.2+"/>
  <img src="https://img.shields.io/badge/License-AGPL--3.0-lightgrey?style=flat-square" alt="License"/>

</div>

<div align="center">
  <b>One allowlisted proxy instead of a different one in every app.</b><br/>
  Nuxt module for the server half of a BFF: the browser talks to the Nuxt app, the app talks to the backends.
</div>

<div align="center">
  🇬🇧 English · <a href="README.ru.md">🇷🇺 Русский</a> · <a href="README.hy.md">🇦🇲 Հայերեն</a>
</div>

---

## Table of contents

- [Features](#features)
- [Why this exists](#why-this-exists)
- [Install](#install)
- [Configuration](#configuration)
- [Calling the API from pages](#calling-the-api-from-pages)
- [Server routes and hooks](#server-routes-and-hooks)
- [Errors](#errors)
- [Cache, retries, rate limit, health](#cache-retries-rate-limit-health)
- [What this deliberately doesn't do](#what-this-deliberately-doesnt-do)
- [Development](#development)

---

## Features

- Forwards `/api/<resource>/...` to one or several backends, only for resources named in config. An empty list fails the build instead of allowing everything.
- Decodes the path before checking it: `/%2e%2e/%2e%2e/admin/` gets a `400`, it does not walk out of the backend prefix.
- Streams bodies both ways. Multipart uploads arrive byte for byte, server-sent events arrive chunk by chunk, request bodies over 1 MiB are not held in memory.
- Copies an allowlist of headers in each direction. Cookies, `Set-Cookie`, the browser's `X-Forwarded-For` and headers like `X-Powered-By` stay behind unless configured.
- Rewrites backend redirects onto the proxy route and refuses a redirect to a backend path outside the prefix.
- Answers a dead or slow backend with `502`/`504` and a stable `data.code`, and replaces backend `5xx` bodies in production.
- Retries `GET`/`HEAD`/`OPTIONS` on `502`/`503`/`504` and connection errors, respecting `Retry-After`.
- Caches anonymous `GET`s in Nitro storage, with stale-while-revalidate, keyed by URL, `Accept` and `Accept-Language`.
- Rate limit per IP, request id propagation, `Server-Timing`, a health endpoint for load balancers.
- `useBff`, `useLazyBff` and `$bff` for pages, with the page request's headers forwarded during SSR.
- `bffFetch` and `proxyBffRequest` for the app's own server routes, auto-imported or by name: `import { bffFetch } from '#bff'`.
- `bff:request`, `bff:response` and `bff:error` Nitro hooks for an auth layer, logging or metrics.
- Upstream URLs and static headers can be changed per environment through `NUXT_BFF_UPSTREAMS_<NAME>_*`, without a rebuild.

## Why this exists

Three apps, three copies of the same proxy, three different levels of care: one had the
allowlist and the decode-before-inspect fix, one didn't, and none of them agreed on what the
allowed resource list should even be called. This module is that fix, written once.

Version 2 covers what 1.x could not do. 1.x read every request body as a UTF-8 string and sent
it as `application/json`, so file uploads broke. It buffered every response, so downloads and
event streams arrived only when they were finished. It knew one backend per app, and a server
route that needed data from the backend had to build its own `fetch` with its own timeout and
its own error handling.

## Install

```bash
pnpm add @anidzen/nuxt-bff
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-bff'],
  bff: {
    upstreams: {
      api: {
        baseURL: 'http://localhost:8000',
        prefix: '/api/v1/cabinet',
        resources: ['api-keys', 'applications', 'balance', 'notifications', 'packages'],
        trailingSlash: 'always',
      },
    },
  },
})
```

`GET /api/balance/?page=2` now reaches `http://localhost:8000/api/v1/cabinet/balance/?page=2`.
`GET /api/panel/` gets a `404` without a network call.

The built server reads the backend address at start, so one image works for every environment:

```bash
NUXT_BFF_UPSTREAMS_API_BASE_URL=http://api.internal:8000 node .output/server/index.mjs
```

## Configuration

A larger setup with two backends:

```ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-bff'],
  bff: {
    basePath: '/api',
    trustProxy: true,
    health: true,
    upstreams: {
      main: {
        baseURL: '', // NUXT_BFF_UPSTREAMS_MAIN_BASE_URL
        prefix: '/api/v1',
        resources: {
          orders: true, // every method in `methods`
          faq: ['GET'], // read-only
        },
        headers: { 'x-api-key': '' }, // NUXT_BFF_UPSTREAMS_MAIN_HEADERS_X_API_KEY
        forwardCookies: ['sessionid'],
        rateLimit: { max: 120, window: 60_000 },
        healthPath: '/health/',
      },
      cms: {
        baseURL: 'https://cms.example.com',
        resources: ['pages', 'menus'],
        methods: ['GET'],
        cache: { maxAge: 300, staleMaxAge: 3600 },
      },
    },
  },
})
```

With one upstream its route is `basePath`. With several, each one is mounted at
`basePath/<name>`: here `/api/main/orders/` and `/api/cms/pages/`. `route` sets it explicitly;
two routes may not overlap.

### Upstream options

| Option | Default | Notes |
|---|---|---|
| `baseURL` | `''` | Absolute `http(s)` URL. Empty at build time is allowed; requests fail with `BFF_NOT_CONFIGURED` until it is set. |
| `prefix` | `''` | Put in front of every forwarded path. |
| `route` | see above | Mount point in the app. |
| `resources` | required | List of names, or a record `name: true \| HttpMethod[]`. One path segment each; `_bff` is reserved. |
| `methods` | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` | `HEAD` is accepted wherever `GET` is. |
| `timeout` | `15000` | ms per attempt until the upstream sends its headers; a body, a stream included, is not cut. |
| `retry` | `{ attempts: 1 }` | `false`, a number of attempts, or the object described in [Retries](#retries). |
| `headers` | `{}` | Added to every upstream request. Server-only. |
| `forwardHeaders` | `[]` | Added to the default request list: `accept`, `accept-language`, `authorization`, `content-type`, `content-language`, `if-match`, `if-none-match`, `if-modified-since`, `if-unmodified-since`, `range`, `user-agent`. |
| `exposeHeaders` | `[]` | Added to the default response list: `accept-ranges`, `cache-control`, `content-disposition`, `content-language`, `content-range`, `content-type`, `etag`, `expires`, `last-modified`, `link`, `retry-after`, `vary`, `www-authenticate`. |
| `forwardCookies` | `false` | `true` for the whole `Cookie` header, or a list of cookie names. |
| `forwardSetCookie` | `false` | Pass the backend's `Set-Cookie` to the browser. |
| `forwardClientIp` | `true` | Send `X-Forwarded-For`, `-Proto` and `-Host`. |
| `trailingSlash` | `'preserve'` | `'always'` for Django-style URLs, `'never'` to strip. |
| `maxBodySize` | 10 MiB | Larger request bodies get `413`. |
| `cache` | `false` | `true` or options, see [Cache](#cache). |
| `rateLimit` | `false` | `{ max, window }`, see [Rate limit](#rate-limit). |
| `maskServerErrors` | `'production'` | Replace backend `5xx` bodies: `'production'`, `'always'` or `'never'`. |
| `healthPath` | `''` | Path under `prefix` the health endpoint requests. |

`Host`, `Content-Length`, `Accept-Encoding`, `Cookie` and the `X-Forwarded-*` family are never
copied from the browser, whatever `forwardHeaders` says. `Content-Encoding`,
`Content-Length`, `Set-Cookie` and `Location` are never copied from the backend as they are:
`fetch` has already decoded the body, and the last two have their own options.

### Module options

| Option | Default | Notes |
|---|---|---|
| `basePath` | `'/api'` | Base for upstream routes and for `$bff`. |
| `upstreams` | required | Record of upstream options. |
| `requestIdHeader` | `'x-request-id'` | A valid incoming id is kept, otherwise a UUID is generated. `false` turns it off. |
| `trustProxy` | `false` | Trust `X-Forwarded-For`/`-Proto`/`-Host` from the incoming request. `true` means one proxy in front of the app, a number means that many: the client address is the one the outermost of them appended. Turn on only behind a proxy you control. |
| `origins` | `[]` | Other origins whose pages may send `POST`, `PUT`, `PATCH` and `DELETE` to this server. Its own origin always may. A browser request from any other origin, a sibling subdomain included, gets 403 `BFF_FOREIGN_ORIGIN`; a client that sends neither `Origin` nor `Sec-Fetch-Site`, like a server, passes. `false` turns the check off. |
| `serverTiming` | `false` | Adds `Server-Timing: upstream;dur=<ms>`. |
| `health` | `false` | `true` mounts `GET <basePath>/_bff/health`, or pass `{ route }`. |
| `client` | `{ forwardHeaders: ['accept-language', 'authorization', 'cookie'], forwardSetCookie: true }` | `false` skips the plugin and composables. |

### Environment variables

Nitro maps `runtimeConfig` keys to `NUXT_` variables in SNAKE_CASE, and the module stores its
config under `runtimeConfig.bff`. A variable overrides only a key that exists in the built config,
which is why the example above keeps `baseURL: ''` and `'x-api-key': ''` as placeholders.

```bash
NUXT_BFF_UPSTREAMS_MAIN_BASE_URL=http://api.internal:8000
NUXT_BFF_UPSTREAMS_MAIN_HEADERS_X_API_KEY=secret
NUXT_BFF_UPSTREAMS_CMS_TIMEOUT=5000
```

## Calling the API from pages

`useBff` is `useFetch` with `baseURL` set to `basePath`:

```vue
<script setup lang="ts">
const { data: packages, error } = await useBff<Package[]>('/packages/')
const { data: page } = await useLazyBff<Page>('/cms/pages/', { query: { slug: 'about' } })
</script>
```

`$bff` is the same client for event handlers:

```ts
const { $bff } = useNuxtApp()
await $bff('/api-keys/', { method: 'POST', body: { name: 'ci' } })
```

During SSR a `$fetch` to `/api` runs inside the server process and starts with no headers. `$bff`
copies `accept-language`, `authorization` and `cookie` from the page request (`client.forwardHeaders`),
and copies `Set-Cookie` from those calls onto the page response (`client.forwardSetCookie`), so a
session refreshed during SSR reaches the browser.

Every failed `$bff` call fires `bff:error` on the Nuxt app:

```ts
// app/plugins/unauthorized.ts
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('bff:error', async ({ status }) => {
    if (status === 401) await nuxtApp.runWithContext(() => navigateTo('/login'))
  })
})
```

`isBffError`, `getBffErrorCode`, `getBffErrorData` and `BffErrorCode` are auto-imported:

```ts
if (isBffError(error.value, BffErrorCode.RateLimited)) retryLater()
```

## Server routes and hooks

`bffFetch` calls an upstream from a server route and returns the parsed body. The allowlist does
not apply, since the path is written in code; timeout, retries, static headers, the request id,
hooks and error masking do. It copies `accept-language`, `authorization` and `user-agent` from
the incoming request, plus the upstream's cookie and client IP settings (`forward: false` turns
that off).

```ts
// server/api/dashboard.get.ts
export default defineEventHandler(async (event) => {
  const [user, balance] = await Promise.all([
    bffFetch<User>(event, '/users/me/', { upstream: 'main' }),
    bffFetch<Balance>(event, '/balance/', { upstream: 'main', query: { currency: 'AMD' } }),
  ])
  return { user, balance }
})
```

An upstream `4xx` becomes an error with the same status and the parsed backend body in `data.body`.
`upstream` can be omitted when only one is configured.

`proxyBffRequest` forwards the current request to a path chosen in code:

```ts
// server/api/me.get.ts
export default defineEventHandler(event => proxyBffRequest(event, { path: '/users/me/' }))
```

Also auto-imported on the server: `getBffUpstream(name?)`, `getBffRequestId(event)`,
`createBffError(options)`.

| Hook | Runs | Context you can change |
|---|---|---|
| `bff:request` | before the cache lookup and the upstream call | `url`, `headers` |
| `bff:response` | before headers are sent to the browser | `status`, `headers` |
| `bff:error` | for every error the module raises | nothing, for reporting |

An auth layer puts the token on the request in `bff:request`. The cache lookup runs after this
hook, so a request that gains `Authorization` here is never served from or stored in the shared
cache. With [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils):

```ts
// server/plugins/bff-auth.ts
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('bff:request', async (ctx) => {
    const session = await getUserSession(ctx.event)
    if (session.secure?.accessToken) ctx.headers.set('authorization', `Bearer ${session.secure.accessToken}`)
  })

  nitroApp.hooks.hook('bff:error', ({ error, upstream, requestId }) => {
    console.warn(`[${requestId}] ${upstream?.name ?? 'bff'} -> ${error.statusCode}`)
  })
})
```

## Errors

Every error the module raises has `data.code`, `data.requestId` and `data.upstream`. The message
is a fixed text that names no host, path or stack; in dev it is replaced by the detail.
Upstream `4xx` responses pass through as they are, without `data.code`, so form validation
errors reach the page unchanged.

| `data.code` | Status | When |
|---|---|---|
| `BFF_NOT_CONFIGURED` | 500 | `baseURL` is empty at runtime |
| `BFF_RESOURCE_NOT_ALLOWED` | 404 | the first path segment is not in `resources` |
| `BFF_INVALID_PATH` | 400 | a dot segment, an encoded slash or broken percent-encoding |
| `BFF_METHOD_NOT_ALLOWED` | 405 | the method is not allowed for the resource; `Allow` lists the allowed ones |
| `BFF_BODY_TOO_LARGE` | 413 | the body is over `maxBodySize` |
| `BFF_RATE_LIMITED` | 429 | the rate limit is used up; `Retry-After` is set |
| `BFF_UPSTREAM_TIMEOUT` | 504 | no response within `timeout` |
| `BFF_UPSTREAM_UNREACHABLE` | 502 | connection refused, DNS failure, reset |
| `BFF_UPSTREAM_ERROR` | backend status | a masked backend `5xx`, or any non-2xx from `bffFetch` |
| `BFF_UPSTREAM_REDIRECT` | 502 | a redirect to a backend path outside `prefix` |
| `BFF_CLIENT_CLOSED` | 499 | the browser disconnected; the upstream request is aborted too |

## Cache, retries, rate limit, health

### Cache

Off by default. When on, a response is stored only if all of these hold: the method is `GET`,
the outgoing request has no `Authorization` or `Cookie` after `bff:request` ran, the backend
answered `200` without `Set-Cookie`, and its `Cache-Control` has none of `private`, `no-store`,
`no-cache`. The TTL is `maxAge`, or the backend's `s-maxage`/`max-age` when that is shorter.
Entries over `maxEntrySize` (1 MiB) are not stored. The response header `x-bff-cache` shows
`HIT`, `STALE`, `MISS` or `BYPASS`.

One entry is shared by every caller, so a request that forwards any other header of the browser
bypasses the cache unless that header is named in `cache.varyHeaders`. An answer whose `Vary`
names a header outside the key is not stored, and neither is `text/event-stream`.

Entries go to the Nitro storage mount named in `cache.storage` (`cache` by default). For
several server instances, point it at shared storage:

```ts
export default defineNuxtConfig({
  nitro: {
    storage: { 'bff-cache': { driver: 'redis', url: process.env.REDIS_URL } },
  },
  bff: {
    upstreams: {
      cms: { baseURL: 'https://cms.example.com', resources: ['pages'], cache: { maxAge: 300, storage: 'bff-cache' } },
    },
  },
})
```

### Retries

One extra attempt by default, for `GET`, `HEAD` and `OPTIONS`, on `502`, `503`, `504` and
connection errors. The delay starts at 250 ms and doubles up to 2000 ms; a backend
`Retry-After` replaces it, capped at the same maximum. A timeout is not retried unless
`onTimeout: true`, because a 15 s timeout retried once is a 30 s wait. A request body over 1 MiB
is streamed and is never retried.

```ts
retry: { attempts: 2, delay: 200, maxDelay: 1000, methods: ['GET'], statusCodes: [503], onTimeout: false }
```

### Rate limit

`rateLimit: { max: 120, window: 60_000 }` allows 120 requests per client IP per minute per
upstream and sets `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. The counter lives
in the memory of one server process: with three instances behind a load balancer a client gets up
to 360. Behind a reverse proxy, set `trustProxy: true`, otherwise every client shares the proxy's IP.

### Health

`health: true` mounts `GET /api/_bff/health`. It requests `healthPath` on every upstream that has
one, with a timeout of 5 s at most, and answers `200` when all are up, `503` otherwise. The report
contains names and status codes, no URLs:

```json
{ "status": "degraded", "upstreams": { "main": { "status": "ok", "statusCode": 200, "duration": 12 }, "cms": { "status": "down", "duration": 5001 } } }
```

## What this deliberately doesn't do

No login, logout, session or token storage. That has its own lifecycle and its own opinions
about where tokens live; bolting it onto a proxy is how three apps end up with three slightly
different half-implementations. A session module sets `Authorization` in `bff:request`, as in
the example above.

No WebSocket proxying: upgrade requests are not forwarded. No CORS headers: the browser calls
the same origin that serves the pages. No shared rate limit across instances.

## Development

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test        # unit, integration and e2e
pnpm run test:unit   # without the Nuxt build
pnpm run test:e2e    # builds tests/e2e/fixtures/basic
```

The package ships the build of `src/` in `dist/`. `src/runtime/shared/`
has no Nuxt or h3 imports and is covered by `tests/unit/`. `src/runtime/server/core/` is the proxy
on plain h3 with Nitro passed in, tested in `tests/integration/` against real HTTP servers.
`src/runtime/server/nitro.ts`, the handlers and `src/runtime/app/` connect it to Nitro and Nuxt;
`tests/e2e/` builds a Nuxt app with the module and checks the proxy, the env overrides, the hooks,
`bffFetch` and `useBff` during SSR.

---

<div align="center">
  <sub>© 2024 - 2026 Anidzen Labs. Innovation through simplicity.</sub><br/>
  <sub>Built by <a href="https://vahe-sargsyan.com/">w33bvGL</a></sub>
</div>
