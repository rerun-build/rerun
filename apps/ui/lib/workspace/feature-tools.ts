import type { CoworkerConfigAccess, PermissionKey, WorkspaceFeature, WorkspaceFeatures, WorkspaceSearchHit } from '@rerun/contracts'

import type { AgentFocusTab } from '@/lib/board/types'

// What a tool needs of the workspace's features: a feature open, or a level of access to a coworker's
// make-up. The tools of the account's MCP server, of the Chief of Staff and of the coworkers' hub all
// read this one list; a tool missing from it needs nothing.
export type FeatureNeed = { feature: WorkspaceFeature } | { coworkerConfig: Exclude<CoworkerConfigAccess, 'hidden'> }

const feature = (name: WorkspaceFeature): FeatureNeed => ({ feature: name })
const reads: FeatureNeed = { coworkerConfig: 'view' }
const edits: FeatureNeed = { coworkerConfig: 'edit' }

const TOOL_NEEDS: Readonly<Record<string, FeatureNeed>> = {
    create_boxes: feature('createCoworkers'),
    rename_box: feature('createCoworkers'),
    move_box: feature('createCoworkers'),
    delete_box: feature('createCoworkers'),
    create_agent: feature('createCoworkers'),
    delete_agent: feature('createCoworkers'),
    install_template: feature('createCoworkers'),
    install_shared_agent: feature('createCoworkers'),
    start_agent_setup: feature('createCoworkers'),

    get_agent: reads,
    list_email_settings: reads,
    update_agent: edits,
    // The Chief of Staff's update_agent with only the look, or only the capabilities, run by the hub as update_agent.
    update_agent_look: edits,
    update_agent_capabilities: edits,
    list_skills: reads,
    get_skill: reads,
    read_skill_file: reads,
    upsert_skill: edits,
    delete_skill: edits,
    list_memories: reads,
    recall_memories: reads,
    write_memory: edits,
    update_memory: edits,
    delete_memory: edits,

    list_ai_connections: feature('aiProviders'),
    set_default_model: feature('modelPicker'),
    set_own_model: feature('modelPicker'),
    set_backup_models: feature('aiProviders'),
    set_model_routes: feature('aiProviders'),
    enable_smart_routing_for_all: feature('aiProviders'),

    invite_members: feature('inviteMembers'),

    list_space_tables: feature('brain'),
    space_db_query: feature('brain'),
    space_db_execute: feature('brain'),

    list_brain_pages: feature('brain'),
    get_brain_page: feature('brain'),
    search_brain: feature('brain'),
    write_brain_page: feature('brain'),
    file_in_box: feature('brain'),
    delete_brain_page: feature('brain'),
    list_brain_skills: feature('brain'),
    get_brain_skill: feature('brain'),
    update_brain_skill: feature('brain'),
    share_skill_to_brain: feature('brain'),
    set_brain_skill_audience: feature('brain'),

    list_vault: feature('vault'),
    add_vault_entry: feature('vault'),
    move_variable_to_vault: feature('vault'),
    attach_vault_entry: feature('vault'),
    detach_vault_entry: feature('vault'),
    share_vault_entry: feature('vault'),
    rename_vault_entry: feature('vault'),
    set_vault_entry_approval: feature('vault'),
    delete_vault_entry: feature('vault'),

    list_files: feature('computer'),
    read_file: feature('computer'),

    search_connectors: feature('connectApps'),
    list_connectors: feature('connectApps'),
    list_agent_connectors: feature('connectApps'),
    attach_connector: feature('connectApps'),
    detach_connector: feature('connectApps'),
    service_search: feature('connectApps'),
    service_details: feature('connectApps'),
    service_install: feature('connectApps'),
    service_uninstall: feature('connectApps'),

    list_schedules: feature('routines'),
    upsert_schedule: feature('routines'),
    run_schedule_now: feature('routines'),
    delete_schedule: feature('routines'),
    list_triggers: feature('triggers'),
    upsert_trigger: feature('triggers'),
    test_trigger: feature('triggers'),
    rotate_trigger_token: feature('triggers'),
    delete_trigger: feature('triggers'),
    trigger_url: feature('triggers'),

    plan_agent_share: feature('shareLinks'),
    create_agent_share: feature('shareLinks'),
    list_agent_shares: feature('shareLinks'),
    revoke_agent_share: feature('shareLinks'),

    list_published_pages: feature('publish'),
    publish_file: feature('publish'),
    update_published_page: feature('publish'),
    unpublish_page: feature('publish'),
    unpublish_file: feature('publish'),
    list_published: feature('publish'),
    show_published: feature('publish'),
}

