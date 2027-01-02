import { bffFetch } from '#bff'

export default defineEventHandler(async (event) => {
  const user = await bffFetch<{ name: string }>(event, '/users/me/')
  return { user, requestId: getBffRequestId(event) }
})
