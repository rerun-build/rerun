import { FULL_ACCESS, isWhiteLabel, type Brand, type CheckinReason, type ForemanBrief, type ForemanToolGroup, type ForemanToolSpec, type WorkspaceFeatures } from '@rerun/contracts'

import { brandTools } from '@/lib/brand/text'
import { toolAllowed } from '@/lib/workspace/feature-tools'

import { brandOf, isMobileApp, pendingForemanInstall, type ForemanState } from './phase'
import { foremanCheckinInstructions } from './checkin-prompt'
import { asksForAName, foremanEngineInstructions, owesWebsite } from './prompt'
import { capabilitiesToolDef, CAPABILITIES_TOOL_NAME, forTheChiefOfStaff, lookToolDef, LOOK_TOOL_NAME } from './foreman-tool-overrides'
import { FOREMAN_BOX_MOVE_TOOL_DEFS, FOREMAN_BOX_TOOL_DEFS, FOREMAN_BRAIN_FILING_TOOL_NAMES, FOREMAN_BRAIN_SKILL_TOOL_NAMES, FOREMAN_CLIENT_TOOL_DEFS, FOREMAN_DOCS_TOOL_DEFS, FOREMAN_EMAIL_TOOL_NAMES, FOREMAN_INBOX_TOOL_DEFS, FOREMAN_INSTALL_TOOL_DEFS, FOREMAN_MCP_TOOL_NAMES, FOREMAN_ONBOARDING_TOOL_DEFS, FOREMAN_ROUTE_TOOL_NAMES, FOREMAN_CONVERSATION_TOOL_NAMES, FOREMAN_CONVERSATION_CARD_TOOL_DEFS, FOREMAN_POST_NOTE_TOOL_DEFS, FOREMAN_SELF_TOOL_DEFS, FOREMAN_VARIABLE_MOVE_TOOL_DEFS, FOREMAN_VAULT_TOOL_DEFS, FOREMAN_VAULT_TOOL_NAMES, accountToolDef, forAnOrganization, type ForemanClientToolName, type ForemanToolDef } from './tool-defs'

// The belt of the foreman that runs on the engine. Everything the hub executes goes through
// POST /api/hub; the board gestures only reach the browser, as transient data parts, so nothing
// here waits on the user except the engine's own ask_user and request_approval. Its files, shell,
// web and sub-agents are the engine's own builtins, not declared here.
//
// Left out on purpose: the widgets (a plan card, a checkout), which the engine cannot render, the
// attachment tools, since a file sent to it lands in its own workspace where its fs_ tools already
// read it, and the onboarding writes (profile, needs), which belong to a person going through
// it on the hub, never to the foreman that takes over once the team is built.

// Drawn as rows under the message in every app, the mobile one included.
const ROW_INTENT_TOOL_NAMES = new Set<ForemanClientToolName>(['show_agents', 'open_connector_setup'])
// Only move the board or open a panel of the web app: anywhere else they do nothing.
const BOARD_INTENT_TOOL_NAMES = new Set<ForemanClientToolName>(['focus_agent', 'open_settings', 'open_template_card', 'recenter_board', 'open_brain_page'])
const VAULT_INTENT_TOOL_NAMES = new Set<ForemanClientToolName>(['open_vault'])

export const FOREMAN_ENGINE_ONBOARDING_TOOL_NAMES: ReadonlySet<string> = new Set(['analyze_website', 'list_templates', 'install_template', 'install_shared_agent', 'start_agent_setup'])

// createAgent and createBoxes read then write without a transaction: two in the same step would
// take the same handle, the same cell, or the same free slot of the plan. An install creates agents
// the same way.
const SERIAL_TOOL_NAMES = new Set<string>(['create_agent', 'create_boxes', 'move_box', 'install_template', 'install_shared_agent', 'invite_members'])

// The foreman holds a database of its own under the engine's db_query and db_execute, the names every
// coworker has: the account tools that reach a coworker's database take another name on its belt, so
// neither replaces the other. The account MCP server keeps the original names.
const BELT_NAMES: Readonly<Record<string, string>> = { db_query: 'coworker_db_query', db_execute: 'coworker_db_execute' }
const ACCOUNT_NAMES: Readonly<Record<string, string>> = { ...Object.fromEntries(Object.entries(BELT_NAMES).map(([account, belt]) => [belt, account])), [LOOK_TOOL_NAME]: 'update_agent', [CAPABILITIES_TOOL_NAME]: 'update_agent' }
const RENAMED_MENTION = /(?<!\w)(db_query|db_execute)(?!\w)/g

