export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('bff:request', (ctx) => {
    ctx.headers.set('x-from-hook', ctx.resource ?? 'bffFetch')
  })
})
