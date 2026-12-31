import type { Database } from '@/app/api/database.types'
import type { AuthenticatedApiKey } from './api-keys'

export const TOOL_GROUPS = ['coworkers', 'conversations', 'memory', 'databases', 'automations', 'vault'] as const
export type ToolGroup = (typeof TOOL_GROUPS)[number]

export const TOOL_LEVELS = ['none', 'read', 'write'] as const
export type ToolLevel = (typeof TOOL_LEVELS)[number]

// What a custom key gets of a group: a level, which also covers the tools added to the group later, or the
// very tools picked by name, and only them.
export type ToolGrant = ToolLevel | string[]

export type ToolAccess = Record<ToolGroup, ToolGrant>

const GROUP_TITLE: Record<ToolGroup, string> = {
    coworkers: 'Coworkers',
    conversations: 'Conversations',
    memory: 'Memory and files',
    databases: 'Databases',
    automations: 'Automations',
    vault: 'Vault and apps',
}

// `destructive`: a write that deletes, overwrites, cancels or revokes, or sends what cannot be taken
// back (a message, an approval, a spend). `openWorld`: a write that puts
// something where people outside the workspace reach it (a public page, a share link, a webhook).
type ToolClass = { group: ToolGroup; write: boolean; destructive: boolean; openWorld: boolean }

const read = (group: ToolGroup): ToolClass => ({ group, write: false, destructive: false, openWorld: false })
const write = (group: ToolGroup): ToolClass => ({ group, write: true, destructive: false, openWorld: false })
const destroy = (group: ToolGroup): ToolClass => ({ ...write(group), destructive: true })
const publish = (group: ToolGroup): ToolClass => ({ ...write(group), openWorld: true })

// Every tool of the account server, in one group, as a read or a write. A tool missing here is
// refused to every read only or custom key, and the test of this file fails on it.
export const TOOL_ACCESS: Readonly<Record<string, ToolClass>> = {
    list_spaces: read('coworkers'),
    create_boxes: write('coworkers'),
    rename_box: write('coworkers'),
    delete_box: destroy('coworkers'),
    list_agents: read('coworkers'),
    get_team_status: read('coworkers'),
    get_agent: read('coworkers'),
    list_email_settings: read('coworkers'),
    create_agent: write('coworkers'),
    update_agent: destroy('coworkers'),
    list_ai_connections: read('coworkers'),
    set_default_model: write('coworkers'),
    set_backup_models: write('coworkers'),
    set_model_routes: write('coworkers'),
    enable_smart_routing_for_all: write('coworkers'),
    delete_agent: destroy('coworkers'),
    list_skills: read('coworkers'),
    get_skill: read('coworkers'),
    read_skill_file: read('coworkers'),
    upsert_skill: destroy('coworkers'),
    delete_skill: destroy('coworkers'),
    plan_agent_share: read('coworkers'),
    create_agent_share: publish('coworkers'),
    list_agent_shares: read('coworkers'),
    revoke_agent_share: destroy('coworkers'),
    search_template_library: read('coworkers'),
    install_template: write('coworkers'),

    send_message: destroy('conversations'),
    start_call: destroy('conversations'),
    list_runs: read('conversations'),
    get_run: read('conversations'),
    list_conversations: read('conversations'),
    read_conversation: read('conversations'),
    search_conversations: read('conversations'),
    list_received_emails: read('conversations'),
    cancel_run: destroy('conversations'),
    rename_conversation: write('conversations'),
    archive_conversation: destroy('conversations'),
    restore_conversation: write('conversations'),
    delete_conversation: destroy('conversations'),
    archive_conversations: destroy('conversations'),
    restore_conversations: write('conversations'),
    delete_conversations: destroy('conversations'),
    list_pending_cards: read('conversations'),
    answer_card: destroy('conversations'),

    write_memory: write('memory'),
    update_memory: destroy('memory'),
    upload_workspace_file: destroy('memory'),
    list_memories: read('memory'),
    recall_memories: read('memory'),
    search_brain: read('memory'),
    delete_memory: destroy('memory'),
    list_files: read('memory'),
    read_file: read('memory'),
    list_brain_pages: read('memory'),
    get_brain_page: read('memory'),
    write_brain_page: destroy('memory'),
    file_in_box: write('memory'),
    delete_brain_page: destroy('memory'),
    list_brain_skills: read('memory'),
    get_brain_skill: read('memory'),
    update_brain_skill: destroy('memory'),
    share_skill_to_brain: write('coworkers'),
    set_brain_skill_audience: write('memory'),
    delete_brain_skill: destroy('memory'),
    list_published_pages: read('memory'),
    publish_file: publish('memory'),
    update_published_page: { ...publish('memory'), destructive: true },
    unpublish_page: destroy('memory'),

    list_tables: read('databases'),
    db_query: read('databases'),
    db_execute: destroy('databases'),
    list_space_tables: read('databases'),
    space_db_query: read('databases'),
    space_db_execute: destroy('databases'),

    list_schedules: read('automations'),
    upsert_schedule: destroy('automations'),
    run_schedule_now: write('automations'),
    delete_schedule: destroy('automations'),
    list_triggers: read('automations'),
    upsert_trigger: { ...publish('automations'), destructive: true },
    test_trigger: write('automations'),
    rotate_trigger_token: destroy('automations'),
    delete_trigger: destroy('automations'),

    search_connectors: read('vault'),
    list_connectors: read('vault'),
    list_agent_connectors: read('vault'),
    attach_connector: write('vault'),
    detach_connector: destroy('vault'),
    list_vault: read('vault'),
    add_vault_entry: write('vault'),
    attach_vault_entry: write('vault'),
    detach_vault_entry: destroy('vault'),
    share_vault_entry: destroy('vault'),
    rename_vault_entry: write('vault'),
    set_vault_entry_approval: write('vault'),
    delete_vault_entry: destroy('vault'),
}

