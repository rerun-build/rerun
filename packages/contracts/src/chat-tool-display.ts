import { capabilityOfCall, PAID_DATA_TOOL, type PaidDataCapability } from './paid-data.js'
import { MAC_APPS, type MacApp } from './mac-apps.js'
import { trimEndMatching } from './slug.js'
import { isUuid } from './uuid.js'

// The tools the chat's steps name, the same on every client (`labels.*` of the `tools` catalog): each
// one draws its own icon beside it.
const LABELLED_TOOLS = [
    'shell_exec', 'fs_read', 'fs_write', 'fs_edit', 'fs_list', 'fs_search', 'shared_read', 'shared_write', 'shared_edit', 'shared_list',
    'shared_search', 'browser_navigate', 'browser_read_fields', 'browser_fill', 'login_create', 'login_discard', 'task_run', 'task_shown', 'computer', 'computer_open_app', 'web_fetch', 'api_request', 'read_health', 'web_search', 'WebSearch', 'x_search', 'leads_people_search',
    'leads_email_find', 'leads_email_verify', 'leads_phone_find', 'google_serp', 'google_maps_search', 'paid_data', 'paid_data_catalog',
    'paid_data_read', 'tool_result_read', 'download', 'memory_write', 'memory_recall', 'conversation_search', 'conversation_read', 'brain_search', 'brain_read', 'brain_propose', 'brain_write', 'brain_delete',
    'brain_proposals', 'brain_decide', 'vision_analyze', 'delegate_tasks', 'call_agent', 'team_status', 'team_list_schedules', 'team_list_triggers',
    'team_list_runs', 'team_get_run', 'ai_status', 'set_own_model', 'my_capabilities', 'schedule_list', 'schedule_create', 'schedule_update', 'schedule_delete', 'trigger_list', 'trigger_create',
    'trigger_get', 'trigger_update', 'trigger_rotate_token', 'trigger_delete', 'skill_list', 'skill_read', 'skill_read_file', 'skill_write_file',
    'skill_delete_file', 'skill_create', 'skill_import', 'skill_edit', 'skill_update', 'skill_delete', 'skill_propose', 'skill_brain_list', 'skill_brain_join', 'skill_share', 'soul_update',
    'verbosity_set', 'tool_install', 'mcp_register', 'mcp_remove', 'mcp_login', 'mcp_login_complete', 'mcp_status', 'mcp_search', 'tool_search', 'ToolSearch', 'card_table', 'card_file', 'image_generation', 'sound_generation', 'table_view_save',
    'table_view_delete', 'rerun_hub_service_search', 'rerun_hub_service_details', 'rerun_hub_service_install', 'rerun_hub_service_list_installed',
    'rerun_hub_service_uninstall', 'rerun_hub_board_look', 'rerun_hub_board_move', 'rerun_hub_publish_file', 'rerun_hub_unpublish_file', 'rerun_hub_list_published', 'rerun_hub_show_published', 'rerun_hub_search_docs', 'rerun_hub_email_send',
    'rerun_hub_list_threads', 'rerun_hub_show_conversations', 'rerun_hub_write_thread', 'task_complete', 'list_spaces',
    'list_agents', 'get_agent', 'create_agent', 'update_agent', 'update_agent_look', 'update_agent_capabilities', 'delete_agent', 'list_ai_connections', 'set_default_model', 'set_backup_models', 'set_model_routes', 'enable_smart_routing_for_all', 'list_skills',
    'get_skill', 'upsert_skill', 'delete_skill', 'list_brain_skills', 'get_brain_skill', 'update_brain_skill', 'share_skill_to_brain', 'set_brain_skill_audience', 'delete_brain_skill', 'list_schedules', 'upsert_schedule', 'run_schedule_now', 'delete_schedule', 'list_runs', 'get_run', 'cancel_run',
    'list_conversations', 'show_conversations', 'post_in_conversation', 'archive_conversations', 'restore_conversations', 'delete_conversations', 'list_email_settings', 'list_received_emails',
    'search_connectors', 'list_agent_connectors', 'attach_connector', 'detach_connector', 'list_vault', 'attach_vault_entry', 'detach_vault_entry', 'share_vault_entry', 'rename_vault_entry', 'delete_vault_entry', 'add_vault_entry', 'move_variable_to_vault', 'open_vault', 'send_message', 'list_pending_cards', 'answer_card', 'create_boxes', 'build_team', 'write_agent',
    'rename_box', 'move_box', 'delete_box', 'file_in_box', 'focus_agent', 'show_agents', 'open_connector_setup', 'offer_subscription', 'open_settings', 'recenter_board', 'open_brain_page',
    'read_attachment', 'search_docs', 'analyze_website', 'save_company_website', 'save_profile', 'save_needs', 'list_templates', 'propose_plan', 'install_template',
    'install_shared_agent', 'open_template_card', 'start_agent_setup', 'open_checkout', 'open_template_purchase', 'ask_choice', 'ask_either',
    'ask_input', 'show_templates', 'show_plan', 'show_starter_pack', 'contact_team', 'ask_user', 'request_approval', 'suggest_service',
    'request_secret', 'request_mcp_sign_in', 'request_takeover', 'request_spend', 'notify_user', 'install_complete', 'remote_computers', 'remote_exec',
    'request_computer_access', 'remote_job', 'remote_file_list', 'remote_file_read', 'remote_file_write', 'remote_transfer', 'remote_screen', 'remote_mac_app', 'request_feature',
    'request_computer_link', 'request_health_data', 'routine_nothing_new', 'react_to_message', 'join_meeting', 'meeting_chat_send', 'leave_meeting', 'meeting_recap',
] as const