export function accountToolNameOf(beltName: string): string {
    return ACCOUNT_NAMES[beltName] ?? beltName
}

function onBelt(def: ForemanToolDef): ForemanToolDef {
    return { ...def, name: BELT_NAMES[def.name] ?? def.name, description: def.description.replace(RENAMED_MENTION, name => BELT_NAMES[name]) }
}

// The account MCP server points list_tables at its own tool for the shared database; the Chief of Staff
// reaches that database with the engine's shared_db_ tools, and is not handed the hub's.
const SHARED_DB_ON_THE_HUB = 'see list_space_tables.'
const SHARED_DB_ON_THE_ENGINE = 'your shared_db_ tools reach it.'

function withSharedDbOnTheEngine(def: ForemanToolDef): ForemanToolDef {
    return { ...def, description: def.description.replace(SHARED_DB_ON_THE_HUB, SHARED_DB_ON_THE_ENGINE) }
}

const HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_MCP_TOOL_NAMES.map(accountToolDef), lookToolDef(accountToolDef('update_agent')), capabilitiesToolDef(accountToolDef('update_agent')), ...FOREMAN_BOX_TOOL_DEFS, ...FOREMAN_DOCS_TOOL_DEFS, ...FOREMAN_SELF_TOOL_DEFS, ...FOREMAN_INBOX_TOOL_DEFS, ...FOREMAN_ONBOARDING_TOOL_DEFS.filter(def => FOREMAN_ENGINE_ONBOARDING_TOOL_NAMES.has(def.name))].map(onBelt).map(withSharedDbOnTheEngine).map(forTheChiefOfStaff)

const VAULT_HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_VAULT_TOOL_NAMES.map(accountToolDef), ...FOREMAN_VAULT_TOOL_DEFS]
const VARIABLE_MOVE_HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_VARIABLE_MOVE_TOOL_DEFS]
const ROUTE_HUB_TOOL_DEFS: ForemanToolDef[] = FOREMAN_ROUTE_TOOL_NAMES.map(accountToolDef)
const CONVERSATION_HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_CONVERSATION_TOOL_NAMES.map(accountToolDef), ...FOREMAN_CONVERSATION_CARD_TOOL_DEFS]
const POST_NOTE_HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_POST_NOTE_TOOL_DEFS]
const EMAIL_HUB_TOOL_DEFS: ForemanToolDef[] = FOREMAN_EMAIL_TOOL_NAMES.map(accountToolDef)
const BRAIN_FILING_HUB_TOOL_DEFS: ForemanToolDef[] = FOREMAN_BRAIN_FILING_TOOL_NAMES.map(accountToolDef)
// Past the 64 tools a box that has not been updated takes: there, an organization's install instructions
// open the first conversation only, with nothing to end them.
const INSTALL_HUB_TOOL_DEFS: ForemanToolDef[] = [...FOREMAN_INSTALL_TOOL_DEFS]

// The account MCP server tells an outside assistant that signing in stays in the app. The Chief of
// Staff adds through add_vault_entry and opens the Vault on what is left for the user.
const VAULT_ADDING_IN_THE_APP = 'Signing an entry in and typing its credentials happen in the Rerun app (workspace menu, Vault), never here: add_vault_entry adds an app or a custom MCP server without any.'
const VAULT_ADDING_BY_THE_FOREMAN =
    "Nothing is ever typed here: add an entry with add_vault_entry, a key with request_secret and its vault option, and open_vault on one that waits on a sign-in. Read it before plugging an app into a coworker, and when a coworker says it cannot reach an app: an entry waiting on a sign-in is the usual cause. You act with the rights of the person you are talking to: when a Vault tool refuses, say what it takes (an admin, or Can manage on the coworker's Box) rather than trying again."
const VARIABLE_MOVED_BY_THE_FOREMAN = 'A key the user already gave as a variable, yours or a coworker\'s, reaches other coworkers with move_variable_to_vault, never by asking for it again.'
const PENDING_CARDS_ANSWERED =
    'Asked to clear their inbox, to answer what waits on them or to tell a coworker yes: read the cards, answer the ones the user gave you the answer to or plainly decided already, and ask them with ask_user about the rest instead of guessing. Then tell them, card by card, what you answered.'

