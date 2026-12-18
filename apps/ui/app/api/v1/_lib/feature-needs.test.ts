import { mobileApi, type HubEndpoint } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { featureNeedsOf } from './feature-needs'

const endpoints = Object.entries(mobileApi) as [string, HubEndpoint][]

describe('the features a call of the mobile app needs', () => {
    // An organization that closes the routines closes every call on them: reading or deleting one included.
    it('closes every call on a coworker’s routines with the routines', () => {
        const routineCalls = endpoints.filter(([, endpoint]) => endpoint.path.startsWith('/api/v1/agents/{id}/routines'))
        expect(routineCalls.map(([call]) => call)).toEqual(expect.arrayContaining(['getAgentRoutine', 'deleteAgentRoutine']))
        for (const [call, endpoint] of routineCalls) expect(featureNeedsOf(endpoint), call).toEqual([{ feature: 'routines' }])
    })
})
