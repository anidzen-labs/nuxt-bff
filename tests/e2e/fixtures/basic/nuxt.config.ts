import bff from '../../../../src/module'

export default defineNuxtConfig({
  modules: [bff],
  devtools: { enabled: false },
  compatibilityDate: '2026-09-01',
  bff: {
    health: true,
    origins: ['https://partner.example.com'],
    upstreams: {
      api: {
        prefix: '/v1',
        resources: { documents: ['GET'], orders: true },
        headers: { 'x-api-key': '' },
        healthPath: '/health/',
        exposeHeaders: ['x-total-count'],
      },
    },
  },
})