export function toolsOfGroup(group: ToolGroup): { read: string[]; write: string[] } {
    const names = Object.keys(TOOL_ACCESS).filter(name => TOOL_ACCESS[name].group === group)
    return { read: names.filter(name => !TOOL_ACCESS[name].write), write: names.filter(name => TOOL_ACCESS[name].write) }
}

// The tools a grant opens today.
export function toolsOfGrant(group: ToolGroup, grant: ToolGrant): string[] {
    if (typeof grant !== 'string') return grant
    const { read, write } = toolsOfGroup(group)
    return grant === 'none' ? [] : grant === 'read' ? read : [...read, ...write]
}

export const everyGroupOn = (level: ToolLevel) => Object.fromEntries(TOOL_GROUPS.map(group => [group, level])) as ToolAccess

export const opensNothing = (access: ToolAccess) => TOOL_GROUPS.every(group => toolsOfGrant(group, access[group]).length === 0)

type ToolAnnotations = { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean }

// The MCP hints a client reads before it calls (ChatGPT asks for all three, as explicit booleans).
export function toolAnnotations(name: string): ToolAnnotations {
    const tool = TOOL_ACCESS[name]
    if (!tool) return { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
    return { readOnlyHint: !tool.write, destructiveHint: tool.destructive, openWorldHint: tool.openWorld }
}

export function withAnnotations<T extends { name: string }>(defs: readonly T[]): (T & { annotations: ToolAnnotations })[] {
    return defs.map(def => ({ ...def, annotations: toolAnnotations(def.name) }))
}

type KeyReach = Pick<AuthenticatedApiKey, 'scope' | 'toolAccess'>

function isScopedKey(key: Pick<AuthenticatedApiKey, 'scope'>): boolean {
    return key.scope === 'read_only' || key.scope === 'custom'
}

const isToolLevel = (value: unknown): value is ToolLevel => (TOOL_LEVELS as readonly unknown[]).includes(value)
const isToolList = (value: unknown): value is string[] => Array.isArray(value) && value.every(name => typeof name === 'string')

// A missing group is none: a custom key only reaches what was granted to it. A picked name that is no
// longer a tool opens nothing, and the key keeps the rest: a tool renamed here never cuts it off.
export function parseToolAccess(value: unknown): ToolAccess | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const entries = value as Record<string, unknown>
    if (Object.keys(entries).some(group => !(TOOL_GROUPS as readonly string[]).includes(group))) return null
    const access = {} as ToolAccess
    for (const group of TOOL_GROUPS) {
        const grant = entries[group] ?? 'none'
        if (!isToolLevel(grant) && !isToolList(grant)) return null
        access[group] = grant
    }
    return access
}