// A box with ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT signs a custom MCP server of the Vault in from a card of the
// chat, the phone's included. An app keeps the Vault, and so does every entry of an older box.
const SIGN_IN_FROM_THE_VAULT = 'and open_vault on one that waits on a sign-in.'
const SIGN_IN_FROM_A_CARD = 'request_mcp_sign_in with its `server` on a custom MCP server that waits on a sign-in, and open_vault on an app that does.'
const ADDED_THEN_THE_VAULT = 'waits on the user, so call open_vault on it and they finish it there;'
const ADDED_THEN_A_CARD = 'waits on the user: call request_mcp_sign_in for a custom MCP server that waits on a sign-in, open_vault for the rest, and they finish it there;'

function withMcpSignInCard(def: ForemanToolDef): ForemanToolDef {
    return { ...def, description: def.description.replace(SIGN_IN_FROM_THE_VAULT, SIGN_IN_FROM_A_CARD).replace(ADDED_THEN_THE_VAULT, ADDED_THEN_A_CARD) }
}

// What to do with what list_vault and list_pending_cards find goes to a chat only: a check-in reads, and
// holds none of the tools these rules send it to.
function forAChat(def: ForemanToolDef, variableMove: boolean): ForemanToolDef {
    if (def.name === 'list_pending_cards') return { ...def, description: `${def.description} ${PENDING_CARDS_ANSWERED}` }
    if (def.name === 'list_vault') return { ...def, description: def.description.replace(VAULT_ADDING_IN_THE_APP, variableMove ? `${VAULT_ADDING_BY_THE_FOREMAN} ${VARIABLE_MOVED_BY_THE_FOREMAN}` : VAULT_ADDING_BY_THE_FOREMAN) }
    return def
}

// A box with ENGINE_CAPABILITY_SERVICE_TARGET keeps the agentId of suggest_service: a paid app goes to
// its coworker from a card in the chat. An older one drops it, so the Vault stays the way in.
const PAID_APP_FROM_THE_VAULT = 'A paid app (LinkedIn Pro, WhatsApp Pro) is not added here: open_vault without an entry, and they add it from there.'
const PAID_APP_FROM_A_CARD = 'A paid app (LinkedIn Pro, WhatsApp Pro) is not added here: offer it with suggest_service, with the agentId of the coworker that needs it, and the user picks or adds its account on the card.'
const PAID_APP_ON_A_COWORKER = "A paid app (LinkedIn Pro, WhatsApp Pro) is never attached here: offer it with suggest_service and the coworker's agentId, and the user picks its account on the card in this chat."

function withServiceTarget(def: ForemanToolDef): ForemanToolDef {
    const description = def.description.replace(PAID_APP_FROM_THE_VAULT, PAID_APP_FROM_A_CARD)
    return { ...def, description: def.name === 'attach_connector' ? `${description} ${PAID_APP_ON_A_COWORKER}` : description }
}

const BRAIN_SKILL_HUB_TOOL_DEFS: ForemanToolDef[] = FOREMAN_BRAIN_SKILL_TOOL_NAMES.map(accountToolDef).map(forTheChiefOfStaff)

// Where a turn of the Chief of Staff is read: the web or desktop app, which draws the board (`board`),
// the mobile app (`app`), or an assistant outside Rerun through the account MCP server (`api`).
export type ForemanTurnSurface = 'board' | 'app' | 'api'

export function foremanTurnSurface(state: Pick<ForemanState, 'client'>, source: string | undefined): ForemanTurnSurface {
    if (source === 'api') return 'api'
    return isMobileApp(state) ? 'app' : 'board'
}

type ForemanBriefOptions = { greeting?: boolean; typed?: boolean; allowed?: WorkspaceFeatures; planCard?: boolean; surface?: ForemanTurnSurface }

// What the box can take beyond the belt every box takes: `vault` is a box with ENGINE_CAPABILITY_FOREMAN_VAULT,
// `brainSkills` one with ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE,
// `serviceTarget` one with ENGINE_CAPABILITY_SERVICE_TARGET, `toolRules` one with ENGINE_CAPABILITY_FOREMAN_TOOL_RULES,
// `variableMove` one with ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS, `mcpSignIn` one with ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT,
// `threadNote` one with ENGINE_CAPABILITY_THREAD_NOTE.
export type ForemanBoxFeatures = { vault?: boolean; brainSkills?: boolean; serviceTarget?: boolean; toolRules?: boolean; variableMove?: boolean; mcpSignIn?: boolean; threadNote?: boolean }

