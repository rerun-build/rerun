import { describe, expect, it } from 'vitest'

import { createAgentFocusSlice, type AgentFocusSlice } from './focus.slice'

function focusSlice(): () => AgentFocusSlice {
    let state = {} as AgentFocusSlice
    const set = (partial: Partial<AgentFocusSlice> | ((current: AgentFocusSlice) => Partial<AgentFocusSlice>)) => {
        state = { ...state, ...(typeof partial === 'function' ? partial(state) : partial) }
    }
    state = createAgentFocusSlice(set as never, (() => state) as never, {} as never)
    return () => state
}

describe('opening a webhook of a coworker', () => {
    it('selects the coworker, asks for its Triggers tab and carries the webhook', () => {
        const state = focusSlice()
        state().openAgentTrigger('agent-1', 'stripe-payment-failed')
        expect(state().selectedAgentId).toBe('agent-1')
        expect(state().agentFocusRequest).toEqual({ agentId: 'agent-1', tab: 'triggers' })
        expect(state().agentTriggerFocus).toEqual({ agentId: 'agent-1', slug: 'stripe-payment-failed' })
    })

    it('is dropped by any other way into the coworker, and by its own clear', () => {
        const state = focusSlice()
        state().openAgentTrigger('agent-1', 'hook')
        state().openAgentSchedule('agent-1', 'digest')
        expect(state().agentTriggerFocus).toBeNull()
        expect(state().agentScheduleFocus).toEqual({ agentId: 'agent-1', slug: 'digest' })

        state().openAgentTrigger('agent-1', 'hook')
        expect(state().agentScheduleFocus).toBeNull()
        state().openAgentTab('agent-1', 'files')
        expect(state().agentTriggerFocus).toBeNull()

        state().openAgentTrigger('agent-1', 'hook')
        state().clearAgentTriggerFocus()
        expect(state().agentTriggerFocus).toBeNull()
        expect(state().agentFocusRequest).toEqual({ agentId: 'agent-1', tab: 'triggers' })
    })

    it('survives selecting the same coworker, not another one', () => {
        const state = focusSlice()
        state().openAgentTrigger('agent-1', 'hook')
        state().selectAgent('agent-1')
        expect(state().agentTriggerFocus).toEqual({ agentId: 'agent-1', slug: 'hook' })
        state().selectAgent('agent-2')
        expect(state().agentTriggerFocus).toBeNull()
    })
})

describe('opening a surface of a coworker from its menu', () => {
    it('selects the coworker and asks its panel for a new conversation or its card, clearing any link', () => {
        const state = focusSlice()
        state().openAgentTrigger('agent-1', 'hook')
        state().openAgentSurface('agent-2', 'newThread')
        expect(state().selectedAgentId).toBe('agent-2')
        expect(state().agentFocusRequest).toEqual({ agentId: 'agent-2', surface: 'newThread' })
        expect(state().agentTriggerFocus).toBeNull()
        state().openAgentSurface('agent-2', 'card')
        expect(state().agentFocusRequest).toEqual({ agentId: 'agent-2', surface: 'card' })
    })
})