// The tools picked in a group, each once and in the order of the group, or null when one is not a tool of it.
function pickedTools(group: ToolGroup, picked: readonly string[]): string[] | null {
    const tools = toolsOfGrant(group, 'write')
    return picked.every(name => tools.includes(name)) ? tools.filter(name => picked.includes(name)) : null
}

export type ApiKeyAccess = { type: 'read_only' } | { type: 'full' } | { type: 'custom'; levels: ToolAccess }

// The row the access chosen for a key writes, or null when it cannot be honoured. Read again on the
// server: the levels and the tools come from the client. A list stays a list, even one that holds the whole group.
export function scopeOfAccess(access: ApiKeyAccess): Pick<Database['public']['Tables']['api_keys']['Insert'], 'scope' | 'tool_access'> | null {
    if (access?.type === 'read_only') return { scope: 'read_only', tool_access: null }
    if (access?.type === 'full') return { scope: 'account', tool_access: null }
    if (access?.type !== 'custom') return null
    const levels = parseToolAccess(access.levels)
    if (!levels) return null
    for (const group of TOOL_GROUPS) {
        const grant = levels[group]
        if (typeof grant === 'string') continue
        const tools = pickedTools(group, grant)
        if (!tools) return null
        levels[group] = tools
    }
    if (opensNothing(levels)) return null
    return { scope: 'custom', tool_access: levels }
}

function groupGrant(key: KeyReach, group: ToolGroup): ToolGrant {
    if (key.scope === 'read_only') return 'read'
    if (key.scope === 'custom') return key.toolAccess?.[group] ?? 'none'
    return 'write'
}

export function keyAllows(key: KeyReach, name: string): boolean {
    if (!isScopedKey(key)) return true
    const tool = TOOL_ACCESS[name]
    if (!tool) return false
    const grant = groupGrant(key, tool.group)
    if (typeof grant !== 'string') return grant.includes(name)
    return grant === 'write' || (grant === 'read' && !tool.write)
}

export function scopedToolDefs<T extends { name: string }>(key: KeyReach, defs: readonly T[]): T[] {
    return defs.filter(def => keyAllows(key, def.name))
}

// The reason a read only or custom key may not make this call, in words the calling model can act
// on, or null when it may.
export function scopeRefusal(key: KeyReach, name: string): string | null {
    if (keyAllows(key, name)) return null
    const tool = TOOL_ACCESS[name]
    if (!tool) return `"${name}" is not available to this key.`
    const title = GROUP_TITLE[tool.group]
    if (key.scope === 'read_only') return `This key is read only: "${name}" makes a change. Ask an admin for a key with Write on ${title}.`
    const grant = groupGrant(key, tool.group)
    if (grant === 'none' || grant.length === 0) return `This key has no access to ${title}, so "${name}" is refused.`
    if (typeof grant !== 'string') return `This key only has the tools picked for it in ${title}: "${name}" is not one of them. Ask an admin for a key that has it.`
    return `This key can only read ${title}: "${name}" makes a change. Ask an admin for a key with Write on ${title}.`
}

// Each of these URLs is a credential of its own: a trigger URL starts a run, a share URL installs a
// copy of the coworker with the memories, database or files it carries. A key that may not change
// the whole group reads the list without them, or read only would still start runs and hand data out.
const CREDENTIAL_URLS: Readonly<Record<string, { group: ToolGroup; list: string }>> = {
    list_triggers: { group: 'automations', list: 'triggers' },
    list_agent_shares: { group: 'coworkers', list: 'shares' },
}

export function withoutCredentialUrls(key: KeyReach, name: string, out: unknown): unknown {
    const credential = CREDENTIAL_URLS[name]
    if (!credential || !isScopedKey(key) || groupGrant(key, credential.group) === 'write') return out
    const entries = (out as Record<string, unknown>)[credential.list]
    if (!Array.isArray(entries)) return out
    return { ...(out as object), [credential.list]: entries.map(entry => (entry && typeof entry === 'object' ? { ...entry, url: null } : entry)) }
}
