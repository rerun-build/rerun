import { describe, expect, it } from 'vitest'

import { ACCOUNT_TOOL_DEFS, ACCOUNT_TOOL_NAMES } from './account-tools'
import { keyAllows, parseToolAccess, scopeOfAccess, scopeRefusal, scopedToolDefs, TOOL_ACCESS, toolAnnotations, withoutCredentialUrls, type ToolAccess } from './key-access'

const READ_ONLY = { scope: 'read_only', toolAccess: null } as const
const FULL = { scope: 'account', toolAccess: null } as const
const NOTHING: ToolAccess = { coworkers: 'none', conversations: 'none', memory: 'none', databases: 'none', automations: 'none', vault: 'none' }
const custom = (levels: Partial<ToolAccess>) => ({ scope: 'custom', toolAccess: { ...NOTHING, ...levels } }) as const

describe('the tool groups of a key', () => {
    it('classes every tool of the account server, and nothing else', () => {
        expect(ACCOUNT_TOOL_NAMES.filter(name => !TOOL_ACCESS[name])).toEqual([])
        expect(Object.keys(TOOL_ACCESS).filter(name => !(ACCOUNT_TOOL_NAMES as readonly string[]).includes(name))).toEqual([])
    })

    it('gives a read only key nothing that changes, deletes, runs or messages', () => {
        const changes = /^(create_|update_|upsert_|delete_|detach_|attach_|add_|archive_|restore_|rename_|share_|revoke_|rotate_|run_|test_|send_message|start_call|cancel_run|answer_card|write_|upload_|publish_|unpublish_|install_|submit_|withdraw_|capture_|remove_|set_|db_execute|space_db_execute)/
        expect(scopedToolDefs(READ_ONLY, ACCOUNT_TOOL_DEFS).filter(tool => changes.test(tool.name)).map(tool => tool.name)).toEqual([])
        expect(scopedToolDefs(READ_ONLY, ACCOUNT_TOOL_DEFS).map(tool => tool.name)).toEqual(expect.arrayContaining(['list_agents', 'get_agent', 'read_conversation', 'recall_memories', 'db_query', 'space_db_query', 'list_vault']))
    })

    // ChatGPT reviews the three hints of every tool, as explicit booleans, and asks before a change.
    it('says of every tool whether it reads, destroys or reaches outside the workspace', () => {
        for (const { name } of ACCOUNT_TOOL_DEFS) {
            const hints = toolAnnotations(name)
            expect(Object.values(hints).every(hint => typeof hint === 'boolean')).toBe(true)
            expect(hints.readOnlyHint).toBe(!TOOL_ACCESS[name].write)
            if (hints.readOnlyHint) expect([name, hints.destructiveHint, hints.openWorldHint]).toEqual([name, false, false])
        }
        const destroys = /^(delete_|revoke_|unpublish_|detach_|rotate_)|^(cancel_run|archive_conversations?|db_execute|space_db_execute)$/
        expect(ACCOUNT_TOOL_NAMES.filter(name => destroys.test(name) && !toolAnnotations(name).destructiveHint)).toEqual([])
        expect(['send_message', 'answer_card'].map(name => toolAnnotations(name))).toEqual(Array(2).fill({ readOnlyHint: false, destructiveHint: true, openWorldHint: false }))
        expect(toolAnnotations('run_schedule_now')).toEqual({ readOnlyHint: false, destructiveHint: false, openWorldHint: false })
        expect(toolAnnotations('publish_file')).toEqual({ readOnlyHint: false, destructiveHint: false, openWorldHint: true })
        expect(toolAnnotations('upsert_trigger')).toEqual({ readOnlyHint: false, destructiveHint: true, openWorldHint: true })
    })

    it('leaves an account key every tool', () => {
        expect(scopedToolDefs(FULL, ACCOUNT_TOOL_DEFS)).toHaveLength(ACCOUNT_TOOL_DEFS.length)
    })

    it('opens a custom group at none, read or write', () => {
        const key = custom({ databases: 'write', coworkers: 'read' })
        expect(keyAllows(key, 'db_execute')).toBe(true)
        expect(keyAllows(key, 'db_query')).toBe(true)
        expect(keyAllows(key, 'list_agents')).toBe(true)
        expect(keyAllows(key, 'delete_agent')).toBe(false)
        expect(keyAllows(key, 'list_vault')).toBe(false)
        expect(keyAllows(key, 'an_unknown_tool')).toBe(false)
    })

    it('opens only the tools picked in a group', () => {
        const key = custom({ conversations: ['send_message'] })
        expect(scopedToolDefs(key, ACCOUNT_TOOL_DEFS).map(tool => tool.name)).toEqual(['send_message'])
        expect(['delete_conversation', 'delete_conversations', 'cancel_run', 'answer_card', 'list_runs', 'list_agents'].filter(name => keyAllows(key, name))).toEqual([])
    })

    it('opens nothing by a name filed under another group, or one that is no longer a tool', () => {
        const key = custom({ conversations: ['delete_agent', 'a_removed_tool', 'send_message'] })
        expect(keyAllows(key, 'delete_agent')).toBe(false)
        expect(keyAllows(key, 'a_removed_tool')).toBe(false)
        expect(keyAllows(key, 'send_message')).toBe(true)
    })

    it('says why a call is refused, in words the calling model can act on', () => {
        expect(scopeRefusal(READ_ONLY, 'list_agents')).toBeNull()
        expect(scopeRefusal(READ_ONLY, 'space_db_execute')).toBe('This key is read only: "space_db_execute" makes a change. Ask an admin for a key with Write on Databases.')
        expect(scopeRefusal(custom({ coworkers: 'read' }), 'delete_agent')).toBe('This key can only read Coworkers: "delete_agent" makes a change. Ask an admin for a key with Write on Coworkers.')
        expect(scopeRefusal(custom({}), 'list_vault')).toBe('This key has no access to Vault and apps, so "list_vault" is refused.')
        expect(scopeRefusal(custom({ vault: [] }), 'list_vault')).toBe('This key has no access to Vault and apps, so "list_vault" is refused.')
        expect(scopeRefusal(custom({ conversations: ['send_message'] }), 'send_message')).toBeNull()
        expect(scopeRefusal(custom({ conversations: ['send_message'] }), 'delete_conversation')).toBe('This key only has the tools picked for it in Conversations: "delete_conversation" is not one of them. Ask an admin for a key that has it.')
    })

    it('reads stored levels strictly, a missing group being none', () => {
        expect(parseToolAccess({ databases: 'write' })).toEqual({ ...NOTHING, databases: 'write' })
        expect(parseToolAccess({ databases: 'admin' })).toBeNull()
        expect(parseToolAccess({ billing: 'read' })).toBeNull()
        expect(parseToolAccess(null)).toBeNull()
        expect(parseToolAccess(['read'])).toBeNull()
        expect(parseToolAccess({ conversations: ['send_message', 'a_removed_tool'] })).toEqual({ ...NOTHING, conversations: ['send_message', 'a_removed_tool'] })
        expect(parseToolAccess({ conversations: ['send_message', 1] })).toBeNull()
        expect(parseToolAccess({ conversations: { send_message: true } })).toBeNull()
    })

    it('writes the tools picked once each, in the order of their group, and never as a level', () => {
        expect(scopeOfAccess({ type: 'custom', levels: { ...NOTHING, conversations: ['send_message', 'list_runs', 'send_message'] } })).toEqual({ scope: 'custom', tool_access: { ...NOTHING, conversations: ['list_runs', 'send_message'] } })
        expect(scopeOfAccess({ type: 'custom', levels: { ...NOTHING, automations: ['list_schedules', 'list_triggers'] } })?.tool_access).toEqual({ ...NOTHING, automations: ['list_schedules', 'list_triggers'] })
    })

    it('drops trigger URLs for a key that may not change automations', () => {
        const out = { triggers: [{ slug: 'inbound', url: 'https://rerun.test/hook/secret' }] }
        expect(withoutCredentialUrls(READ_ONLY, 'list_triggers', out)).toEqual({ triggers: [{ slug: 'inbound', url: null }] })
        expect(withoutCredentialUrls(custom({ automations: ['list_triggers', 'upsert_trigger'] }), 'list_triggers', out)).toEqual({ triggers: [{ slug: 'inbound', url: null }] })
        expect(withoutCredentialUrls(custom({ automations: 'write' }), 'list_triggers', out)).toBe(out)
        expect(withoutCredentialUrls(FULL, 'list_triggers', out)).toBe(out)
    })

    it('drops share link URLs for a key that may not change coworkers', () => {
        const out = { shares: [{ shareId: 'share-1', url: 'https://rerun.test/s/secret', include: { memories: true, database: true, files: false } }], activeCount: 1 }
        const stripped = { shares: [{ shareId: 'share-1', url: null, include: { memories: true, database: true, files: false } }], activeCount: 1 }
        expect(withoutCredentialUrls(READ_ONLY, 'list_agent_shares', out)).toEqual(stripped)
        expect(withoutCredentialUrls(custom({ coworkers: 'read' }), 'list_agent_shares', out)).toEqual(stripped)
        expect(withoutCredentialUrls(custom({ coworkers: ['list_agent_shares', 'create_agent_share'] }), 'list_agent_shares', out)).toEqual(stripped)
        expect(withoutCredentialUrls(custom({ coworkers: 'write' }), 'list_agent_shares', out)).toBe(out)
        expect(withoutCredentialUrls(FULL, 'list_agent_shares', out)).toBe(out)
    })
})
