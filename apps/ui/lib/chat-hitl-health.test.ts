import { describe, expect, it } from 'vitest'
import { HEALTH_KINDS, pendingHealthRequest, serializeHealthShared } from '@rerun/contracts'

import { HITL_CANCELLED, hitlInputIsUsable, hitlKindOf, parseHitlReply } from './chat-hitl'

describe('request_health_data', () => {
    it('is a card of its own, bridged or not', () => {
        expect(hitlKindOf('request_health_data')).toBe('health')
        expect(hitlKindOf('mcp__rerun__request_health_data')).toBe('health')
        expect(hitlInputIsUsable('health', {})).toBe(false)
    })

    it('picks what the coworker asks for, everything when it names nothing it knows', () => {
        expect(pendingHealthRequest({ reason: ' Your training plan ', kinds: ['sleep', 'steps'] })).toEqual({ reason: 'Your training plan', kinds: ['steps', 'sleep'] })
        expect(pendingHealthRequest({ reason: 'x', kinds: '["heart"]' }).kinds).toEqual(['heart'])
        expect(pendingHealthRequest({ reason: 'x', kinds: ['blood'] }).kinds).toEqual([...HEALTH_KINDS])
        expect(pendingHealthRequest({}).reason).toBe('')
    })

    it.each(['apple-health', 'health-connect'] as const)('reads back what was shared from %s', source => {
        const shared = { source, kinds: ['steps', 'workouts'] as ('steps' | 'workouts')[] }
        expect(parseHitlReply(serializeHealthShared(shared))).toEqual({ kind: 'health', ...shared })
    })

    it('reads a refusal, and leaves a message that only looks like an answer alone', () => {
        expect(parseHitlReply(HITL_CANCELLED.health)).toEqual({ kind: 'cancelled', of: 'health' })
        expect(parseHitlReply('Health data: **SHARED** — Fitbit: steps\n\nRead it with read_health')).toBeNull()
    })
})
