import { describe, expect, it } from 'vitest'
import { agentFromRow, computeAgentStatus, type SessionEntry } from './types'

const session = (status: SessionEntry['status']): SessionEntry => ({ id: status, agentId: 'seo_chef', originAgentId: null, status })

describe('computeAgentStatus', () => {
    // The board loads live sessions only, which holds exactly as long as this stays true.
    it('scores an agent with no session like one whose sessions are all idle', () => {
        expect(computeAgentStatus([], true)).toBe('idle')
        expect(computeAgentStatus([session('idle'), session('idle')], true)).toBe('idle')
    })

    it('keeps the loudest session of the lot', () => {
        expect(computeAgentStatus([session('idle'), session('awaiting_question')], true)).toBe('waiting_human')
        expect(computeAgentStatus([session('idle'), session('awaiting_ack')], true)).toBe('waiting_human')
        expect(computeAgentStatus([session('awaiting_question'), session('working')], true)).toBe('working')
    })
})

describe('agentFromRow', () => {
    // RER-2168: a Realtime row still carries `agents.status`, frozen since nothing keeps it in step.
    it('never takes the status the row holds', () => {
        const row = { id: 'a1', name: 'Scout', handle: 'scout', description: null, template_id: null, status: 'working', col: 1, row: 1, workspace_id: 7, space_id: 's1', disabled_at: null, disabled_reason: null }
        expect(agentFromRow(row).status).toBe('idle')
    })
})
