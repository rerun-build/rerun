import { mobileApi, type HubEndpoint } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { featureNeedsOf } from './feature-needs'

const endpoints = Object.entries(mobileApi) as [string, HubEndpoint][]

describe('the features a call of the mobile app needs', () => {
    // A coworker's routines are scheduled tasks and triggers, closed each on its own (RER-1706): the
    // service decides by kind, and only running a scheduled task now asks for the routines here.
    it('leaves the routine calls to their service, but running one now needs the routines', () => {
        const routineCalls = endpoints.filter(([, endpoint]) => endpoint.path.startsWith('/api/v1/agents/{id}/routines'))
        expect(routineCalls.map(([call]) => call)).toEqual(expect.arrayContaining(['listAgentRoutines', 'getAgentRoutine', 'setAgentRoutineEnabled', 'deleteAgentRoutine', 'runAgentRoutine']))
        for (const [call, endpoint] of routineCalls) expect(featureNeedsOf(endpoint), call).toEqual(call === 'runAgentRoutine' ? [{ feature: 'routines' }] : [])
    })
})