// The tools that say what they are doing while they run (`activities.*`). A tool missing here falls
// back on its label on each client.
const ACTIVE_TOOLS = [
    'shell_exec', 'fs_read', 'fs_write', 'fs_edit', 'fs_list', 'fs_search', 'shared_read', 'shared_write', 'shared_edit', 'shared_list',
    'shared_search', 'browser_navigate', 'browser_read_fields', 'browser_fill', 'login_create', 'task_run', 'computer', 'computer_open_app', 'web_fetch', 'api_request', 'read_health', 'web_search', 'WebSearch', 'x_search', 'leads_people_search',
    'leads_email_find', 'leads_email_verify', 'leads_phone_find', 'google_serp', 'google_maps_search', 'download', 'memory_write', 'memory_recall', 'conversation_search', 'conversation_read',
    'brain_search', 'brain_read', 'brain_propose', 'brain_write', 'vision_analyze', 'image_generation', 'sound_generation', 'delegate_tasks', 'call_agent', 'team_status', 'team_list_runs',
    'team_get_run', 'ai_status', 'set_own_model', 'skill_read', 'skill_read_file', 'skill_create', 'skill_edit', 'skill_update', 'skill_brain_join', 'skill_share', 'mcp_search', 'tool_search', 'ToolSearch', 'rerun_hub_service_search',
    'rerun_hub_service_install', 'rerun_hub_board_look', 'rerun_hub_board_move', 'list_agents', 'create_agent', 'update_agent', 'send_message', 'list_pending_cards', 'answer_card', 'build_team', 'search_docs', 'rerun_hub_search_docs', 'rerun_hub_email_send', 'rerun_hub_list_threads', 'rerun_hub_write_thread', 'post_in_conversation', 'analyze_website', 'save_company_website',
    'list_templates', 'propose_plan', 'install_template', 'remote_computers', 'remote_exec', 'remote_screen', 'remote_mac_app',
] as const

export type LabelledTool = (typeof LABELLED_TOOLS)[number]
export type ActiveTool = (typeof ACTIVE_TOOLS)[number]

