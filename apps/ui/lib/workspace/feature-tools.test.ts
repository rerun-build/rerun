import { FULL_ACCESS, WORKSPACE_ACCESS_PRESETS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { TOOL_ACCESS } from '@/lib/mcp/key-access'

import { agentConfigNeeds, toolAllowed, toolFeatureNeeds } from './feature-tools'

describe('toolFeatureNeeds', () => {
    it('asks the model choice of a call that picks a model', () => {
        expect(toolFeatureNeeds('update_agent', { model: 'x' })).toEqual([{ coworkerConfig: 'edit' }, { feature: 'modelPicker' }])
        expect(toolFeatureNeeds('update_agent', { name: 'x' })).toEqual([{ coworkerConfig: 'edit' }])
    })

    it('reads a view of the make-up as enough to read it, not to change it', () => {
        const view = { ...FULL_ACCESS, coworkerConfig: 'view' as const }
        expect(toolAllowed(view, 'get_skill')).toBe(true)
        expect(toolAllowed(view, 'upsert_skill')).toBe(false)
    })

    it('leaves a use only workspace its conversations', () => {
        for (const tool of ['list_agents', 'send_message', 'list_conversations', 'read_conversation']) expect(toolAllowed(WORKSPACE_ACCESS_PRESETS.useOnly, tool)).toBe(true)
        expect(toolAllowed(WORKSPACE_ACCESS_PRESETS.useOnly, 'create_agent')).toBe(false)
    })

    it('knows every tool it gates', () => {
        const hubOnly = new Set(['install_shared_agent', 'start_agent_setup', 'invite_members', 'service_search', 'service_details', 'service_install', 'service_uninstall', 'trigger_url', 'unpublish_file', 'list_published'])
        const gated = Object.keys(TOOL_ACCESS).filter(tool => toolFeatureNeeds(tool).length > 0)
        expect(gated.length).toBeGreaterThan(40)
        for (const tool of hubOnly) expect(toolFeatureNeeds(tool).length).toBe(1)
    })
})

describe('agentConfigNeeds', () => {
    it('asks the model choice of a change of model, and the make-up of anything else', () => {
        expect(agentConfigNeeds({ connectionId: null, provider: null, model: null })).toEqual([{ feature: 'modelPicker' }])
        expect(agentConfigNeeds({ soul: 'x' })).toEqual([{ coworkerConfig: 'edit' }])
        expect(agentConfigNeeds({ model: 'x', verbosity: 'low' })).toEqual([{ feature: 'modelPicker' }, { coworkerConfig: 'edit' }])
    })

    it('leaves the card of a conversation its "always allow"', () => {
        expect(agentConfigNeeds({ paidDataAlwaysAllow: true })).toEqual([])
    })
})