function hubToolDefs({ vault = false, brainSkills = false, serviceTarget = false, variableMove = false, threadNote = false }: ForemanBoxFeatures): ForemanToolDef[] {
    const defs = [...HUB_TOOL_DEFS, ...(brainSkills ? BRAIN_SKILL_HUB_TOOL_DEFS : []), ...(vault ? [...VAULT_HUB_TOOL_DEFS, ...(variableMove ? VARIABLE_MOVE_HUB_TOOL_DEFS : []), ...FOREMAN_BOX_MOVE_TOOL_DEFS, ...ROUTE_HUB_TOOL_DEFS, ...CONVERSATION_HUB_TOOL_DEFS, ...(threadNote ? POST_NOTE_HUB_TOOL_DEFS : []), ...EMAIL_HUB_TOOL_DEFS, ...BRAIN_FILING_HUB_TOOL_DEFS, ...INSTALL_HUB_TOOL_DEFS] : [])]
    return serviceTarget ? defs.map(withServiceTarget) : defs
}

// The tools the hub runs for a box, whatever it can take: a turn the box started on an older brief
// still reaches them.
export const FOREMAN_ENGINE_HUB_TOOL_NAMES: ReadonlySet<string> = new Set([...HUB_TOOL_DEFS, ...BRAIN_SKILL_HUB_TOOL_DEFS, ...VAULT_HUB_TOOL_DEFS, ...VARIABLE_MOVE_HUB_TOOL_DEFS, ...FOREMAN_BOX_MOVE_TOOL_DEFS, ...ROUTE_HUB_TOOL_DEFS, ...CONVERSATION_HUB_TOOL_DEFS, ...POST_NOTE_HUB_TOOL_DEFS, ...EMAIL_HUB_TOOL_DEFS, ...BRAIN_FILING_HUB_TOOL_DEFS, ...INSTALL_HUB_TOOL_DEFS].map(def => def.name))

// What a check-in may call on the hub: reads, nothing that creates, changes, sends or runs anything.
// Named one by one, so a tool added to the belt stays out of a check-in until someone puts it here.
export const FOREMAN_READ_TOOL_NAMES: ReadonlySet<string> = new Set([
    'list_spaces',
    'list_agents',
    'get_team_status',
    'get_agent',
    'list_ai_connections',
    'list_skills',
    'get_skill',
    'read_skill_file',
    'list_brain_skills',
    'get_brain_skill',
    'list_schedules',
    'list_runs',
    'get_run',
    'list_triggers',
    'search_connectors',
    'list_agent_connectors',
    'list_connectors',
    'list_tables',
    'coworker_db_query',
    'list_agent_shares',
    'search_docs',
    'list_pending_cards',
    'list_vault',
    'list_email_settings',
    'list_received_emails',
])