// What a tool needs of the caller's role, for the same three servers. The service behind each tool also
// checks it, with the Box it acts in; this refuses early, with the reason. A tool missing from it needs
// no permission beyond reaching the workspace.
const TOOL_PERMISSIONS: Readonly<Record<string, PermissionKey>> = {
    create_boxes: 'boxes.create',
    rename_box: 'boxes.delete',
    move_box: 'boxes.delete',
    delete_box: 'boxes.delete',
    create_agent: 'coworkers.create',
    install_template: 'coworkers.create',
    install_shared_agent: 'coworkers.create',
    start_agent_setup: 'coworkers.create',
    delete_agent: 'coworkers.delete',

    update_agent: 'coworkers.edit',
    update_agent_look: 'coworkers.edit',
    update_agent_capabilities: 'coworkers.edit',
    upsert_skill: 'coworkers.edit',
    delete_skill: 'coworkers.edit',
    write_memory: 'coworkers.edit',
    update_memory: 'coworkers.edit',
    delete_memory: 'coworkers.edit',
    upsert_schedule: 'coworkers.edit',
    run_schedule_now: 'coworkers.edit',
    delete_schedule: 'coworkers.edit',
    upsert_trigger: 'coworkers.edit',
    test_trigger: 'coworkers.edit',
    rotate_trigger_token: 'coworkers.edit',
    delete_trigger: 'coworkers.edit',

    list_space_tables: 'brain.read',
    space_db_query: 'brain.read',
    space_db_execute: 'brain.edit',

    list_brain_pages: 'brain.read',
    get_brain_page: 'brain.read',
    search_brain: 'brain.read',
    list_brain_skills: 'brain.read',
    get_brain_skill: 'brain.read',
    write_brain_page: 'brain.edit',
    file_in_box: 'brain.edit',
    delete_brain_page: 'brain.edit',
    update_brain_skill: 'brain.approve',
    share_skill_to_brain: 'brain.approve',
    set_brain_skill_audience: 'brain.approve',
    delete_brain_skill: 'brain.approve',

    send_message: 'coworkers.use',
    start_call: 'coworkers.use',
    answer_card: 'conversations.answer',

    add_vault_entry: 'apps.connect',
    move_variable_to_vault: 'apps.connect',
    attach_vault_entry: 'apps.connect',
    detach_vault_entry: 'apps.connect',
    attach_connector: 'apps.connect',
    detach_connector: 'apps.connect',
    service_install: 'apps.connect',
    service_uninstall: 'apps.connect',

    list_files: 'computers.use',
    read_file: 'computers.use',

    plan_agent_share: 'coworkers.share',
    create_agent_share: 'coworkers.share',
    revoke_agent_share: 'coworkers.share',

    publish_file: 'publishing.workspace',
    update_published_page: 'publishing.workspace',
    unpublish_page: 'publishing.workspace',
    unpublish_file: 'publishing.workspace',
}

export function toolPermission(tool: string): PermissionKey | null {
    return TOOL_PERMISSIONS[tool] ?? null
}

export const TOOL_PERMISSION_ENTRIES: readonly (readonly [string, PermissionKey])[] = Object.entries(TOOL_PERMISSIONS)

// Choosing a model rides along a call that is otherwise allowed: creating a coworker, a routine.
const MODEL_ARGS = ['model', 'connectionId', 'effort', 'backups'] as const
const TOOLS_WITH_MODEL_ARGS = new Set(['create_agent', 'update_agent', 'upsert_schedule', 'upsert_trigger'])

export function toolFeatureNeeds(tool: string, args: Record<string, unknown> = {}): FeatureNeed[] {
    const needs = TOOL_NEEDS[tool] ? [TOOL_NEEDS[tool]] : []
    if (TOOLS_WITH_MODEL_ARGS.has(tool) && MODEL_ARGS.some(arg => args[arg] !== undefined && args[arg] !== null)) needs.push(feature('modelPicker'))
    return needs
}

// A change to a coworker's configuration: its model is the model picker's, the rest is its make-up.
// Letting it spend on paid data without asking is neither, the card of a conversation sets it.
export const AGENT_MODEL_FIELDS: ReadonlySet<string> = new Set(['connectionId', 'provider', 'model', 'effort'])
const CONFIG_FIELDS_OPEN_TO_ALL: ReadonlySet<string> = new Set(['paidDataAlwaysAllow'])

export function agentConfigNeeds(patch: Record<string, unknown>): FeatureNeed[] {
    const fields = Object.keys(patch)
    const needs: FeatureNeed[] = []
    // Its backup models are the model picker's too, but a coworker's own make-up: they also take `edits`.
    if (fields.some(field => AGENT_MODEL_FIELDS.has(field) || field === 'backups')) needs.push(feature('modelPicker'))
    if (fields.some(field => !AGENT_MODEL_FIELDS.has(field) && !CONFIG_FIELDS_OPEN_TO_ALL.has(field))) needs.push(edits)
    return needs
}

const CONFIG_RANK: Record<CoworkerConfigAccess, number> = { hidden: 0, view: 1, edit: 2 }

export function meetsNeed(features: WorkspaceFeatures, need: FeatureNeed): boolean {
    if ('feature' in need) return features[need.feature]
    return CONFIG_RANK[features.coworkerConfig] >= CONFIG_RANK[need.coworkerConfig]
}

export function toolAllowed(features: WorkspaceFeatures, tool: string, args?: Record<string, unknown>): boolean {
    return toolFeatureNeeds(tool, args).every(need => meetsNeed(features, need))
}

// What a tab of a coworker's panel needs, for the panel itself and for the Chief of Staff opening it.
const TAB_NEEDS: Partial<Record<AgentFocusTab, FeatureNeed>> = {
    services: feature('connectApps'),
    mcp: feature('connectApps'),
    skills: reads,
    memories: reads,
    tools: reads,
    settings: reads,
    files: feature('computer'),
    published: feature('publish'),
    scheduled: feature('routines'),
    triggers: feature('triggers'),
    monitoring: feature('usage'),
}

export function agentTabAllowed(features: WorkspaceFeatures, tab: AgentFocusTab): boolean {
    const need = TAB_NEEDS[tab]
    return !need || meetsNeed(features, need)
}

// A hit of the workspace search, read where the search runs and where its rows are drawn. A hit that
// names no coworker comes from what the workspace shares, which the Brain opens.
export function searchHitAllowed(features: WorkspaceFeatures, hit: WorkspaceSearchHit): boolean {
    if (hit.kind === 'brain' || hit.agentId === null) return features.brain
    if (hit.kind === 'coworker' || hit.kind === 'skill') return features.coworkerConfig !== 'hidden'
    if (hit.kind === 'file') return features.computer
    return true
}
