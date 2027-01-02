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
  <b>Один прокси с белым списком вместо своего в каждом приложении.</b><br/>
  Nuxt-модуль для серверной половины BFF: браузер ходит в Nuxt-приложение, приложение ходит в бэкенды.
</div>

<div align="center">
  <a href="README.md">🇬🇧 English</a> · 🇷🇺 Русский · <a href="README.hy.md">🇦🇲 Հայերեն</a>
</div>

---

## Содержание

- [Возможности](#возможности)
- [Зачем это нужно](#зачем-это-нужно)
- [Установка](#установка)
- [Настройка](#настройка)
- [Запросы со страниц](#запросы-со-страниц)
- [Серверные роуты и хуки](#серверные-роуты-и-хуки)
- [Ошибки](#ошибки)
- [Кеш, повторы, лимит запросов, health](#кеш-повторы-лимит-запросов-health)
- [Что модуль сознательно не делает](#что-модуль-сознательно-не-делает)
- [Разработка](#разработка)

---

## Возможности

- Пробрасывает `/api/<resource>/...` в один или несколько бэкендов, и только для ресурсов, перечисленных в конфиге. Пустой список останавливает сборку, «разрешить всё» не бывает.
- Сначала декодирует путь, потом проверяет: `/%2e%2e/%2e%2e/admin/` получает `400` и не выходит за префикс бэкенда.
- Стримит тело в обе стороны. Multipart-загрузка доходит байт в байт, server-sent events приходят по кускам, тело запроса больше 1 МиБ не держится в памяти.
- Копирует заголовки по белому списку в каждую сторону. Куки, `Set-Cookie`, браузерный `X-Forwarded-For` и заголовки вроде `X-Powered-By` остаются на месте, пока их не включили в конфиге.
- Переписывает редиректы бэкенда на маршрут прокси и отказывает в редиректе на путь бэкенда за пределами префикса.
- Отвечает на упавший или медленный бэкенд `502`/`504` с постоянным `data.code` и подменяет тела `5xx` от бэкенда в продакшене.
- Повторяет `GET`/`HEAD`/`OPTIONS` при `502`/`503`/`504` и ошибках соединения, с учётом `Retry-After`.
- Кеширует анонимные `GET` в Nitro storage со stale-while-revalidate, ключ собирается из URL, `Accept` и `Accept-Language`.
- Лимит запросов на IP, сквозной request id, `Server-Timing`, health-эндпоинт для балансировщика.
- `useBff`, `useLazyBff` и `$bff` для страниц, при SSR с заголовками исходного запроса страницы.
- `bffFetch` и `proxyBffRequest` для собственных серверных роутов приложения: автоимпортом или по имени, `import { bffFetch } from '#bff'`.
- Nitro-хуки `bff:request`, `bff:response` и `bff:error` для слоя авторизации, логов и метрик.
- Адреса апстримов и статические заголовки меняются под окружение через `NUXT_BFF_UPSTREAMS_<NAME>_*` без пересборки.

## Зачем это нужно

Три приложения, три копии одного и того же прокси, три разных уровня внимательности: в одном
были и белый список, и фикс «сначала декодировать, потом проверять», в другом нет, и ни одно не
совпадало с другими в том, как вообще называть список разрешённых ресурсов. Этот модуль и есть
тот фикс, сделанный один раз.

Вторая версия закрывает то, чего не умела 1.x. 1.x читала любое тело запроса как строку UTF-8 и
отправляла его с `application/json`, поэтому загрузка файлов ломалась. Она буферизовала каждый
ответ, так что скачивания и потоки событий приходили только целиком. Она знала один бэкенд на
приложение, а серверному роуту, которому нужны данные бэкенда, приходилось писать свой `fetch` со
своим таймаутом и своей обработкой ошибок.

## Установка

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

`GET /api/balance/?page=2` теперь уходит на `http://localhost:8000/api/v1/cabinet/balance/?page=2`.
`GET /api/panel/` получает `404` без запроса в сеть.

Собранный сервер читает адрес бэкенда при старте, поэтому один образ подходит для всех окружений:

```bash
NUXT_BFF_UPSTREAMS_API_BASE_URL=http://api.internal:8000 node .output/server/index.mjs
```

## Настройка

Конфиг побольше, с двумя бэкендами:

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

Единственный апстрим монтируется на `basePath`. Если их несколько, каждый получает
`basePath/<name>`: здесь это `/api/main/orders/` и `/api/cms/pages/`. `route` задаёт маршрут
явно; два маршрута не могут пересекаться.

### Опции апстрима

| Опция | По умолчанию | Что делает |
|---|---|---|
| `baseURL` | `''` | Абсолютный `http(s)` URL. Пустым при сборке оставить можно; до установки запросы падают с `BFF_NOT_CONFIGURED`. |
| `prefix` | `''` | Добавляется перед каждым проброшенным путём. |
| `route` | см. выше | Точка монтирования в приложении. |
| `resources` | обязательно | Список имён или запись `name: true \| HttpMethod[]`. Каждое имя это один сегмент пути; `_bff` зарезервировано. |
| `methods` | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` | `HEAD` принимается везде, где принимается `GET`. |
| `timeout` | `15000` | мс на одну попытку, пока upstream не пришлёт заголовки; тело, в том числе поток, не обрывается. |
| `retry` | `{ attempts: 1 }` | `false`, число попыток или объект из раздела [Повторы](#повторы). |
| `headers` | `{}` | Добавляются к каждому запросу в апстрим. Только на сервере. |
| `forwardHeaders` | `[]` | Дополняют список заголовков запроса по умолчанию: `accept`, `accept-language`, `authorization`, `content-type`, `content-language`, `if-match`, `if-none-match`, `if-modified-since`, `if-unmodified-since`, `range`, `user-agent`. |
| `exposeHeaders` | `[]` | Дополняют список заголовков ответа по умолчанию: `accept-ranges`, `cache-control`, `content-disposition`, `content-language`, `content-range`, `content-type`, `etag`, `expires`, `last-modified`, `link`, `retry-after`, `vary`, `www-authenticate`. |
| `forwardCookies` | `false` | `true` для всего заголовка `Cookie` или список имён кук. |
| `forwardSetCookie` | `false` | Отдавать браузеру `Set-Cookie` от бэкенда. |
| `forwardClientIp` | `true` | Отправлять `X-Forwarded-For`, `-Proto` и `-Host`. |
| `trailingSlash` | `'preserve'` | `'always'` для URL в стиле Django, `'never'` чтобы убирать слеш. |
| `maxBodySize` | 10 МиБ | Тело больше получает `413`. |
| `cache` | `false` | `true` или опции, см. [Кеш](#кеш). |
| `rateLimit` | `false` | `{ max, window }`, см. [Лимит запросов](#лимит-запросов). |
| `maskServerErrors` | `'production'` | Подменять тела `5xx` от бэкенда: `'production'`, `'always'` или `'never'`. |
| `healthPath` | `''` | Путь под `prefix`, который запрашивает health-эндпоинт. |

`Host`, `Content-Length`, `Accept-Encoding`, `Cookie` и семейство `X-Forwarded-*` никогда не
копируются из браузера, что бы ни было в `forwardHeaders`. `Content-Encoding`, `Content-Length`,
`Set-Cookie` и `Location` никогда не копируются из бэкенда как есть: `fetch` уже распаковал
тело, а у последних двух свои опции.

### Опции модуля

| Опция | По умолчанию | Что делает |
|---|---|---|
| `basePath` | `'/api'` | База для маршрутов апстримов и для `$bff`. |
| `upstreams` | обязательно | Запись с опциями апстримов. |
| `requestIdHeader` | `'x-request-id'` | Корректный входящий id сохраняется, иначе генерируется UUID. `false` отключает. |
| `trustProxy` | `false` | Доверять `X-Forwarded-For`/`-Proto`/`-Host` входящего запроса. `true` значит один прокси перед приложением, число задаёт их количество: адресом клиента считается тот, что дописал внешний из них. Включать только за своим прокси. |
| `origins` | `[]` | Другие origin, страницы которых могут слать `POST`, `PUT`, `PATCH` и `DELETE` на этот сервер. Свой origin может всегда. Запрос браузера с любого другого origin, соседнего поддомена тоже, получает 403 `BFF_FOREIGN_ORIGIN`; клиент без `Origin` и `Sec-Fetch-Site`, например сервер, проходит. `false` выключает проверку. |
| `serverTiming` | `false` | Добавляет `Server-Timing: upstream;dur=<ms>`. |
| `health` | `false` | `true` монтирует `GET <basePath>/_bff/health`, или передайте `{ route }`. |
| `client` | `{ forwardHeaders: ['accept-language', 'authorization', 'cookie'], forwardSetCookie: true }` | `false` отключает плагин и композаблы. |

### Переменные окружения

Nitro сопоставляет ключи `runtimeConfig` с переменными `NUXT_` в SNAKE_CASE, а модуль хранит
конфиг в `runtimeConfig.bff`. Переменная переопределяет только ключ, который есть в собранном
конфиге, поэтому в примере выше стоят заглушки `baseURL: ''` и `'x-api-key': ''`.

```bash
NUXT_BFF_UPSTREAMS_MAIN_BASE_URL=http://api.internal:8000
NUXT_BFF_UPSTREAMS_MAIN_HEADERS_X_API_KEY=secret
NUXT_BFF_UPSTREAMS_CMS_TIMEOUT=5000
```

## Запросы со страниц

`useBff` это `useFetch` с `baseURL`, равным `basePath`:

```vue
<script setup lang="ts">
const { data: packages, error } = await useBff<Package[]>('/packages/')
const { data: page } = await useLazyBff<Page>('/cms/pages/', { query: { slug: 'about' } })
</script>
```

`$bff` тот же клиент для обработчиков событий:

```ts
const { $bff } = useNuxtApp()
await $bff('/api-keys/', { method: 'POST', body: { name: 'ci' } })
```

При SSR `$fetch` на `/api` выполняется внутри серверного процесса и стартует без заголовков.
`$bff` копирует `accept-language`, `authorization` и `cookie` из запроса страницы
(`client.forwardHeaders`) и переносит `Set-Cookie` из этих вызовов в ответ страницы
(`client.forwardSetCookie`), так что сессия, обновлённая во время SSR, доходит до браузера.

Каждый неудачный вызов `$bff` вызывает хук `bff:error` у Nuxt-приложения:

```ts
// app/plugins/unauthorized.ts
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('bff:error', async ({ status }) => {
    if (status === 401) await nuxtApp.runWithContext(() => navigateTo('/login'))
  })
})
```

`isBffError`, `getBffErrorCode`, `getBffErrorData` и `BffErrorCode` импортируются автоматически:

```ts
if (isBffError(error.value, BffErrorCode.RateLimited)) retryLater()
```

## Серверные роуты и хуки

`bffFetch` вызывает апстрим из серверного роута и возвращает разобранное тело. Белый список здесь
не действует, путь пишется в коде; таймаут, повторы, статические заголовки, request id, хуки и
маскировка ошибок действуют. Из входящего запроса копируются `accept-language`, `authorization` и
`user-agent`, плюс настройки кук и IP клиента у апстрима (`forward: false` это выключает).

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

`4xx` от апстрима превращается в ошибку с тем же статусом, разобранное тело бэкенда лежит в
`data.body`. `upstream` можно не указывать, если апстрим один.

`proxyBffRequest` пробрасывает текущий запрос на путь, выбранный в коде:

```ts
// server/api/me.get.ts
export default defineEventHandler(event => proxyBffRequest(event, { path: '/users/me/' }))
```

На сервере также автоматически импортируются `getBffUpstream(name?)`, `getBffRequestId(event)`,
`createBffError(options)`.

| Хук | Когда вызывается | Что можно поменять |
|---|---|---|
| `bff:request` | до поиска в кеше и запроса в апстрим | `url`, `headers` |
| `bff:response` | до отправки заголовков браузеру | `status`, `headers` |
| `bff:error` | на каждую ошибку модуля | ничего, хук для отчётов |

Слой авторизации кладёт токен в запрос в `bff:request`. Поиск в кеше идёт после этого хука,
поэтому запрос, получивший здесь `Authorization`, не берётся из общего кеша и не попадает в него.
С [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils):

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

## Ошибки

У каждой ошибки модуля есть `data.code`, `data.requestId` и `data.upstream`. Сообщение это
фиксированный текст без хоста, пути и стека; в dev вместо него подробности. Ответы `4xx` от
апстрима проходят как есть, без `data.code`, поэтому ошибки валидации формы доходят до страницы
без изменений.

| `data.code` | Статус | Когда |
|---|---|---|
| `BFF_NOT_CONFIGURED` | 500 | `baseURL` пустой во время работы |
| `BFF_RESOURCE_NOT_ALLOWED` | 404 | первого сегмента пути нет в `resources` |
| `BFF_INVALID_PATH` | 400 | точечный сегмент, закодированный слеш или сломанное процентное кодирование |
| `BFF_METHOD_NOT_ALLOWED` | 405 | метод не разрешён для ресурса; разрешённые перечислены в `Allow` |
| `BFF_BODY_TOO_LARGE` | 413 | тело больше `maxBodySize` |
| `BFF_RATE_LIMITED` | 429 | лимит исчерпан; выставлен `Retry-After` |
| `BFF_UPSTREAM_TIMEOUT` | 504 | нет ответа за `timeout` |
| `BFF_UPSTREAM_UNREACHABLE` | 502 | соединение отклонено, ошибка DNS, разрыв |
| `BFF_UPSTREAM_ERROR` | статус бэкенда | замаскированный `5xx` бэкенда или любой не-2xx в `bffFetch` |
| `BFF_UPSTREAM_REDIRECT` | 502 | редирект на путь бэкенда за пределами `prefix` |
| `BFF_CLIENT_CLOSED` | 499 | браузер отключился; запрос в апстрим тоже прерван |

## Кеш, повторы, лимит запросов, health

### Кеш

По умолчанию выключен. Когда включён, ответ сохраняется, только если выполнено всё сразу: метод
`GET`, у исходящего запроса после `bff:request` нет `Authorization` и `Cookie`, бэкенд ответил `200`
без `Set-Cookie`, и в его `Cache-Control` нет `private`, `no-store`, `no-cache`. Время жизни равно
`maxAge` или `s-maxage`/`max-age` бэкенда, если оно короче. Записи больше `maxEntrySize` (1 МиБ)
не сохраняются. Заголовок ответа `x-bff-cache` показывает `HIT`, `STALE`, `MISS` или `BYPASS`.

Одна запись общая для всех, поэтому запрос, который пробрасывает любой другой заголовок браузера,
идёт мимо кэша, если этот заголовок не назван в `cache.varyHeaders`. Ответ, у которого в `Vary`
есть заголовок не из ключа, не сохраняется, как и `text/event-stream`.

Записи уходят в точку монтирования Nitro storage из `cache.storage` (по умолчанию `cache`). Для
нескольких экземпляров сервера укажите общее хранилище:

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

### Повторы

По умолчанию одна дополнительная попытка для `GET`, `HEAD` и `OPTIONS` при `502`, `503`, `504` и
ошибках соединения. Пауза начинается с 250 мс и удваивается до 2000 мс; `Retry-After` от бэкенда
её заменяет, с тем же потолком. Таймаут не повторяется без `onTimeout: true`: таймаут 15 с с одним
повтором означает ожидание 30 с. Тело запроса больше 1 МиБ стримится и не повторяется никогда.

```ts
retry: { attempts: 2, delay: 200, maxDelay: 1000, methods: ['GET'], statusCodes: [503], onTimeout: false }
```

### Лимит запросов

`rateLimit: { max: 120, window: 60_000 }` пропускает 120 запросов в минуту с одного IP на апстрим
и выставляет `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`. Счётчик живёт в памяти
одного серверного процесса: при трёх экземплярах за балансировщиком клиент получит до 360. За
обратным прокси включите `trustProxy: true`, иначе у всех клиентов будет один IP прокси.

### Health

`health: true` монтирует `GET /api/_bff/health`. Эндпоинт запрашивает `healthPath` у каждого
апстрима, где он задан, с таймаутом не больше 5 с, и отвечает `200`, если все живы, иначе `503`.
В отчёте только имена и коды статуса, без URL:

```json
{ "status": "degraded", "upstreams": { "main": { "status": "ok", "statusCode": 200, "duration": 12 }, "cms": { "status": "down", "duration": 5001 } } }
```

## Что модуль сознательно не делает

Ни логина, ни логаута, ни сессии, ни хранения токенов. У этого свой жизненный цикл и свои решения
о том, где лежит токен; если пристегнуть это к прокси, три приложения получат три чуть разные
половинчатые реализации. Модуль сессии выставляет `Authorization` в `bff:request`, как в примере
выше.

Нет проксирования WebSocket: запросы на upgrade не пробрасываются. Нет CORS-заголовков: браузер
обращается к тому же origin, с которого пришли страницы. Нет общего лимита запросов между
экземплярами.

## Разработка

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test        # unit, integration and e2e
pnpm run test:unit   # without the Nuxt build
pnpm run test:e2e    # builds tests/e2e/fixtures/basic
```

Пакет поставляет сборку `src/` в `dist/`.
В `src/runtime/shared/` нет импортов Nuxt и h3, этот код покрыт `tests/unit/`.
`src/runtime/server/core/` это прокси на чистом h3, куда Nitro передаётся параметром; его проверяет
`tests/integration/` на настоящих HTTP-серверах. `src/runtime/server/nitro.ts`, обработчики и
`src/runtime/app/` подключают его к Nitro и Nuxt; `tests/e2e/` собирает Nuxt-приложение с модулем
и проверяет прокси, переменные окружения, хуки, `bffFetch` и `useBff` при SSR.

---

<div align="center">
  <sub>© 2024 - 2026 Anidzen Labs. Innovation through simplicity.</sub><br/>
  <sub>Built by <a href="https://vahe-sargsyan.com/">w33bvGL</a></sub>
</div>