// The hub tools the engine does not send on every step: the Chief of Staff finds them with tool_search
// and runs them with tool_call. Two kinds of group go here, each one whole:
// - the twin of an engine family that is itself on demand (its own schedule_, trigger_ and app catalog
//   tools): left in the list beside a twin the model cannot see, the hub tool gets used in its place,
//   on the wrong coworker;
// - a group few conversations need (a month of calls, RER-616: under one run in ten; RER-1061, 980 runs of
//   30 boxes: models 2.3 %, a coworker's skills 3.6 %, members 0 %). Each one stands alone: a group that
//   turns out to serve more runs leaves this list and its tools go back to every step.
// A board gesture is never here: it only works called right away. The rule a tool carries rides with it.
export const FOREMAN_ON_DEMAND_GROUPS: readonly ForemanToolGroup[] = [
    { name: 'coworker_schedules', description: "Any coworker's scheduled tasks, by its id; yours are the schedule_ tools.", tools: ['list_schedules', 'upsert_schedule', 'run_schedule_now', 'delete_schedule'] },
    { name: 'coworker_triggers', description: "Any coworker's webhook triggers, by its id; yours are the trigger_ tools.", tools: ['list_triggers', 'upsert_trigger', 'test_trigger', 'rotate_trigger_token', 'delete_trigger'] },
    { name: 'coworker_apps', description: "A coworker's apps from the catalog: search, list, attach, detach; yours are the rerun_hub_service_ tools.", tools: ['search_connectors', 'list_connectors', 'list_agent_connectors', 'attach_connector', 'detach_connector'] },
    // The twin of the Chief of Staff's own db_ tools, which stay in the list: its database section names these.
    { name: 'coworker_databases', description: "A coworker's own database, by its id: its tables, read it, change it; yours are the db_ tools.", tools: ['list_tables', 'coworker_db_query', 'coworker_db_execute'] },
    { name: 'shares', description: 'Share one or more coworkers by a link other workspaces install from.', tools: ['plan_agent_share', 'create_agent_share', 'list_agent_shares', 'revoke_agent_share'] },
    { name: 'coworker_look', description: 'How a coworker looks: colour, eyes, mouth, material, sticker.', tools: [LOOK_TOOL_NAME] },
    { name: 'coworker_capabilities', description: "What a coworker may use: switch its capability families or its self-improvement, only on the user's explicit word.", tools: [CAPABILITIES_TOOL_NAME] },
    { name: 'models', description: 'What the coworkers run on: AI connections, models, the default, the backups, Smart routing and its routes. For any question or change of a model, a subscription or an AI provider.', tools: ['list_ai_connections', 'set_default_model', 'set_backup_models', 'set_model_routes', 'enable_smart_routing_for_all'] },
    { name: 'coworker_skills', description: "Any coworker's skills, by its id; yours are the skill_ tools.", tools: ['list_skills', 'get_skill', 'read_skill_file', 'upsert_skill', 'delete_skill'] },
    { name: 'brain_skills', description: "The skills of the Brain, one copy several coworkers share: list them, read one, change what one says once the user approved, share a coworker's skill into it, change who uses one, delete one.", tools: ['list_brain_skills', 'get_brain_skill', 'update_brain_skill', 'share_skill_to_brain', 'set_brain_skill_audience', 'delete_brain_skill'] },
    { name: 'conversations', description: "The coworkers' conversations and the user's own with you: find one and hand it back as a card that reopens it, read one (the session id they paste is its conversationId), write a note in another one of the user's with you when they ask, or tidy them (archive, restore or delete several at once).", tools: ['list_conversations', 'show_conversations', 'read_conversation', 'post_in_conversation', 'archive_conversations', 'restore_conversations', 'delete_conversations'] },
    { name: 'emails', description: "The team's own email addresses: every coworker's address and who may write to it, and the mail people outside the workspace sent there. Read only.", tools: ['list_email_settings', 'list_received_emails'] },
    { name: 'inbox', description: "The cards your coworkers left waiting on the user (questions, approvals, spends, apps, keys): read them, answer one in the user's name.", tools: ['list_pending_cards', 'answer_card'] },
    { name: 'members', description: 'Invite people to the workspace by email.', tools: ['invite_members'] },
    { name: 'vault', description: 'The Vault, where the apps, keys and MCP servers of the coworkers are kept once and lent to them.', tools: ['list_vault', 'add_vault_entry', 'move_variable_to_vault', 'attach_vault_entry', 'detach_vault_entry', 'share_vault_entry', 'rename_vault_entry', 'delete_vault_entry'] },
]

// Its own name and the company website are asked for once, when the workspace is new: past that, a
// rename or a new website is rare (a month of calls: 0.3 % of runs), and the three tools wait on demand.
// While the prompt asks for them they stay in the list, where the model calls them right away.
const WORKSPACE_PROFILE_GROUP: ForemanToolGroup = {
    name: 'workspace_profile',
    description: 'Your own name and the company website: set them, or read what a company does from its site.',
    tools: ['set_name', 'save_company_website', 'analyze_website'],
}

// The Boxes are laid out while the board is empty, which the board map asks for right away: held back
// only once there is one.
const BOXES_GROUP: ForemanToolGroup = {
    name: 'boxes',
    description: 'The Boxes of the board: create, rename, move, delete or list them, and file a page of the Brain or a shared file under one.',
    tools: ['create_boxes', 'rename_box', 'move_box', 'delete_box', 'list_spaces', 'file_in_box'],
}

// The groups whose tools the prompt asks for right away while the workspace is new. The library stays
// in the list: the first coworkers are offered from it when a workspace is greeted, and the answer to
// that offer, the step that converts, comes a turn later.
function groupsPastSetUp(state: ForemanState): ForemanToolGroup[] {
    const profileAsked = asksForAName(state) || owesWebsite(state)
    return [...(profileAsked ? [] : [WORKSPACE_PROFILE_GROUP]), ...(state.spaces.length > 0 ? [BOXES_GROUP] : [])]
}

