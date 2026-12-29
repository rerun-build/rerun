import { FULL_ACCESS, PERMISSION_KEYS, WORKSPACE_ACCESS_PRESETS, type WorkspaceSearchHit } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { TOOL_ACCESS } from '@/lib/mcp/key-access'

import { TOOL_PERMISSION_ENTRIES, agentConfigNeeds, agentTabAllowed, searchHitAllowed, toolAllowed, toolFeatureNeeds, toolPermission } from './feature-tools'

describe('toolFeatureNeeds', () => {
    it('asks the model choice of a call that picks a model', () => {
        expect(toolFeatureNeeds('update_agent', { model: 'x' })).toEqual([{ coworkerConfig: 'edit' }, { feature: 'modelPicker' }])
        expect(toolFeatureNeeds('update_agent', { name: 'x' })).toEqual([{ coworkerConfig: 'edit' }])
    })

    it('asks the model choice of a chain of backups, not of a return to the workspace chain', () => {
        expect(toolFeatureNeeds('update_agent', { backups: [{ connectionId: 'c', model: 'm' }] })).toEqual([{ coworkerConfig: 'edit' }, { feature: 'modelPicker' }])
        expect(toolFeatureNeeds('update_agent', { backups: null })).toEqual([{ coworkerConfig: 'edit' }])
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

    it('closes routines and incoming webhooks apart', () => {
        const noRoutines = { ...FULL_ACCESS, routines: false }
        expect([toolAllowed(noRoutines, 'upsert_schedule'), toolAllowed(noRoutines, 'upsert_trigger'), agentTabAllowed(noRoutines, 'triggers')]).toEqual([false, true, true])
        const noTriggers = { ...FULL_ACCESS, triggers: false }
        expect([toolAllowed(noTriggers, 'upsert_schedule'), toolAllowed(noTriggers, 'upsert_trigger'), toolAllowed(noTriggers, 'trigger_url'), agentTabAllowed(noTriggers, 'triggers')]).toEqual([true, false, false, false])
    })

    it('knows every tool it gates', () => {
        const hubOnly = new Set(['install_shared_agent', 'start_agent_setup', 'invite_members', 'service_search', 'service_details', 'service_install', 'service_uninstall', 'trigger_url', 'unpublish_file', 'list_published', 'show_published', 'set_own_model'])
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
        expect(agentConfigNeeds({ backups: [] })).toEqual([{ feature: 'modelPicker' }, { coworkerConfig: 'edit' }])
    })

    it('leaves the card of a conversation its "always allow"', () => {
        expect(agentConfigNeeds({ paidDataAlwaysAllow: true })).toEqual([])
    })
})

describe('searchHitAllowed', () => {
    const soul: WorkspaceSearchHit = { kind: 'coworker', agentId: 'ada', field: 'soul', line: 1, snippet: 's' }
    const skill: WorkspaceSearchHit = { kind: 'skill', agentId: 'ada', slug: 'brief', name: 'Brief', snippet: 's' }
    const file: WorkspaceSearchHit = { kind: 'file', agentId: 'ada', path: 'plan.md', line: 1, snippet: 's' }
    const table: WorkspaceSearchHit = { kind: 'table', agentId: 'ada', table: 'leads', rowId: 1, title: 't', snippet: 's' }
    const page: WorkspaceSearchHit = { kind: 'brain', slug: 'ads', title: 'Ads', snippet: 's' }
    const sharedFile: WorkspaceSearchHit = { kind: 'file', agentId: null, path: 'plan.md', line: 1, snippet: 's' }
    const brainSkill: WorkspaceSearchHit = { kind: 'skill', agentId: null, slug: 'brief', name: 'Brief', snippet: 's' }
    const kept = (features: typeof FULL_ACCESS) => [soul, skill, file, table, page, sharedFile, brainSkill].filter(hit => searchHitAllowed(features, hit))

    it('keeps every hit where nothing is closed', () => {
        expect(kept(FULL_ACCESS)).toHaveLength(7)
    })

    it('drops the soul and the skills of a coworker whose make-up is hidden', () => {
        expect(kept({ ...FULL_ACCESS, coworkerConfig: 'hidden' })).toEqual([file, table, page, sharedFile, brainSkill])
        expect(kept({ ...FULL_ACCESS, coworkerConfig: 'view' })).toHaveLength(7)
    })

    it('drops the files of a coworker with its computer, and what the workspace shares with the Brain', () => {
        expect(kept({ ...FULL_ACCESS, computer: false })).toEqual([soul, skill, table, page, sharedFile, brainSkill])
        expect(kept({ ...FULL_ACCESS, brain: false })).toEqual([soul, skill, file, table])
    })

    it('leaves a use only workspace the tables of its coworkers alone', () => {
        expect(kept(WORKSPACE_ACCESS_PRESETS.useOnly)).toEqual([table])
    })
})

describe('the permission of each tool', () => {
    it('names a permission of the catalog', () => {
        for (const [, permission] of TOOL_PERMISSION_ENTRIES) expect(PERMISSION_KEYS).toContain(permission)
    })

    it('asks nothing of a tool it does not list', () => {
        expect(toolPermission('list_agents')).toBeNull()
    })
})
