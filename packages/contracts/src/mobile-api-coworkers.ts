import { z } from 'zod'
import { createCoworkerSchema, createdCoworkerSchema } from './agent.js'
import { boardAgentSchema, boxSchema } from './board.js'
import { agentConversationsOverviewSchema } from './conversation.js'
import { coworkerAddressAvailabilitySchema, coworkerAddressQuerySchema } from './coworker-address.js'
import { hubEndpoint, hubErrorSchema, type HubEndpoint } from './hub-endpoint.js'
import { newBoxSchema } from './organization-api-schemas.js'
import { teamActivitiesSchema } from './run-doing.js'

// The calls of the list of coworkers: who is there, what each one is doing and the Boxes they sit in.
// Spread into `mobileApi` where they always stood.
export const coworkerListEndpoints = {
    listAgents: hubEndpoint({ method: 'GET', path: '/api/v1/agents', response: z.array(boardAgentSchema) }),
    createAgent: hubEndpoint({ method: 'POST', path: '/api/v1/agents', body: createCoworkerSchema, response: createdCoworkerSchema }),
    // Whether a new coworker's address is still free while it is typed, and else which are.
    checkCoworkerAddress: hubEndpoint({ method: 'GET', path: '/api/v1/coworker-email/availability', query: coworkerAddressQuerySchema, response: coworkerAddressAvailabilitySchema }),
    getConversationsOverview: hubEndpoint({ method: 'GET', path: '/api/v1/agents/conversations', response: agentConversationsOverviewSchema }),
    // What each coworker at work is doing right now, asked again while the list of them is on screen.
    listTeamActivities: hubEndpoint({ method: 'GET', path: '/api/v1/agents/activity', response: teamActivitiesSchema }),
    listBoxes: hubEndpoint({ method: 'GET', path: '/api/v1/boxes', response: z.array(boxSchema) }),
    // An empty Box placed on the board as the web places it, its creator able to manage it: 422 when the workspace has no machine to run it.
    createBox: hubEndpoint({ method: 'POST', path: '/api/v1/boxes', body: newBoxSchema, response: boxSchema, errors: { 422: hubErrorSchema } }),
} satisfies Record<string, HubEndpoint>
