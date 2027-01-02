import { addonsAnswerSchema, addonsQuerySchema, setAddonCoworkerSchema, setAddonEventsSchema, setAddonMailLevelsSchema } from './addons.js'
import { hubEndpoint, hubErrorSchema, type HubEndpoint } from './hub-endpoint.js'

// Settings › Add-ons: who uses each and what wakes them. The accounts themselves are connected through the
// paid apps and the Vault. The Chief of Staff's id is `foreman`. Spread into `mobileApi` where they always stood.
export const addonEndpoints = {
    getAddons: hubEndpoint({ method: 'GET', path: '/api/v1/addons', query: addonsQuerySchema, response: addonsAnswerSchema }),
    setAddonCoworker: hubEndpoint({ method: 'PUT', path: '/api/v1/addons/{addon}/coworkers/{id}', body: setAddonCoworkerSchema, response: 'none', errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    setAddonEvents: hubEndpoint({ method: 'PUT', path: '/api/v1/addons/{addon}/coworkers/{id}/events', body: setAddonEventsSchema, response: 'none', errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
    // Each coworker named is tried: one refused, the others are still set.
    setAddonMailLevels: hubEndpoint({ method: 'PUT', path: '/api/v1/addons/email/levels', body: setAddonMailLevelsSchema, response: 'none', errors: { 403: hubErrorSchema, 404: hubErrorSchema } }),
} satisfies Record<string, HubEndpoint>
