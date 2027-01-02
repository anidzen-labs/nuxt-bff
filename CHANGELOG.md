# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [2.4.0] - 2027-01-02

### Added

- `#bff`: the server utilities by name, `import { bffFetch } from '#bff'`, typed in every part of the app, tests of server files included.

### Fixed

- The package no longer declares `#imports` in its types. Where it was installed through a symbolic link, that declaration replaced the one of the app, and `defineEventHandler` or `createError` from `#imports` failed with TS2305.

## [2.3.0] - 2026-12-29

### Security

- The shared cache is bypassed for a request that forwards a header outside the cache key, as `x-api-key` or a custom session header: one caller could be served the answer of another.
- An answer whose `Vary` names a forwarded header outside the key is not stored; the key carries `x-forwarded-host` and `x-forwarded-proto`.
- With `trustProxy` the rate limit counts the address the proxy appended. It counted the first entry of `X-Forwarded-For`, which the client writes.
- The page's cookie and `Authorization` are no longer added to a `$bff` call to another host during SSR.

### Added

- `trustProxy` takes the number of proxies in front of the app.

### Fixed

- A `Location` of an upstream whose `baseURL` has a path kept that path, or became a `502`.
- `$bff` follows `app.baseURL` of an app mounted under a path.
- A cached upstream no longer reads an answer over `maxEntrySize` or an event stream whole into memory.

### Changed

- Needs Node 22 or newer. Built against Nuxt 4.7.

## [2.2.1] - 2026-12-04

### Fixed

- `bffFetch` forwards the headers the app names in `forwardHeaders` of an upstream, not only `accept-language`, `authorization` and `user-agent`. A sign-in through `nuxt-auth` lost the client hints (`Sec-CH-UA-*`) the app asked for, so the API could not tell Windows 11 or the model of a phone. Other headers of the page request (`if-match`, `range`) still stay behind.

## [2.2.0] - 2026-11-26

### Security

- `POST`, `PUT`, `PATCH` and `DELETE` from a page of another origin get 403 `BFF_FOREIGN_ORIGIN`, on the proxy and on the own server routes of the app. `SameSite=Lax` cookies do not stop a sibling subdomain, which a browser counts as the same site: a page on `landing.example.com` could change data in `app.example.com` as the person signed in there. The check reads `Sec-Fetch-Site` and `Origin`; a client that sends neither, like a server, passes.

### Added

- `origins`: other origins whose pages may change data, `false` turns the check off.

## [2.1.3] - 2026-11-20

### Fixed

- `$bff` is typed as the `$Fetch` of `ofetch`, not the one of Nitro. Every call matched its path against all the server routes of the app to guess the answer, and a big app hit "Excessive stack depth" in `vue-tsc` at a call that had nothing wrong with it. The upstreams are a catch all, so the guess never named a real answer: give it with `$bff<T>()`. `ofetch` is a dependency now.

## [2.1.2] - 2026-11-20

### Fixed

- `timeout` limits the wait for the headers of the upstream, not the whole body. A server sent events stream that ran longer than the timeout was cut in the middle with no error the client could see.

## [2.1.1] - 2026-09-15

### Fixed

- `2.1.0` never actually published: its `publish` job only wrote `.npmrc`, without installing
  dependencies first, so `npm publish`'s new `prepack` step (`nuxt-module-build build`) failed
  with `nuxt-module-build: not found`. `publish` now reuses the shared install step, and only
  writes the private-registry `.npmrc` entries after it, so the build's own tools are present
  when `prepack` runs.

## [2.1.0] - 2026-09-15

### Changed

- The package now publishes a built `dist/` (via `@nuxt/module-builder`) instead of raw `src/`
  TypeScript. Every consuming app had to add `nitro.esbuild.exclude` to its own `nuxt.config.ts`
  just to get Nitro to transform this module's server code — Nitro doesn't transform
  `node_modules` by default, and this package shipped un-transpiled TS there. That workaround is
  no longer needed and can be removed from consumers.
- CI gained a `build` job (`nuxt-module-build build`), required before `publish` and
  `release:cut` so a build failure blocks the tag instead of only surfacing at publish time.

## [2.0.3] - 2026-09-14

### Fixed

- `npm publish` reaches the intended registry.

## [2.0.2] - 2026-09-14

### Changed

- CI/CD and documentation only: pinned `release:cut` to `glab release create` instead of the
  deprecated `release-cli`, marked `publish` and `release:cut` `interruptible: false`, added
  `.markdownlint.json` and this changelog. No runtime behavior changed; see `2.0.3` for the
  registry bug this release still had.

## [2.0.1] - 2026-09-14

### Removed

- The deprecated 1.x top-level options (`apiBase`, `apiPrefix`, `timeout`, `proxy`) and the
  compatibility layer that mapped them onto a `default` upstream. A config still using the 1.x
  shape now fails validation instead of running with a deprecation warning. Move it into
  `upstreams.<name>` as described in the 2.0.0 entry below.

## [2.0.0] - 2026-09-13

### Changed

- Rewrote the proxy to support multiple named upstreams instead of one fixed backend, each
  mounted at its own route under `basePath`.
- Bodies are streamed both ways instead of buffered: multipart uploads and server-sent events
  pass through unmodified, and request bodies over 1 MiB are no longer held in memory.
- The request `Content-Type` now comes from the browser instead of always being sent as
  `application/json`.
- Errors carry a stable `data.code` and are logged in production as well as in dev; 1.x sent the
  same `Server error. Please try again later.` message for every failure and logged only in dev.
- `HEAD` is now accepted wherever `GET` is.
- Requires Nuxt 4.2 or newer.

### Deprecated

- The 1.x config shape (`apiBase`, `apiPrefix`, `timeout`, `proxy.resources`, `proxy.methods`)
  still worked and logged a deprecation warning at build, mapped onto an upstream named
  `default`. Removed in 2.0.1.

## [1.0.1] - 2026-09-13

### Fixed

- The publish job called `pnpm publish`, but the pipeline never installed pnpm, so every publish
  failed. It now runs through `npm publish`.

## [1.0.0] - 2026-09-13

### Added

- Initial release: a single-backend allowlisted proxy under `bff.apiBase`/`bff.apiPrefix`, with
  an allowlist of resources and methods, JSON request bodies read as UTF-8 strings and re-sent as
  `application/json`, and responses buffered before forwarding.
