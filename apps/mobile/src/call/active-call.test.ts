import { hangUpCall, joinCall, leaveCall, placeCall, readCalls } from './active-call'

const scout = { agentId: 'scout', name: 'Scout' }

afterEach(() => hangUpCall())

describe('the call of the phone', () => {
    it('is joined by the phone whatever the conversation the car started it in', () => {
        const id = placeCall('car', { ...scout, sessionId: 'leads' })
        expect(joinCall('phone', 'scout', 'Scout')).toBe(id)
        expect(readCalls().placed).toMatchObject({ id, sessionId: 'leads', viewers: new Set(['car', 'phone']) })
    })

    it('gives way to another conversation of the same coworker', () => {
        const id = joinCall('phone', 'scout', 'Scout')
        expect(readCalls().placed?.sessionId).toBeNull()
        expect(placeCall('car', { ...scout, sessionId: 'leads' })).not.toBe(id)
        expect(readCalls().placed).toMatchObject({ sessionId: 'leads', viewers: new Set(['car']) })
    })

    it('ends once no screen shows it', () => {
        placeCall('car', { ...scout, sessionId: null })
        joinCall('phone', 'scout', 'Scout')
        leaveCall('car')
        expect(readCalls().placed).not.toBeNull()
        leaveCall('phone')
        expect(readCalls().placed).toBeNull()
    })
})