// The `tools` namespace, in the reader's language. The tools of a linked computer name it, and the
// program they ran.
export type ToolCopy = (key: `labels.${LabelledTool}` | `activities.${ActiveTool}` | `paidData.${PaidDataCapability}`, values?: Record<string, string>) => string

const REMOTE_TOOLS = new Set(['remote_exec', 'request_computer_access', 'remote_job', 'remote_file_list', 'remote_file_read', 'remote_file_write', 'remote_transfer', 'remote_screen', 'remote_mac_app'])

const SCREEN_ACTIONS = new Set(['look', 'click', 'double_click', 'right_click', 'move', 'drag', 'type', 'key', 'scroll', 'done'])

// `ffmpeg` out of `/usr/bin/ffmpeg -i …`, empty while the call is still streaming its input.
function programOf(input: unknown): string {
    const { command, commands } = (input ?? {}) as { command?: unknown; commands?: unknown }
    const first = typeof command === 'string' ? command : Array.isArray(commands) && typeof commands[0] === 'string' ? commands[0] : ''
    return first.trim().split(/\s+/)[0]?.replace(/^["']|["']$/g, '').split(/[\\/]/).pop() ?? ''
}

// `#studio-pc` and `ffmpeg` out of `{ computer: "#Studio-PC", command: "/usr/bin/ffmpeg -i …" }`, and
// the action of a step on its screen, with stand-ins while the call is still streaming its input.
function remoteValues(toolName: string, input: unknown): Record<string, string> {
    const { computer, action } = (input ?? {}) as { computer?: unknown; action?: unknown }
    const handle = typeof computer === 'string' ? computer.trim().replace(/^#/, '').toLowerCase() : ''
    const values = { computer: handle || 'computer', program: programOf(input) || 'none' }
    if (toolName === 'remote_mac_app') {
        const app = typeof action === 'string' ? action.split('.')[0] : ''
        return { ...values, app: MAC_APPS.includes(app as MacApp) ? app! : 'other' }
    }
    return toolName === 'remote_screen' ? { ...values, action: typeof action === 'string' && SCREEN_ACTIONS.has(action) ? action : 'other' } : values
}

const labelledTools = new Set<string>(LABELLED_TOOLS)
const activeTools = new Set<string>(ACTIVE_TOOLS)

const isLabelledTool = (toolName: string): toolName is LabelledTool => labelledTools.has(toolName)
const isActiveTool = (toolName: string): toolName is ActiveTool => activeTools.has(toolName)

export function toolActivityOf(toolName: string, input: unknown, t: ToolCopy): string | undefined {
    const capability = toolName === PAID_DATA_TOOL ? capabilityOfCall(toolName, input) : null
    if (capability) return t(`paidData.${capability}`)
    if (!isActiveTool(toolName)) return undefined
    return REMOTE_TOOLS.has(toolName) ? t(`activities.${toolName}`, remoteValues(toolName, input)) : t(`activities.${toolName}`)
}

export function isKnownTool(toolName: string): boolean {
    return isLabelledTool(toolName)
}

export function formatToolName(name: string): string {
    return name
        .replace(/_/g, ' ')
        .trim()
        .replace(/\b\w/g, c => c.toUpperCase())
}

// A paid_data call is named after the capability it bought: "Reading TikTok", not "Paid data".
export function toolLabelOf(toolName: string, input: unknown, t: ToolCopy): string {
    const capability = toolName === PAID_DATA_TOOL ? capabilityOfCall(toolName, input) : null
    if (capability) return t(`paidData.${capability}`)
    if (isLabelledTool(toolName)) return REMOTE_TOOLS.has(toolName) ? t(`labels.${toolName}`, remoteValues(toolName, input)) : t(`labels.${toolName}`)
    const name = ranToolName(toolName, input)
    if (name.startsWith('mcp_')) return formatToolName(name.replace(/^mcp__?/, '').replace(/__/g, ' '))
    return formatToolName(name)
}

const HEADLINE_ARGS = ['preview', 'command', 'path', 'query', 'url']

const isReadable = (value: unknown): value is string => typeof value === 'string' && !!value && !isUuid(value.trim())

export const argsOf = (input: unknown) => (input && typeof input === 'object' ? (input as Record<string, unknown>) : undefined)

// The calls a paid app runs a tool of its directory through: any of them, or one that only reads, which
// goes through without a yes on an account that asks before posting.
export const APP_RUN_TOOL = 'run_tool'
export const APP_READ_TOOL = 'read_tool'

// A tool name as its server lists it, whichever prefix a provider or a model put before it.
export function bareToolName(name: string, server: string): string {
    const prefix = [`mcp__${server}__`, `${server}__`, `${server}_`].find(candidate => name.startsWith(candidate))
    return prefix ? name.slice(prefix.length) : name
}

// A step that ran a tool of an app's directory is named after that tool, under the server prefix
// of the call, not after the call.
export function ranToolName(toolName: string, input: unknown): string {
    const call = [APP_RUN_TOOL, APP_READ_TOOL].find(name => toolName.endsWith(`_${name}`))
    if (!call) return toolName
    const ran = argsOf(input)?.tool
    if (typeof ran !== 'string' || !ran) return toolName
    const head = toolName.slice(0, -call.length)
    return head + bareToolName(ran, trimEndMatching(head.replace(/^mcp__/, ''), /_/))
}

const LABEL_VALUE_MAX = 80

// The few values of a call its label and its gesture read, and nothing else of it: what may leave the
// machine to say what a coworker is doing.
export function labelInputOf(toolName: string, input: unknown): Record<string, string> | undefined {
    const args = argsOf(input)
    if (!args) return undefined
    const read: Record<string, unknown> = {}
    if (toolName === PAID_DATA_TOOL) read.capability = args.capability
    else if (REMOTE_TOOLS.has(toolName)) Object.assign(read, { computer: args.computer, command: programOf(args), action: args.action })
    else if (ranToolName(toolName, args) !== toolName) read.tool = args.tool
    const kept = Object.entries(read).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '' && entry[1].length <= LABEL_VALUE_MAX)
    return kept.length > 0 ? Object.fromEntries(kept) : undefined
}

export function agentIdOf(input: unknown): string | undefined {
    const agentId = argsOf(input)?.agentId
    return typeof agentId === 'string' && agentId ? agentId : undefined
}

// The one line of detail a step shows after its label: what it ran, read or looked up.
export function toolHeadline(input: unknown, agentName?: string): string | undefined {
    const args = argsOf(input)
    if (!args) return undefined
    // A paid_data call says what it looked up, not which capability: the label already names it.
    if (typeof args.capability === 'string' && argsOf(args.params)) return toolHeadline(args.params)
    // Same for a tool an app runs by name from its directory: the label names the tool that ran.
    if (typeof args.tool === 'string' && argsOf(args.arguments)) return toolHeadline(args.arguments)
    const named = HEADLINE_ARGS.map(name => args[name]).find(isReadable)
    return named ?? (agentName || Object.values(args).find(isReadable))
}

const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|bmp)$/i

// The image a step looks at, and whether it already exists: a screenshot is only on disk once the
// browser has taken it, while the file vision_analyze opens is there from the start.
export function toolImagePathOf(toolName: string, input: unknown, done: boolean): string | null {
    const args = argsOf(input)
    if (!args) return null
    const path = toolName === 'vision_analyze' ? args.imagePath : toolName === 'browser_navigate' ? args.screenshotPath : toolName === 'fs_read' ? args.path : undefined
    if (typeof path !== 'string' || !IMAGE_PATH.test(path.trim())) return null
    if (toolName === 'browser_navigate' && !done) return null
    return path.trim()
}
