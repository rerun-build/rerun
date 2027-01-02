import { FOREMAN_LEGACY_MAX_TOOLS, FULL_ACCESS, foremanBriefSchema } from '@rerun/contracts'
import { toolAllowed } from '@/lib/workspace/feature-tools'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { accountToolNameOf, foremanCheckinBrief, foremanEngineBrief, foremanTurnSurface, FOREMAN_ENGINE_HUB_TOOL_NAMES, FOREMAN_ON_DEMAND_GROUPS, FOREMAN_READ_TOOL_NAMES } from './engine-brief'
import { FOREMAN_VAULT_TOOL_NAMES } from './tool-defs'
import type { ForemanState } from './phase'

const state = {
    phase: 'companion',
    answers: {},
    foreman: {},
    onboardingCompletedAt: null,
    firstName: 'Ada',
    language: 'fr',
    entitled: true,
    trialSpent: false,
    trialNeedsCard: true,
    client: 'web',
    workspaceName: 'Acme',
    workspacePlan: 'pro',
    userEmail: 'ada@acme.test',
    spaces: [],
    agents: [],
} as unknown as ForemanState

describe('foremanEngineBrief', () => {
    const brief = foremanEngineBrief(state)

    it('is a brief the engine accepts', () => {
        expect(() => foremanBriefSchema.parse(brief)).not.toThrow()
        expect(() => foremanBriefSchema.parse(foremanEngineBrief(state, { vault: true }))).not.toThrow()
    })

    describe('the tools on demand', () => {
        const withVault = foremanEngineBrief(state, { vault: true })
        const onDemand = (withVault.toolsOnDemand ?? []).flatMap(group => group.tools)
        const everything = foremanEngineBrief(state, { vault: true, brainSkills: true, variableMove: true, threadNote: true })

        it('names whole groups of hub tools the brief carries, never a board gesture', () => {
            expect(withVault.toolsOnDemand?.map(group => group.name)).toEqual(['coworker_schedules', 'coworker_triggers', 'coworker_apps', 'coworker_databases', 'shares', 'coworker_look', 'coworker_capabilities', 'models', 'coworker_skills', 'conversations', 'emails', 'inbox', 'members', 'vault'])
            expect(everything.toolsOnDemand?.map(group => group.name)).toContain('brain_skills')
            const kinds = new Map(withVault.tools.map(tool => [tool.name, tool.kind]))
            for (const name of onDemand) expect(kinds.get(name), name).toBe('hub')
            expect(new Set(onDemand).size).toBe(onDemand.length)
            for (const group of FOREMAN_ON_DEMAND_GROUPS) expect(everything.toolsOnDemand?.find(sent => sent.name === group.name)?.tools, group.name).toEqual(group.tools)
        })

        it('keeps in the list what most conversations use', () => {
            const sent = withVault.tools.map(tool => tool.name).filter(name => !onDemand.includes(name))
            expect(sent).toEqual(expect.arrayContaining(['list_agents', 'create_agent', 'update_agent', 'send_message', 'list_runs', 'cancel_run', 'create_boxes', 'search_docs', 'install_template', 'open_vault', 'focus_agent']))
            expect(onDemand).toEqual(expect.arrayContaining(['coworker_db_query', 'answer_card', 'list_pending_cards', 'update_agent_capabilities']))
        })

        // With the engine's own families on demand, the list a Chief of Staff is sent stays under the
        // 128 tools a chat completions provider takes (RER-616).
        it('leaves fewer than fifty of its tools in the list', () => {
            expect(withVault.tools.length - onDemand.length).toBeLessThan(50)
        })

        it('has no vault group for a box without the Vault, and none in a check-in', () => {
            expect(brief.toolsOnDemand?.map(group => group.name)).toEqual(['coworker_schedules', 'coworker_triggers', 'coworker_apps', 'coworker_databases', 'shares', 'coworker_look', 'coworker_capabilities', 'models', 'coworker_skills', 'inbox', 'members'])
            expect(foremanCheckinBrief(state, 'pulse', { vault: true }).toolsOnDemand).toBeUndefined()
        })
    })

    // A box that has not been updated refuses every message past 64 tools.
    it('stays within what a box without the Vault tools accepts', () => {
        expect(brief.tools.length).toBeLessThanOrEqual(FOREMAN_LEGACY_MAX_TOOLS)
    })

    it("hands install_complete only to a box past the 64 tools, while an organization's install instructions are still to follow (RER-1580)", () => {
        const owedState = { ...state, foreman: { setup: { prompt: 'Ask A or B.', templateId: 't', completedAt: null } } }
        expect(foremanEngineBrief(state, { vault: true }).tools.map(tool => tool.name)).not.toContain('install_complete')
        expect(foremanEngineBrief(owedState, { vault: true }).tools.map(tool => tool.name)).toContain('install_complete')
        const legacy = foremanEngineBrief(owedState)
        expect(legacy.tools.map(tool => tool.name)).not.toContain('install_complete')
        expect(legacy.tools.length).toBeLessThanOrEqual(FOREMAN_LEGACY_MAX_TOOLS)
        const done = foremanEngineBrief({ ...state, foreman: { setup: { prompt: 'Ask A or B.', templateId: 't', completedAt: '2026-12-29T10:00:00.000Z' } } }, { vault: true })
        expect(done.tools.map(tool => tool.name)).not.toContain('install_complete')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('install_complete')).toBe(true)
    })

    it('hands set_model_routes only to a box past the 64 tools, among the model tools on demand', () => {
        expect(brief.tools.map(tool => tool.name)).not.toContain('set_model_routes')
        const updated = foremanEngineBrief(state, { vault: true })
        expect(updated.tools.map(tool => tool.name)).toContain('set_model_routes')
        expect(updated.toolsOnDemand?.find(group => group.name === 'models')?.tools).toContain('set_model_routes')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('set_model_routes')).toBe(true)
    })

    it('hands the conversation tools, the cards that reopen one included, only to a box past the 64 tools, on demand together', () => {
        const conversationTools = ['list_conversations', 'show_conversations', 'read_conversation', 'archive_conversations', 'restore_conversations', 'delete_conversations']
        expect(brief.tools.map(tool => tool.name)).not.toContain('archive_conversations')
        const updated = foremanEngineBrief(state, { vault: true })
        expect(updated.tools.map(tool => tool.name)).toEqual(expect.arrayContaining(conversationTools))
        expect(updated.toolsOnDemand?.find(group => group.name === 'conversations')?.tools).toEqual(conversationTools)
        expect(conversationTools.filter(name => !FOREMAN_ENGINE_HUB_TOOL_NAMES.has(name))).toEqual([])
    })

    it('hands the note it posts in another conversation only to a box that knows one, never to a check-in', () => {
        expect(foremanEngineBrief(state, { vault: true }).tools.map(tool => tool.name)).not.toContain('post_in_conversation')
        const updated = foremanEngineBrief(state, { vault: true, threadNote: true })
        expect(updated.toolsOnDemand?.find(group => group.name === 'conversations')?.tools).toContain('post_in_conversation')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('post_in_conversation')).toBe(true)
        expect(FOREMAN_READ_TOOL_NAMES.has('post_in_conversation')).toBe(false)
    })

    it('hands the email tools, which only read, to a box past the 64 tools, on demand together', () => {
        const emailTools = ['list_email_settings', 'list_received_emails']
        expect(brief.tools.map(tool => tool.name)).not.toContain('list_email_settings')
        const updated = foremanEngineBrief(state, { vault: true })
        expect(updated.toolsOnDemand?.find(group => group.name === 'emails')?.tools).toEqual(emailTools)
        expect(emailTools.filter(name => !FOREMAN_ENGINE_HUB_TOOL_NAMES.has(name) || !FOREMAN_READ_TOOL_NAMES.has(name))).toEqual([])
    })

    it('hands move_box only to a box past the 64 tools, among the Box tools on demand', () => {
        expect(brief.tools.map(tool => tool.name)).not.toContain('move_box')
        const withBoxes = { ...state, spaces: [{ id: 'ops', name: 'Ops', col_start: 0, row_start: 0, col_end: 7, row_end: 7 }] } as unknown as ForemanState
        const updated = foremanEngineBrief(withBoxes, { vault: true })
        expect(updated.tools.find(tool => tool.name === 'move_box')?.serial).toBe(true)
        expect(updated.toolsOnDemand?.find(group => group.name === 'boxes')?.tools).toContain('move_box')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('move_box')).toBe(true)
    })

    it('hands file_in_box only to a box past the 64 tools, among the Box tools on demand', () => {
        expect(brief.tools.map(tool => tool.name)).not.toContain('file_in_box')
        const withBoxes = { ...state, spaces: [{ id: 'marketing', name: 'Marketing', col_start: 0, row_start: 0, col_end: 7, row_end: 7 }] } as unknown as ForemanState
        const updated = foremanEngineBrief(withBoxes, { vault: true })
        expect(updated.tools.find(tool => tool.name === 'file_in_box')?.kind).toBe('hub')
        expect(updated.toolsOnDemand?.find(group => group.name === 'boxes')?.tools).toContain('file_in_box')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('file_in_box')).toBe(true)
        expect(FOREMAN_READ_TOOL_NAMES.has('file_in_box')).toBe(false)
    })

    it('hands the tools of the Brain skills only to a box whose skills have an audience', () => {
        expect(brief.tools.map(tool => tool.name)).not.toContain('share_skill_to_brain')
        const names = foremanEngineBrief(state, { vault: true, brainSkills: true }).tools.map(tool => tool.name)
        expect(names).toEqual(expect.arrayContaining(['list_brain_skills', 'get_brain_skill', 'share_skill_to_brain', 'set_brain_skill_audience', 'delete_brain_skill']))
        expect(brief.tools.map(tool => tool.name)).not.toContain('delete_brain_skill')
        expect(brief.tools.map(tool => tool.name)).not.toContain('get_brain_skill')
        expect(foremanCheckinBrief(state, 'pulse', { brainSkills: true }).tools.map(tool => tool.name)).toEqual(expect.arrayContaining(['list_brain_skills', 'get_brain_skill']))
        expect(foremanCheckinBrief(state, 'pulse', { brainSkills: true }).tools.map(tool => tool.name)).not.toContain('set_brain_skill_audience')
        expect(foremanCheckinBrief(state, 'pulse', { brainSkills: true }).tools.map(tool => tool.name)).not.toContain('delete_brain_skill')
    })

    // RER-1765: it could delete a skill of the Brain but not change what it says.
    it('changes a skill of the Brain only once the user approved it, among the Brain skill tools on demand', () => {
        const updated = foremanEngineBrief(state, { vault: true, brainSkills: true })
        const update = updated.tools.find(tool => tool.name === 'update_brain_skill')
        expect(update?.kind).toBe('hub')
        expect(update?.description).toContain('request_approval')
        expect(updated.toolsOnDemand?.find(group => group.name === 'brain_skills')?.tools).toContain('update_brain_skill')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('update_brain_skill')).toBe(true)
        expect(brief.tools.map(tool => tool.name)).not.toContain('update_brain_skill')
        expect(foremanCheckinBrief(state, 'pulse', { brainSkills: true }).tools.map(tool => tool.name)).not.toContain('update_brain_skill')
    })

    it('hands the Vault tools and their rules only to a box that takes them', () => {
        const names = brief.tools.map(tool => tool.name)
        for (const name of [...FOREMAN_VAULT_TOOL_NAMES, 'add_vault_entry', 'open_vault']) expect(names).not.toContain(name)
        expect(brief.instructions).not.toContain('list_vault')

        const withVault = foremanEngineBrief(state, { vault: true, toolRules: true })
        const kinds = Object.fromEntries(withVault.tools.map(tool => [tool.name, tool.kind]))
        for (const name of FOREMAN_VAULT_TOOL_NAMES) expect(kinds[name]).toBe('hub')
        expect(withVault.instructions).not.toContain('list_vault')
        expect(withVault.tools.find(tool => tool.name === 'list_vault')?.description).toContain("Can manage on the coworker's Box")
        expect(withVault.tools.find(tool => tool.name === 'open_vault')?.description).toContain('Change credentials')
        expect(kinds.add_vault_entry).toBe('hub')
        expect(kinds.open_vault).toBe('intent')
        expect(kinds).not.toHaveProperty('request_secret')
        expect(withVault.tools.find(tool => tool.name === 'list_vault')?.description).toContain('add_vault_entry')
        expect(withVault.tools.find(tool => tool.name === 'list_vault')?.description).not.toContain('never here')
        for (const name of FOREMAN_VAULT_TOOL_NAMES) expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has(name)).toBe(true)
    })

    it('hands move_variable_to_vault only to a box that moves the value itself, and names it only then', () => {
        const without = foremanEngineBrief(state, { vault: true, toolRules: true })
        expect(without.tools.map(tool => tool.name)).not.toContain('move_variable_to_vault')
        expect(without.tools.find(tool => tool.name === 'list_vault')?.description).not.toContain('move_variable_to_vault')
        expect(foremanEngineBrief(state, { variableMove: true }).tools.map(tool => tool.name)).not.toContain('move_variable_to_vault')

        const withMove = foremanEngineBrief(state, { vault: true, toolRules: true, variableMove: true })
        expect(withMove.tools.find(tool => tool.name === 'move_variable_to_vault')?.kind).toBe('hub')
        expect(withMove.tools.find(tool => tool.name === 'list_vault')?.description).toContain('move_variable_to_vault')
        expect(withMove.toolsOnDemand?.find(group => group.name === 'vault')?.tools).toContain('move_variable_to_vault')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('move_variable_to_vault')).toBe(true)
    })

    // The mobile app draws show_agents and open_connector_setup as rows under the message, and nothing
    // else; an assistant outside Rerun draws nothing, and those rows wait for the conversation to be
    // opened in Rerun. A gesture that moves the board would succeed there without doing anything, and its
    // schema would ride along on every call (RER-1061).
    describe('the surface a turn is read on', () => {
        const BOARD_ONLY = ['focus_agent', 'open_settings', 'open_brain_page', 'open_vault', 'open_template_card', 'recenter_board']
        const sent = (surface: 'board' | 'app' | 'api', client = 'web') => foremanEngineBrief({ ...state, client } as ForemanState, { vault: true, toolRules: true, surface })

        it('is told from the source of the turn and the client', () => {
            expect(foremanTurnSurface({ client: 'web' }, 'dashboard')).toBe('board')
            expect(foremanTurnSurface({ client: 'ios' }, 'dashboard')).toBe('app')
            expect(foremanTurnSurface({ client: 'android' }, 'dashboard')).toBe('app')
            expect(foremanTurnSurface({ client: 'web' }, 'api')).toBe('api')
        })

        it('sends the board gestures only where a board is drawn, and the rows everywhere', () => {
            const names = (brief: ReturnType<typeof sent>) => brief.tools.map(tool => tool.name)
            expect(names(sent('board'))).toEqual(expect.arrayContaining([...BOARD_ONLY, 'show_agents', 'open_connector_setup']))
            for (const brief of [sent('app', 'ios'), sent('api')]) {
                expect(names(brief).filter(name => BOARD_ONLY.includes(name))).toEqual([])
                expect(names(brief)).toEqual(expect.arrayContaining(['show_agents', 'open_connector_setup']))
            }
        })

        it('hands the cards that reopen a conversation only to a chat that draws them', () => {
            const names = (brief: ReturnType<typeof sent>) => brief.tools.map(tool => tool.name)
            expect(names(sent('board'))).toContain('show_conversations')
            expect(names(sent('app', 'ios'))).toContain('show_conversations')
            expect(names(sent('api'))).not.toContain('show_conversations')
            expect(names(sent('api'))).toContain('list_conversations')
            expect((sent('api').toolsOnDemand ?? []).flatMap(group => group.tools)).not.toContain('show_conversations')
        })

        // The rules of a gesture ride with it, so only a surface that draws the board reads them. On the board,
        // the notes of the plan and of the checklist still name open_settings.
        it('names no board gesture in the instructions, whatever the surface', () => {
            for (const brief of [sent('app', 'ios'), sent('api')]) for (const name of BOARD_ONLY.filter(name => name !== 'open_vault')) expect(brief.instructions, name).not.toContain(name)
            for (const name of BOARD_ONLY.filter(name => name !== 'open_vault' && name !== 'open_settings')) expect(sent('board').instructions, name).not.toContain(name)
            expect(sent('board').tools.find(tool => tool.name === 'focus_agent')?.description).toContain('never tell the user a tab does not exist without calling it')
            expect(sent('api').instructions).toContain('open_vault does not exist here')
        })
    })

    // A new workspace is asked for its Boxes right away: they wait on demand only once there is one. The
    // library stays in the list: its offer to a new workspace is answered a turn after the greeting
    // (RER-1061).
    describe('the Boxes and the library', () => {
        const box = { id: 'box-1', name: 'Ops', col_start: 0, row_start: 0, col_end: 3, row_end: 3 }
        const lea = { id: 'agent-1', name: 'Léa', handle: 'lea', description: null, space_id: 'box-1', col: 1, row: 1, disabled_at: null }
        const groups = (s: ForemanState, greeting = false) => foremanEngineBrief(s, { greeting }).toolsOnDemand?.map(group => group.name) ?? []

        it('keeps create_boxes in the list on an empty board', () => {
            expect(groups(state)).not.toContain('boxes')
            expect(groups({ ...state, spaces: [box] } as ForemanState)).toContain('boxes')
        })

        it('keeps the library in the list', () => {
            const staffed = { ...state, spaces: [box], agents: [lea] } as ForemanState
            const held = (foremanEngineBrief(staffed).toolsOnDemand ?? []).flatMap(group => group.tools)
            for (const name of ['list_templates', 'install_template', 'install_shared_agent']) expect(held).not.toContain(name)
            expect(groups(staffed, true)).toContain('boxes')
        })
    })

    describe('its own name and the company website', () => {
        const setUp = { ...state, foreman: { name: 'Max' }, answers: { company_url: 'https://acme.test' } } as unknown as ForemanState
        const profileGroup = (brief: ReturnType<typeof foremanEngineBrief>) => brief.toolsOnDemand?.find(group => group.name === 'workspace_profile')?.tools

        it('waits on demand once the workspace has both', () => {
            expect(profileGroup(foremanEngineBrief(setUp))).toEqual(['set_name', 'save_company_website', 'analyze_website'])
        })

        it('stays in the list while the instructions ask for one of them', () => {
            expect(profileGroup(foremanEngineBrief({ ...setUp, foreman: {} } as ForemanState))).toBeUndefined()
            expect(profileGroup(foremanEngineBrief({ ...setUp, answers: {} } as ForemanState))).toBeUndefined()
        })
    })

    it('keeps a key off the phone, which cannot draw the Vault form', () => {
        expect(foremanEngineBrief({ ...state, client: 'ios' } as ForemanState, { vault: true }).instructions).toContain('mobile app, which cannot show a form')
        expect(foremanEngineBrief(state, { vault: true }).instructions).not.toContain('mobile app, which cannot show a form')
    })

    it('lets a phone whose build draws the Vault form take a key there, and still says open_vault opens nothing', () => {
        const instructions = foremanEngineBrief({ ...state, client: 'ios', drawsVaultForm: true } as ForemanState, { vault: true }).instructions
        expect(instructions).not.toContain('mobile app, which cannot show a form')
        expect(instructions).toContain('open_vault does not open anything here')
    })

    // RER-1954: a person on the phone was sent to the web to finish a sign-in the chat can carry.
    describe('a custom MCP server of the Vault waiting on its sign-in', () => {
        const PHONE = { ...state, client: 'ios', drawsVaultForm: true } as ForemanState
        const vaultTexts = (sent: ReturnType<typeof foremanEngineBrief>) => sent.tools.filter(tool => ['list_vault', 'add_vault_entry'].includes(tool.name)).map(tool => tool.description)

        it.each([
            ['a build that draws the Vault form', PHONE],
            ['an older build', { ...PHONE, drawsVaultForm: false } as ForemanState],
        ])('is signed in from the chat of the phone, on %s', (_build, phone) => {
            const { instructions } = foremanEngineBrief(phone, { vault: true, mcpSignIn: true, surface: 'app' })
            expect(instructions).toContain('signed in from this chat, with request_mcp_sign_in')
            expect(instructions).not.toContain('an entry that waits on a sign-in is finished in the Vault')
        })

        it('is signed in from the chat of the web too, while an app keeps the Vault', () => {
            for (const text of vaultTexts(foremanEngineBrief(state, { vault: true, mcpSignIn: true, surface: 'board' }))) {
                expect(text).toContain('request_mcp_sign_in')
                expect(text).toContain('open_vault')
            }
        })

        it('stays in the Vault on a box whose card does not take it, and from an outside assistant', () => {
            const older = foremanEngineBrief(PHONE, { vault: true, surface: 'app' })
            const outside = foremanEngineBrief(state, { vault: true, mcpSignIn: true, surface: 'api' })
            for (const sent of [older, outside]) expect(JSON.stringify(sent)).not.toContain('request_mcp_sign_in')
        })
    })

    it('leaves open_vault off the phone, which cannot open the Vault', () => {
        const names = (client: string) => foremanEngineBrief({ ...state, client } as ForemanState, { vault: true }).tools.map(tool => tool.name)
        expect(names('ios')).not.toContain('open_vault')
        expect(names('ios')).toContain('add_vault_entry')
        expect(names('web')).toContain('open_vault')
    })

    it('hands the plan card only to a turn read where it is drawn', () => {
        const kinds = Object.fromEntries(foremanEngineBrief(state, { planCard: true }).tools.map(tool => [tool.name, tool.kind]))
        expect(kinds.offer_subscription).toBe('intent')
        expect(brief.tools.map(tool => tool.name)).not.toContain('offer_subscription')
        expect(foremanCheckinBrief(state, 'pulse').tools.map(tool => tool.name)).not.toContain('offer_subscription')
    })

    it('reads the Vault in a check-in, and changes nothing in it', () => {
        const names = foremanCheckinBrief(state, 'pulse', { vault: true }).tools.map(tool => tool.name)
        expect(names).toContain('list_vault')
        for (const name of FOREMAN_VAULT_TOOL_NAMES.filter(name => name !== 'list_vault')) expect(names).not.toContain(name)
    })

    it('runs the workspace tools on the hub and the board gestures in the browser', () => {
        const kinds = Object.fromEntries(brief.tools.map(tool => [tool.name, tool.kind]))
        expect(kinds.create_agent).toBe('hub')
        expect(kinds.create_boxes).toBe('hub')
        expect(kinds.search_docs).toBe('hub')
        expect(kinds.focus_agent).toBe('intent')
        expect(kinds.recenter_board).toBe('intent')
    })

    // The engine can neither draw them nor read the browser's answer back. Delegation is the
    // engine's own builtin, not the hub's.
    it('leaves out the widgets, attachments, delegation and moves', () => {
        const names = brief.tools.map(tool => tool.name)
        for (const name of ['show_plan', 'ask_choice', 'open_checkout', 'show_templates', 'read_attachment', 'delegate_tasks', 'move_agent']) expect(names).not.toContain(name)
    })

    it('gives the orchestrator the library, the setup handoff, triggers, SQL and shares', () => {
        const kinds = Object.fromEntries(brief.tools.map(tool => [tool.name, tool.kind]))
        for (const name of ['list_templates', 'install_template', 'install_shared_agent', 'start_agent_setup', 'analyze_website', 'upsert_trigger', 'test_trigger', 'coworker_db_query', 'create_agent_share', 'read_skill_file', 'list_connectors']) expect(kinds[name]).toBe('hub')
        expect(kinds.open_template_card).toBe('intent')
    })

    // The engine's shared_db_ tools reach the same database of the machine: the hub's twins would only
    // be a second way to the same thing on every call (RER-1061).
    it('leaves the shared database to the engine, in a chat and in a check-in', () => {
        const twins = ['list_space_tables', 'space_db_query', 'space_db_execute']
        for (const sent of [foremanEngineBrief(state, { vault: true, brainSkills: true }), foremanCheckinBrief(state, 'pulse', { vault: true })]) expect(sent.tools.map(tool => tool.name).filter(name => twins.includes(name))).toEqual([])
    })

    // A coworker that keeps running is stopped from the chat, never by deleting it (RER-678).
    it('stops a coworker run on every box, but never in a check-in', () => {
        expect(brief.tools.find(tool => tool.name === 'cancel_run')?.kind).toBe('hub')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has('cancel_run')).toBe(true)
        expect((foremanEngineBrief(state, { vault: true }).toolsOnDemand ?? []).flatMap(group => group.tools)).not.toContain('cancel_run')
        expect(foremanCheckinBrief(state, 'pulse', { vault: true, brainSkills: true }).tools.map(tool => tool.name)).not.toContain('cancel_run')
        const cancelRun = brief.tools.find(tool => tool.name === 'cancel_run')?.description
        expect(cancelRun).toContain('then cancel_run on each of its runs in running')
        expect(cancelRun).toContain('Its stillWorking lists the coworkers still at work')
        expect(cancelRun).toContain('Never delete a coworker, switch it off or send it a message to make it stop')
    })

    // The brain is written by the engine's own builtins; the browser only shows the page.
    it('opens the brain in the browser', () => {
        const kinds = Object.fromEntries(brief.tools.map(tool => [tool.name, tool.kind]))
        expect(kinds.open_brain_page).toBe('intent')
        expect(brief.tools.find(tool => tool.name === 'open_brain_page')?.description).toContain('on the changes the coworkers proposed, with proposals set to true')
    })

    // RER-1061: the library stays in the list, so its rule rides with the tool that installs.
    it('installs a template only once the user said yes to it', () => {
        expect(brief.tools.find(tool => tool.name === 'install_template')?.description).toContain('only once the user said yes to that template')
    })

    // A check-in only reads: it holds neither answer_card nor ask_user, nor anything that changes the Vault.
    it('tells a chat what to do with the cards and the Vault it reads, never a check-in', () => {
        const description = (sent: { tools: { name: string; description: string }[] }, name: string) => sent.tools.find(tool => tool.name === name)?.description ?? ''
        const chat = foremanEngineBrief(state, { vault: true })
        const checkin = foremanCheckinBrief(state, 'pulse', { vault: true })
        expect(description(chat, 'list_pending_cards')).toContain('ask them with ask_user about the rest')
        expect(description(checkin, 'list_pending_cards')).toContain('answeredBy')
        expect(description(checkin, 'list_pending_cards')).not.toContain('ask_user')
        expect(description(chat, 'list_vault')).toContain('when a Vault tool refuses')
        expect(description(checkin, 'list_vault')).not.toContain('when a Vault tool refuses')
        expect(description(checkin, 'list_vault')).not.toContain('request_secret')
    })

    // They write the onboarding answers of the person going through it, not the workspace.
    it('never hands it the onboarding writes', () => {
        for (const name of ['save_profile', 'save_needs', 'finish_onboarding']) expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has(name)).toBe(false)
    })

    // The library list, not the template-authoring one the account MCP server carries under the
    // same name.
    it('lists the library templates', () => {
        const listTemplates = brief.tools.find(tool => tool.name === 'list_templates')
        expect(listTemplates?.description).toContain('Rerun library')
        expect(brief.tools.filter(tool => tool.name === 'list_templates')).toHaveLength(1)
    })

    // Two invitations at once would both find the last free seat.
    it('never lets two creations overlap', () => {
        const serial = brief.tools.filter(tool => tool.serial).map(tool => tool.name)
        expect(serial.sort()).toEqual(['create_agent', 'create_boxes', 'install_shared_agent', 'install_template', 'invite_members'])
    })

    // The engine drops a tool whose schema it cannot turn into zod, silently.
    it('declares only schemas the engine can convert', () => {
        for (const tool of brief.tools) expect(() => z.fromJSONSchema(tool.inputSchema as never), tool.name).not.toThrow()
    })

    it('has no two tools with the same name', () => {
        const names = brief.tools.map(tool => tool.name)
        expect(new Set(names).size).toBe(names.length)
    })

    // The foreman's own database answers to the engine's db_query and db_execute: a hub tool under the
    // same name would be replaced by it on the box.
    it('names the tools that reach a coworker database apart from its own', () => {
        const names = brief.tools.map(tool => tool.name)
        for (const engineName of ['db_query', 'db_execute', 'db_schema']) expect(names).not.toContain(engineName)
        expect(names).toEqual(expect.arrayContaining(['coworker_db_query', 'coworker_db_execute']))
        expect(brief.tools.find(tool => tool.name === 'coworker_db_query')?.description).toContain('coworker_db_execute')
        expect(accountToolNameOf('coworker_db_execute')).toBe('db_execute')
        expect(accountToolNameOf('space_db_query')).toBe('space_db_query')
    })

    // The look of a coworker leaves update_agent for a tool of its own, run by the hub as update_agent.
    // So do its capabilities (RER-253: switched only on the user's explicit word).
    it.each(['update_agent_look', 'update_agent_capabilities'])('runs %s as update_agent, with the rights of an edit', name => {
        expect(accountToolNameOf(name)).toBe('update_agent')
        expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has(name)).toBe(true)
        const viewOnly = { ...FULL_ACCESS, coworkerConfig: 'view' as const }
        expect(toolAllowed(viewOnly, name)).toBe(false)
        expect(toolAllowed(FULL_ACCESS, name)).toBe(true)
    })

    it('sends the shared database to the engine tools, never to the hub tool it no longer carries', () => {
        const listTables = brief.tools.find(tool => tool.name === 'list_tables')?.description ?? ''
        expect(listTables).not.toContain('list_space_tables')
        expect(listTables).toContain('shared_db_')
    })

    it('hands every hub tool it declares to the hub allowlist', () => {
        for (const tool of brief.tools.filter(t => t.kind === 'hub')) expect(FOREMAN_ENGINE_HUB_TOOL_NAMES.has(tool.name)).toBe(true)
    })

    // A workspace keeps its machine, and its foreman, for a while after its plan lapses.
    it('tells it when the workspace has no plan, and only then', () => {
        expect(brief.instructions).not.toContain('no active plan')
        expect(foremanEngineBrief({ ...state, entitled: false }).instructions).toContain('no active plan')
    })

    // RER-463: the turns after the greeting are card answers the app frames in English, so the app
    // language is said on each turn the app opens until a language is settled, never beside their words.
    it('tells the app language on the turns the app opens until a language is settled', () => {
        const shown = foremanEngineBrief({ ...state, language: 'French' }).instructions
        expect(shown).toContain('write in French, the language the app is shown to them in')
        expect(shown).toContain('that frame never tells their language')
        expect(foremanEngineBrief({ ...state, language: 'French' }, { typed: true }).instructions).not.toContain('the language the app is shown to them in')
        const settled = foremanEngineBrief({ ...state, language: 'French', foreman: { language: 'Spanish' } }).instructions
        expect(settled).toContain('writing in Spanish')
        expect(settled).not.toContain('the language the app is shown to them in')
    })

    // An engine that drops agentId would connect the app to the Chief of Staff itself.
    it('sends a paid app to its coworker through the card only when the engine keeps agentId', () => {
        const paidApp = (brief: ReturnType<typeof foremanEngineBrief>) => ({
            instructions: brief.instructions,
            apps: brief.tools.find(tool => tool.name === 'attach_connector')?.description ?? '',
            vault: brief.tools.find(tool => tool.name === 'add_vault_entry')?.description ?? '',
        })
        const older = paidApp(foremanEngineBrief(state, { vault: true }))
        expect(older.instructions).toContain('goes to the coworker that needs it, never to you')
        expect(older.instructions).not.toContain('agentId and the card connects it to them')
        expect(older.apps).not.toContain('suggest_service')
        expect(older.vault).toContain('open_vault without an entry, and they add it from there')

        const current = paidApp(foremanEngineBrief(state, { vault: true, serviceTarget: true, toolRules: true }))
        expect(current.instructions).not.toContain('never to you')
        expect(current.instructions).not.toContain('agentId')
        expect(current.apps).toContain("offer it with suggest_service and the coworker's agentId")
        expect(current.vault).toContain('offer it with suggest_service, with the agentId of the coworker that needs it')
        expect(current.vault).not.toContain('open_vault without an entry')
    })

    // A box older than ENGINE_CAPABILITY_FOREMAN_TOOL_RULES keeps the texts it shipped with, which left
    // these rules to the instructions: they are said there until it is updated.
    it('says the rules its tools carry now only to a box whose tools do not', () => {
        const rules = [
            'A question to the user is always ask_user, never a sentence ending in a question mark',
            'One a coworker should run is created on that coworker with your account tools',
            'ask with request_approval before a coworker_db_execute, a shared_db_execute or a db_execute that changes or removes data the user did not ask you to change',
            'a run one starts has nobody in front of it and none of your account tools, like your own routines',
            "call suggest_service with that coworker's agentId",
            'and once they said yes install_template lands it in a Box',
            'call open_vault on its entry and tell the user to click Change credentials there',
        ]
        const older = foremanEngineBrief(state, { vault: true, serviceTarget: true }).instructions
        for (const rule of rules) expect(older, rule).toContain(rule)
        const current = foremanEngineBrief(state, { vault: true, serviceTarget: true, toolRules: true }).instructions
        for (const rule of rules) expect(current, rule).not.toContain(rule)
    })

    // How to ask is the engine's asking_the_user, the coworkers' files its environment, and the docs ride with search_docs.
    it('tells it to get an approval before deleting, and leaves the rest to the tools', () => {
        expect(brief.instructions).toContain('request_approval')
        expect(brief.instructions).not.toContain('ask_choice')
        expect(brief.instructions).not.toContain('read_attachment')
        expect(brief.instructions).toContain('Workspace: Acme')
        expect(brief.tools.find(tool => tool.name === 'search_docs')?.description).toContain('nor invent a feature, a limit or a price')
    })
})

describe('a workspace whose organization closed the credits', () => {
    const texts = (allowed: typeof FULL_ACCESS) => foremanEngineBrief(state, { allowed, toolRules: true }).instructions

    it('never speaks of credits in its instructions', () => {
        expect(texts(FULL_ACCESS)).toMatch(/credit/i)
        expect(texts({ ...FULL_ACCESS, credits: false })).not.toMatch(/\bcredits?\b|paid_data/i)
    })
})
