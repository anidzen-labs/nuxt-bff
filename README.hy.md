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
  <b>Մեկ սպիտակ ցուցակով պրոքսի՝ ամեն հավելվածում իր սեփականի փոխարեն։</b><br/>
  Nuxt-մոդուլ BFF-ի սերվերային կեսի համար. բրաուզերը դիմում է Nuxt հավելվածին, հավելվածը՝ բեքէնդներին։
</div>

<div align="center">
  <a href="README.md">🇬🇧 English</a> · <a href="README.ru.md">🇷🇺 Русский</a> · 🇦🇲 Հայերեն
</div>

---

## Բովանդակություն

- [Հնարավորություններ](#հնարավորություններ)
- [Ինչու է սա անհրաժեշտ](#ինչու-է-սա-անհրաժեշտ)
- [Տեղադրում](#տեղադրում)
- [Կարգավորում](#կարգավորում)
- [Հարցումներ էջերից](#հարցումներ-էջերից)
- [Սերվերային ռաութներ և հուկեր](#սերվերային-ռաութներ-և-հուկեր)
- [Սխալներ](#սխալներ)
- [Քեշ, կրկնումներ, հարցումների սահմանաչափ, health](#քեշ-կրկնումներ-հարցումների-սահմանաչափ-health)
- [Ինչ մոդուլը գիտակցաբար չի անում](#ինչ-մոդուլը-գիտակցաբար-չի-անում)
- [Մշակում](#մշակում)

---

## Հնարավորություններ

- Փոխանցում է `/api/<resource>/...` հարցումները մեկ կամ մի քանի բեքէնդի, միայն կոնֆիգում նշված ռեսուրսների համար։ Դատարկ ցուցակը կանգնեցնում է build-ը, «թույլատրել ամեն ինչ» տարբերակ չկա։
- Նախ վերծանում է ուղին, հետո ստուգում. `/%2e%2e/%2e%2e/admin/`-ը ստանում է `400` և դուրս չի գալիս բեքէնդի պրեֆիքսից։
- Մարմինը հոսքով է փոխանցում երկու ուղղությամբ։ Multipart ֆայլը հասնում է բայթ առ բայթ, server-sent events-ը գալիս են մաս-մաս, 1 ՄիԲ-ից մեծ հարցման մարմինը հիշողության մեջ չի պահվում։
- Վերնագրերը պատճենում է սպիտակ ցուցակով՝ յուրաքանչյուր ուղղությամբ։ Քուքիները, `Set-Cookie`-ը, բրաուզերի `X-Forwarded-For`-ը և `X-Powered-By`-ի նման վերնագրերը մնում են տեղում, քանի դեռ կոնֆիգում միացված չեն։
- Բեքէնդի ռեդիրեկտները վերագրում է պրոքսիի ռաութին և մերժում է ռեդիրեկտը դեպի պրեֆիքսից դուրս գտնվող ուղի։
- Չաշխատող կամ դանդաղ բեքէնդի դեպքում պատասխանում է `502`/`504`՝ կայուն `data.code`-ով, և prod-ում փոխարինում է բեքէնդի `5xx` մարմինները։
- Կրկնում է `GET`/`HEAD`/`OPTIONS` հարցումները `502`/`503`/`504`-ի և կապի սխալների դեպքում՝ հաշվի առնելով `Retry-After`-ը։
- Անանուն `GET`-երը քեշավորում է Nitro storage-ում stale-while-revalidate-ով, բանալին կազմվում է URL-ից, `Accept`-ից և `Accept-Language`-ից։
- Հարցումների սահմանաչափ ըստ IP-ի, request id-ի փոխանցում, `Server-Timing`, health էնդփոինթ բալանսավորողի համար։
- `useBff`, `useLazyBff` և `$bff` էջերի համար. SSR-ի ժամանակ փոխանցվում են էջի հարցման վերնագրերը։
- `bffFetch` և `proxyBffRequest` հավելվածի սեփական սերվերային ռաութների համար՝ ավտոներմուծմամբ կամ անունով, `import { bffFetch } from '#bff'`։
- `bff:request`, `bff:response` և `bff:error` Nitro հուկեր՝ լիազորման շերտի, լոգերի կամ մետրիկաների համար։
- Upstream-ների հասցեները և ստատիկ վերնագրերը փոխվում են ըստ միջավայրի `NUXT_BFF_UPSTREAMS_<NAME>_*` փոփոխականներով, առանց վերակառուցման։

## Ինչու է սա անհրաժեշտ

Երեք հավելված, նույն պրոքսիի երեք կրկնօրինակ, երեք տարբեր մակարդակի ուշադրություն. մեկում կար
և՛ սպիտակ ցուցակը, և՛ «նախ վերծանել, հետո ստուգել» ուղղումը, մյուսում՝ ոչ, և ոչ մեկը համաձայն
չէր մյուսների հետ, թե ինչպես պետք է կոչվի թույլատրված ռեսուրսների ցուցակը։ Այս մոդուլը հենց այդ
ուղղումն է՝ արված մեկ անգամ։

Երկրորդ տարբերակը լուծում է այն, ինչ 1.x-ը չէր կարողանում։ 1.x-ը հարցման ցանկացած մարմին
կարդում էր որպես UTF-8 տող և ուղարկում `application/json`-ով, ուստի ֆայլերի վերբեռնումը
կոտրվում էր։ Այն բուֆերացնում էր յուրաքանչյուր պատասխան, և ներբեռնումներն ու իրադարձությունների
հոսքերը հասնում էին միայն ամբողջությամբ ավարտվելուց հետո։ Այն մեկ հավելվածում ճանաչում էր մեկ
բեքէնդ, իսկ բեքէնդից տվյալ պահանջող սերվերային ռաութը ստիպված էր գրել իր `fetch`-ը՝ իր
timeout-ով և սխալների իր մշակմամբ։

## Տեղադրում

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

`GET /api/balance/?page=2`-ն այժմ հասնում է `http://localhost:8000/api/v1/cabinet/balance/?page=2`։
`GET /api/panel/`-ը ստանում է `404` առանց ցանց դուրս գալու։

Կառուցված սերվերը բեքէնդի հասցեն կարդում է մեկնարկի պահին, ուստի մեկ image-ը աշխատում է բոլոր միջավայրերում.

```bash
NUXT_BFF_UPSTREAMS_API_BASE_URL=http://api.internal:8000 node .output/server/index.mjs
```

## Կարգավորում

Ավելի մեծ կոնֆիգ՝ երկու բեքէնդով.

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

Միակ upstream-ը միանում է `basePath`-ին։ Եթե դրանք մի քանիսն են, յուրաքանչյուրը ստանում է
`basePath/<name>`. այստեղ՝ `/api/main/orders/` և `/api/cms/pages/`։ `route`-ը ռաութը նշում է
բացահայտ. երկու ռաութ չեն կարող համընկնել։

### Upstream-ի օպցիաներ

| Օպցիա | Լռելյայն | Ինչ է անում |
|---|---|---|
| `baseURL` | `''` | Բացարձակ `http(s)` URL։ Build-ի ժամանակ կարող է դատարկ լինել. մինչև նշելը հարցումներն ավարտվում են `BFF_NOT_CONFIGURED`-ով։ |
| `prefix` | `''` | Ավելացվում է յուրաքանչյուր փոխանցվող ուղուց առաջ։ |
| `route` | տե՛ս վերևում | Միացման կետը հավելվածում։ |
| `resources` | պարտադիր | Անունների ցուցակ կամ `name: true \| HttpMethod[]` գրառում։ Յուրաքանչյուր անուն ուղու մեկ սեգմենտ է. `_bff`-ը ամրագրված է։ |
| `methods` | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` | `HEAD`-ն ընդունվում է ամենուր, որտեղ ընդունվում է `GET`-ը։ |
| `timeout` | `15000` | մվ մեկ փորձի համար, մինչև upstream-ը ուղարկի header-ները, մարմինը, այդ թվում հոսքը, չի կտրվում։ |
| `retry` | `{ attempts: 1 }` | `false`, փորձերի թիվ կամ [Կրկնումներ](#կրկնումներ) բաժնի օբյեկտը։ |
| `headers` | `{}` | Ավելացվում են upstream-ի յուրաքանչյուր հարցմանը։ Միայն սերվերում։ |
| `forwardHeaders` | `[]` | Լրացնում են հարցման վերնագրերի լռելյայն ցուցակը. `accept`, `accept-language`, `authorization`, `content-type`, `content-language`, `if-match`, `if-none-match`, `if-modified-since`, `if-unmodified-since`, `range`, `user-agent`։ |
| `exposeHeaders` | `[]` | Լրացնում են պատասխանի վերնագրերի լռելյայն ցուցակը. `accept-ranges`, `cache-control`, `content-disposition`, `content-language`, `content-range`, `content-type`, `etag`, `expires`, `last-modified`, `link`, `retry-after`, `vary`, `www-authenticate`։ |
| `forwardCookies` | `false` | `true`՝ ամբողջ `Cookie` վերնագրի համար, կամ քուքիների անունների ցուցակ։ |
| `forwardSetCookie` | `false` | Բրաուզերին փոխանցել բեքէնդի `Set-Cookie`-ը։ |
| `forwardClientIp` | `true` | Ուղարկել `X-Forwarded-For`, `-Proto` և `-Host`։ |
| `trailingSlash` | `'preserve'` | `'always'`՝ Django ոճի URL-ների համար, `'never'`՝ սլեշը հանելու համար։ |
| `maxBodySize` | 10 ՄիԲ | Ավելի մեծ մարմինը ստանում է `413`։ |
| `cache` | `false` | `true` կամ օպցիաներ, տե՛ս [Քեշ](#քեշ)։ |
| `rateLimit` | `false` | `{ max, window }`, տե՛ս [Հարցումների սահմանաչափ](#հարցումների-սահմանաչափ)։ |
| `maskServerErrors` | `'production'` | Փոխարինել բեքէնդի `5xx` մարմինները. `'production'`, `'always'` կամ `'never'`։ |
| `healthPath` | `''` | `prefix`-ի տակ գտնվող ուղին, որը հարցնում է health էնդփոինթը։ |

`Host`, `Content-Length`, `Accept-Encoding`, `Cookie` վերնագրերը և `X-Forwarded-*` ընտանիքը
բրաուզերից երբեք չեն պատճենվում, ինչ էլ որ գրված լինի `forwardHeaders`-ում։ `Content-Encoding`,
`Content-Length`, `Set-Cookie` և `Location` վերնագրերը բեքէնդից երբեք չեն պատճենվում անփոփոխ.
`fetch`-ն արդեն ապասեղմել է մարմինը, իսկ վերջին երկուսն ունեն իրենց օպցիաները։

### Մոդուլի օպցիաներ

| Օպցիա | Լռելյայն | Ինչ է անում |
|---|---|---|
| `basePath` | `'/api'` | Հիմք upstream-ների ռաութների և `$bff`-ի համար։ |
| `upstreams` | պարտադիր | Upstream-ների օպցիաներով գրառում։ |
| `requestIdHeader` | `'x-request-id'` | Ճիշտ մուտքային id-ն պահպանվում է, հակառակ դեպքում գեներացվում է UUID։ `false`-ն անջատում է։ |
| `trustProxy` | `false` | Վստահել մուտքային հարցման `X-Forwarded-For`/`-Proto`/`-Host`-ին։ `true`-ն նշանակում է մեկ պրոքսի հավելվածի առջև, թիվը՝ այդքան պրոքսի. կլիենտի հասցեն այն է, որ ավելացրել է դրանցից արտաքինը։ Միացնել միայն ձեր վերահսկած պրոքսիի հետևում։ |
| `origins` | `[]` | Այլ origin-ներ, որոնց էջերը կարող են ուղարկել `POST`, `PUT`, `PATCH` և `DELETE` այս սերվերին։ Սեփական origin-ը միշտ կարող է։ Բրաուզերի հարցումը ցանկացած այլ origin-ից, հարևան ենթադոմենից նույնպես, ստանում է 403 `BFF_FOREIGN_ORIGIN`; կլիենտը առանց `Origin`-ի և `Sec-Fetch-Site`-ի, օրինակ սերվերը, անցնում է։ `false`-ը անջատում է ստուգումը։ |
| `serverTiming` | `false` | Ավելացնում է `Server-Timing: upstream;dur=<ms>`։ |
| `health` | `false` | `true`-ն միացնում է `GET <basePath>/_bff/health`, կամ փոխանցեք `{ route }`։ |
| `client` | `{ forwardHeaders: ['accept-language', 'authorization', 'cookie'], forwardSetCookie: true }` | `false`-ն անջատում է պլագինը և composable-ները։ |

### Միջավայրի փոփոխականներ

Nitro-ն `runtimeConfig`-ի բանալիները համապատասխանեցնում է SNAKE_CASE ձևաչափի `NUXT_`
փոփոխականների հետ, իսկ մոդուլը կոնֆիգը պահում է `runtimeConfig.bff`-ում։ Փոփոխականը վերասահմանում
է միայն այն բանալին, որը կա կառուցված կոնֆիգում, այդ պատճառով վերևի օրինակում կան `baseURL: ''`
և `'x-api-key': ''` տեղապահները։

```bash
NUXT_BFF_UPSTREAMS_MAIN_BASE_URL=http://api.internal:8000
NUXT_BFF_UPSTREAMS_MAIN_HEADERS_X_API_KEY=secret
NUXT_BFF_UPSTREAMS_CMS_TIMEOUT=5000
```

## Հարցումներ էջերից

`useBff`-ը `useFetch` է, որի `baseURL`-ը հավասար է `basePath`-ին.

```vue
<script setup lang="ts">
const { data: packages, error } = await useBff<Package[]>('/packages/')
const { data: page } = await useLazyBff<Page>('/cms/pages/', { query: { slug: 'about' } })
</script>
```

`$bff`-ը նույն կլիենտն է իրադարձությունների մշակիչների համար.

```ts
const { $bff } = useNuxtApp()
await $bff('/api-keys/', { method: 'POST', body: { name: 'ci' } })
```

SSR-ի ժամանակ `$fetch`-ը դեպի `/api` կատարվում է սերվերի պրոցեսի ներսում և սկսվում է առանց
վերնագրերի։ `$bff`-ը պատճենում է `accept-language`, `authorization` և `cookie` վերնագրերը էջի
հարցումից (`client.forwardHeaders`) և այդ կանչերի `Set-Cookie`-ը տեղափոխում է էջի պատասխանի մեջ
(`client.forwardSetCookie`), ուստի SSR-ի ժամանակ թարմացված սեսիան հասնում է բրաուզերին։

`$bff`-ի յուրաքանչյուր անհաջող կանչ Nuxt հավելվածում կանչում է `bff:error` հուկը.

```ts
// app/plugins/unauthorized.ts
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('bff:error', async ({ status }) => {
    if (status === 401) await nuxtApp.runWithContext(() => navigateTo('/login'))
  })
})
```

`isBffError`, `getBffErrorCode`, `getBffErrorData` և `BffErrorCode` ներմուծվում են ավտոմատ.

```ts
if (isBffError(error.value, BffErrorCode.RateLimited)) retryLater()
```

## Սերվերային ռաութներ և հուկեր

`bffFetch`-ը սերվերային ռաութից կանչում է upstream-ը և վերադարձնում վերլուծված մարմինը։ Սպիտակ
ցուցակն այստեղ չի գործում, քանի որ ուղին գրվում է կոդում. timeout-ը, կրկնումները, ստատիկ
վերնագրերը, request id-ն, հուկերը և սխալների քողարկումը գործում են։ Մուտքային հարցումից
պատճենվում են `accept-language`, `authorization` և `user-agent` վերնագրերը, ինչպես նաև
upstream-ի քուքիների և կլիենտի IP-ի կարգավորումները (`forward: false`-ն դա անջատում է)։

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

Upstream-ի `4xx`-ը դառնում է նույն ստատուսով սխալ, իսկ բեքէնդի վերլուծված մարմինը գտնվում է
`data.body`-ում։ `upstream`-ը կարելի է չնշել, եթե այն մեկն է։

`proxyBffRequest`-ը ընթացիկ հարցումը փոխանցում է կոդում ընտրված ուղուն.

```ts
// server/api/me.get.ts
export default defineEventHandler(event => proxyBffRequest(event, { path: '/users/me/' }))
```

Սերվերում ավտոմատ ներմուծվում են նաև `getBffUpstream(name?)`, `getBffRequestId(event)`,
`createBffError(options)`։

| Հուկ | Երբ է կանչվում | Ինչ կարելի է փոխել |
|---|---|---|
| `bff:request` | քեշում փնտրելուց և upstream-ին դիմելուց առաջ | `url`, `headers` |
| `bff:response` | բրաուզերին վերնագրեր ուղարկելուց առաջ | `status`, `headers` |
| `bff:error` | մոդուլի յուրաքանչյուր սխալի դեպքում | ոչինչ, հաշվետվության համար է |

Լիազորման շերտը թոքենը դնում է հարցման մեջ `bff:request`-ում։ Քեշում փնտրելը կատարվում է այս
հուկից հետո, ուստի այստեղ `Authorization` ստացած հարցումը ընդհանուր քեշից չի վերցվում և չի
պահվում դրանում։ [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils)-ի հետ.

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

## Սխալներ

Մոդուլի յուրաքանչյուր սխալ ունի `data.code`, `data.requestId` և `data.upstream`։ Հաղորդագրությունը
ֆիքսված տեքստ է՝ առանց հոսթի, ուղու և stack-ի. dev-ում դրա փոխարեն մանրամասներն են։ Upstream-ի
`4xx` պատասխանները անցնում են անփոփոխ, առանց `data.code`-ի, ուստի ձևի վալիդացիայի սխալները
էջին հասնում են առանց փոփոխության։

| `data.code` | Ստատուս | Երբ |
|---|---|---|
| `BFF_NOT_CONFIGURED` | 500 | `baseURL`-ը դատարկ է աշխատանքի ժամանակ |
| `BFF_RESOURCE_NOT_ALLOWED` | 404 | ուղու առաջին սեգմենտը `resources`-ում չէ |
| `BFF_INVALID_PATH` | 400 | կետային սեգմենտ, կոդավորված սլեշ կամ սխալ տոկոսային կոդավորում |
| `BFF_METHOD_NOT_ALLOWED` | 405 | մեթոդը թույլատրված չէ ռեսուրսի համար. թույլատրվածները նշված են `Allow`-ում |
| `BFF_BODY_TOO_LARGE` | 413 | մարմինը մեծ է `maxBodySize`-ից |
| `BFF_RATE_LIMITED` | 429 | սահմանաչափը սպառված է. նշված է `Retry-After` |
| `BFF_UPSTREAM_TIMEOUT` | 504 | `timeout`-ի ընթացքում պատասխան չկա |
| `BFF_UPSTREAM_UNREACHABLE` | 502 | կապը մերժվել է, DNS սխալ, կապի խզում |
| `BFF_UPSTREAM_ERROR` | բեքէնդի ստատուսը | քողարկված բեքէնդի `5xx` կամ `bffFetch`-ի ցանկացած ոչ-2xx պատասխան |
| `BFF_UPSTREAM_REDIRECT` | 502 | ռեդիրեկտ դեպի `prefix`-ից դուրս բեքէնդի ուղի |
| `BFF_CLIENT_CLOSED` | 499 | բրաուզերն անջատվել է. upstream-ի հարցումը նույնպես ընդհատվում է |

## Քեշ, կրկնումներ, հարցումների սահմանաչափ, health

### Քեշ

Լռելյայն անջատված է։ Միացված լինելու դեպքում պատասխանը պահվում է միայն այն ժամանակ, երբ բոլոր
պայմանները կատարված են. մեթոդը `GET` է, `bff:request`-ից հետո ելքային հարցումը չունի
`Authorization` և `Cookie`, բեքէնդը պատասխանել է `200` առանց `Set-Cookie`-ի, և նրա
`Cache-Control`-ում չկան `private`, `no-store`, `no-cache`։ Կյանքի տևողությունը `maxAge`-ն է կամ
բեքէնդի `s-maxage`/`max-age`-ը, եթե այն ավելի կարճ է։ `maxEntrySize`-ից (1 ՄիԲ) մեծ գրառումները
չեն պահվում։ `x-bff-cache` պատասխանի վերնագիրը ցույց է տալիս `HIT`, `STALE`, `MISS` կամ `BYPASS`։

Մեկ գրառումն ընդհանուր է բոլորի համար, ուստի բրաուզերի ցանկացած այլ վերնագիր փոխանցող հարցումն
շրջանցում է քեշը, եթե այդ վերնագիրը նշված չէ `cache.varyHeaders`-ում։ Պատասխանը, որի `Vary`-ն
նշում է բանալուց դուրս վերնագիր, չի պահվում, ինչպես և `text/event-stream`-ը։

Գրառումները գնում են `cache.storage`-ում նշված Nitro storage-ի միացման կետը (լռելյայն՝ `cache`)։
Սերվերի մի քանի օրինակի համար նշեք ընդհանուր պահեստ.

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

### Կրկնումներ

Լռելյայն՝ մեկ լրացուցիչ փորձ `GET`, `HEAD` և `OPTIONS` հարցումների համար՝ `502`, `503`, `504`-ի և
կապի սխալների դեպքում։ Դադարը սկսվում է 250 մվ-ից և կրկնապատկվում է մինչև 2000 մվ. բեքէնդի
`Retry-After`-ը փոխարինում է այն՝ նույն առավելագույնով։ Timeout-ը չի կրկնվում առանց
`onTimeout: true`-ի, քանի որ 15 վ timeout-ը մեկ կրկնումով նշանակում է 30 վ սպասում։ 1 ՄիԲ-ից մեծ
հարցման մարմինը փոխանցվում է հոսքով և երբեք չի կրկնվում։

```ts
retry: { attempts: 2, delay: 200, maxDelay: 1000, methods: ['GET'], statusCodes: [503], onTimeout: false }
```

### Հարցումների սահմանաչափ

`rateLimit: { max: 120, window: 60_000 }`-ը թույլ է տալիս րոպեում 120 հարցում մեկ IP-ից՝ ամեն
upstream-ի համար, և նշում է `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`
վերնագրերը։ Հաշվիչը պահվում է սերվերի մեկ պրոցեսի հիշողության մեջ. բալանսավորողի հետևում երեք
օրինակի դեպքում կլիենտը կստանա մինչև 360։ Reverse proxy-ի հետևում միացրեք `trustProxy: true`,
հակառակ դեպքում բոլոր կլիենտները կունենան պրոքսիի նույն IP-ն։

### Health

`health: true`-ն միացնում է `GET /api/_bff/health`։ Էնդփոինթը հարցնում է `healthPath`-ը յուրաքանչյուր
upstream-ից, որն այն ունի, առավելագույնը 5 վ timeout-ով, և պատասխանում է `200`, եթե բոլորն
աշխատում են, հակառակ դեպքում՝ `503`։ Հաշվետվությունում միայն անուններ և ստատուսի կոդեր են, առանց URL-ների.

```json
{ "status": "degraded", "upstreams": { "main": { "status": "ok", "statusCode": 200, "duration": 12 }, "cms": { "status": "down", "duration": 5001 } } }
```

## Ինչ մոդուլը գիտակցաբար չի անում

Ոչ լոգին, ոչ լոգաութ, ոչ սեսիա, ոչ թոքենների պահպանում։ Սա ունի իր կյանքի ցիկլը և թոքենի
պահպանման վայրի մասին իր որոշումները. այն պրոքսիին կպցնելով՝ երեք հավելված ստանում են երեք մի
փոքր տարբեր, կիսատ իրականացումներ։ Սեսիայի մոդուլը `Authorization`-ը նշում է `bff:request`-ում,
ինչպես վերևի օրինակում։

WebSocket-ի պրոքսի չկա. upgrade հարցումները չեն փոխանցվում։ CORS վերնագրեր չկան. բրաուզերը
դիմում է նույն origin-ին, որտեղից եկել են էջերը։ Օրինակների միջև ընդհանուր հարցումների
սահմանաչափ չկա։

## Մշակում

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test        # unit, integration and e2e
pnpm run test:unit   # without the Nuxt build
pnpm run test:e2e    # builds tests/e2e/fixtures/basic
```

Փաթեթը տարածում է `src/`-ի build-ը՝ `dist/`-ում։
`src/runtime/shared/`-ում Nuxt-ի և h3-ի ներմուծումներ չկան, այդ կոդը ծածկված է `tests/unit/`-ով։
`src/runtime/server/core/`-ը պրոքսին է մաքուր h3-ի վրա, որին Nitro-ն փոխանցվում է պարամետրով. այն
ստուգում է `tests/integration/`-ը իրական HTTP սերվերների դեմ։ `src/runtime/server/nitro.ts`-ը,
մշակիչները և `src/runtime/app/`-ը այն միացնում են Nitro-ին և Nuxt-ին. `tests/e2e/`-ը կառուցում է
Nuxt հավելված մոդուլով և ստուգում պրոքսին, միջավայրի փոփոխականները, հուկերը, `bffFetch`-ը և
`useBff`-ը SSR-ի ժամանակ։

---

<div align="center">
  <sub>© 2024 - 2026 Anidzen Labs. Innovation through simplicity.</sub><br/>
  <sub>Built by <a href="https://vahe-sargsyan.com/">w33bvGL</a></sub>
</div>