// Only the tools this brief carries, and no group left empty: a box without the Vault has no vault group.
function toolsOnDemand(tools: ForemanToolSpec[], state: ForemanState): ForemanToolGroup[] {
    const held = new Set(tools.filter(tool => tool.kind === 'hub').map(tool => tool.name))
    return [...FOREMAN_ON_DEMAND_GROUPS, ...groupsPastSetUp(state)].map(group => ({ ...group, tools: group.tools.filter(name => held.has(name)) })).filter(group => group.tools.length > 0)
}

// Under the brand of the workspace, whose clients have no bill to open and no price to read when it is an organization's.
function spec(declared: ForemanToolDef, kind: ForemanToolSpec['kind'], brand: Brand): ForemanToolSpec {
    const [def] = brandTools([isWhiteLabel(brand) ? forAnOrganization(declared, brand) : declared], brand)
    return { name: def.name, description: def.description, inputSchema: def.inputSchema as Record<string, unknown>, kind, serial: SERIAL_TOOL_NAMES.has(def.name) }
}

// The brief of a check-in: its charter, and only the hub tools that read. No board gesture: nobody
// is watching.
export function foremanCheckinBrief(state: ForemanState, reason: CheckinReason, features: ForemanBoxFeatures = {}): ForemanBrief {
    return {
        instructions: foremanCheckinInstructions(state, reason),
        tools: hubToolDefs(features)
            .filter(def => FOREMAN_READ_TOOL_NAMES.has(def.name))
            .map(def => spec(def, 'hub', brandOf(state))),
    }
}

function intentSent(name: ForemanClientToolName, state: ForemanState, { surface = 'board', planCard, vault }: Pick<ForemanBriefOptions, 'surface' | 'planCard'> & ForemanBoxFeatures): boolean {
    if (ROW_INTENT_TOOL_NAMES.has(name)) return true
    if (name === 'offer_subscription') return !!planCard
    if (surface !== 'board') return false
    return BOARD_INTENT_TOOL_NAMES.has(name) || (!!vault && !isMobileApp(state) && VAULT_INTENT_TOOL_NAMES.has(name))
}

// A tool whose answer is a card the chat draws: an assistant outside Rerun (`api`) would get an empty
// answer, so there it finds the conversations with list_conversations and names them.
const CARD_HUB_TOOL_NAMES = new Set<string>(FOREMAN_CONVERSATION_CARD_TOOL_DEFS.map(def => def.name))

function drawnOn(name: string, surface: ForemanTurnSurface | undefined): boolean {
    return surface !== 'api' || !CARD_HUB_TOOL_NAMES.has(name)
}

const INSTALL_TOOL_NAMES = new Set<string>(FOREMAN_INSTALL_TOOL_DEFS.map(def => def.name))

function installStillOwed(name: string, state: ForemanState): boolean {
    return !INSTALL_TOOL_NAMES.has(name) || pendingForemanInstall(state.foreman) !== null
}

// `allowed`: what the organization that runs the workspace leaves its client; a tool it closed is
// refused by the hub anyway, so the Chief of Staff is not handed it to offer.
// `planCard`: the turn is read where the plan card is drawn (drawsPlanCard), so offer_subscription is on the belt.
// `surface`: where the turn is read (foremanTurnSurface). The gestures that move the board go only where a
// board is drawn: anywhere else they would succeed without doing anything, on every call.
export function foremanEngineBrief(state: ForemanState, options: ForemanBriefOptions & ForemanBoxFeatures = {}): ForemanBrief {
    const brand = brandOf(state)
    const allowed = options.allowed ?? FULL_ACCESS
    const mcpSignIn = !!options.mcpSignIn && options.surface !== 'api'
    const tools = [...hubToolDefs(options).filter(def => toolAllowed(allowed, def.name) && drawnOn(def.name, options.surface) && installStillOwed(def.name, state)).map(def => forAChat(def, !!options.vault && !!options.variableMove)).map(def => (mcpSignIn ? withMcpSignInCard(def) : def)).map(def => spec(def, 'hub', brand)), ...FOREMAN_CLIENT_TOOL_DEFS.filter(def => intentSent(def.name, state, options)).map(def => spec(def, 'intent', brand))]
    return { instructions: foremanEngineInstructions(state, { ...options, credits: allowed.credits }), tools, toolsOnDemand: toolsOnDemand(tools, state) }
}
