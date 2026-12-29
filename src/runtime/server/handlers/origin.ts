import { defineEventHandler, getRequestHeader, getRequestURL } from 'h3'
import { isForeignWrite } from '../../shared/origin'
import { BffErrorCode } from '../../shared/errors'
import { createBffError } from '../core/errors'
import { useBffConfig } from '../nitro'

export default defineEventHandler((event) => {
  const config = useBffConfig(event)
  if (config.origins === false) return

  const self = getRequestURL(event, { xForwardedHost: !!config.trustProxy, xForwardedProto: !!config.trustProxy }).origin
  const foreign = isForeignWrite({
    method: event.method,
    origin: getRequestHeader(event, 'origin'),
    fetchSite: getRequestHeader(event, 'sec-fetch-site'),
    self,
    allowed: config.origins,
  })
  if (foreign) {
    throw createBffError({ statusCode: 403, code: BffErrorCode.ForeignOrigin })
  }
})
