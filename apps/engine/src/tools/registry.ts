import { TASK_RUN_TOOL, engineToolsDenied } from '@rerun/contracts'
import { asSchema, jsonSchema, type Tool, type ToolSet } from 'ai'
import { filesystemTools } from './builtin/filesystem.js'
import { sharedTools } from './builtin/shared.js'
import { shellTools } from './builtin/shell.js'
import { webTools } from './builtin/web.js'
import { apiRequestTools } from './builtin/api-request.js'
import { memoryTools } from './builtin/memory.js'
import { dbTools } from './builtin/db.js'
import { sharedDbTools } from './builtin/shared-db.js'
import { brainTools, foremanBrainTools } from './builtin/brain.js'
import { onlySkillReading, skillTools } from './builtin/skills.js'
import { myCapabilitiesTool } from './builtin/my-capabilities.js'
import { skillProposeTool } from './builtin/skill-propose.js'
import { selfTools } from './builtin/self.js'
import { scheduleTools } from './builtin/schedule.js'
import { triggerTools } from './builtin/trigger.js'
import { delegateTools } from './builtin/delegate.js'
import { delegationRoutes } from '../agents/routing.js'
import { callAgentTools } from './builtin/call-agent.js'
import { teamTools } from './builtin/team.js'
import { createAgentTools } from './builtin/create-agent.js'
import { aiStatusTools } from './builtin/ai-status.js'
import { browserTools } from './builtin/browser.js'
import { pageFieldTools } from './builtin/page-fields.js'
import { loginTools } from './builtin/logins.js'
import { listTaughtTasks } from '../taught-tasks/store.js'
import { visionTools } from './builtin/vision.js'
import { computerTools, runOffersComputer } from './builtin/computer.js'
import { endRunScreenSessions } from '../remote/screen-sessions.js'
import { notifyTools } from './builtin/notify.js'
import { foremanHubTools, hubTools } from './builtin/hub.js'
import { paidDataTools } from './builtin/paid-data.js'
import { paidDataOffered } from '../paid-data/price.js'
import { meetingTools } from './builtin/meetings.js'
import { meetingsRunHere } from '../meetings/bot.js'
import { cardTools } from './builtin/cards.js'
import { askUserTool, isHitlToolName, mcpSignInTool, offersTakeover, requestApprovalTool, requestComputerLinkTool, requestFeatureTool, requestSecretTool, requestTakeoverTool, suggestServiceTool } from './builtin/hitl.js'
import { installTools } from './builtin/install.js'
import { foremanToolGroups, foremanTools } from './builtin/foreman.js'
import { healthDataTools, requestHealthDataTool, unsharedHealthTool } from './builtin/health-data.js'
import { memberInstructionsTools } from './builtin/member-instructions.js'
import { reportToMemberTool } from './builtin/checkin.js'
import { reactTools } from './builtin/react.js'
import { routineOutcomeTools } from './builtin/routine-outcome.js'
import { agentFilesTools } from './builtin/agent-files.js'
import { conversationTools } from './builtin/conversation.js'
import { hasPendingSetup } from '../agents/setup.js'
import { pooledMcpServers, pooledMcpToolSet } from './mcp-pool.js'
import { capToolSet, toolResultReadTool } from './builtin/tool-result-file.js'
import { withReadLedger } from './read-ledger.js'
import { mcpToolNameFor } from './mcp.js'
import { guardText, type UntrustedGuard } from '../security/guard.js'
import { untrustedSourceOf } from '../security/tool-sources.js'
import { MCP_CALL_TOOL, MCP_SEARCH_TOOL, mcpSearchTool, mcpToolCatalog, mcpToolsAreDeferred, type McpCatalogEntry } from './mcp-search.js'
import { mcpCallTool } from './mcp-wire.js'
import { MAX_SENT_TOOLS, NO_MCP, TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, bridgedToolCallTool, checkingItsArguments, heldGroup, heldToolOf, heldToolsOf, toolCallTool, toolSearchTool, type HeldGroup, type McpReach } from './tool-search.js'
import { onDemandFamilyNote, switchedOffFamilies, type CapabilityKey } from './catalog.js'
import { boxHasRoutines, boxHasTriggers, productText } from '../brand/brand.js'
import { CLI_PROVIDERS } from '../agents/providers.js'
import { providerRuntime } from '../agents/provider-registry.js'
import { closeAgentDb } from '../db/agentDb.js'
import type { RunContext } from '../runtime/context.js'
import { noComputerLinked } from '../agents/remote-computers-note.js'
import { agentMcpServers, offersVaultSignIn } from '../vault/runtime.js'
import { remoteComputerTools } from './builtin/remote.js'
import { offeredMacApps, remoteMacAppTools } from './builtin/remote-mac-apps.js'
import { remoteComputersEnabled } from '../config/env.js'
import { readComputers } from '../remote/store.js'
import { listComputerViews } from '../remote/registry.js'
import { readingMcp, runToolsConfig, withoutWritingTools } from './read-only.js'
import { askingServers, askingWhereAsked } from './ask-before-writing.js'

// The engine's own search and call tools: a server's tool of one of these names is not one the model
// reaches through them.
const ROUTING_TOOL_NAMES: ReadonlySet<string> = new Set([MCP_SEARCH_TOOL, MCP_CALL_TOOL, TOOL_SEARCH_TOOL, TOOL_CALL_TOOL])

// What a check-in of the Chief of Staff may call: it reads the workspace and suggests, nothing more.
// A list of names rather than of families, so a tool added to a family later is refused until it is
// named here. Shell, sub-coworkers, calls to coworkers, the browser and the computers, the cards that
// ask someone, every write and the MCP servers stay out, and so do the team, the credit and the
// catalog: a check-in reads them through the hub tools of its brief.
export const CHECKIN_TOOL_NAMES: ReadonlySet<string> = new Set([
    'fs_read',
    'fs_list',
    'fs_search',
    'shared_read',
    'shared_list',
    'shared_search',
    'agent_files_read',
    'agent_files_list',
    'agent_files_search',
    'web_search',
    'web_fetch',
    'tool_result_read',
    'conversation_search',
    'conversation_read',
    'memory_recall',
    'skill_list',
    'skill_read',
    'skill_read_file',
    'skill_brain_list',
    'brain_search',
    'brain_read',
    'brain_proposals',
    'schedule_list',
    'schedule_get',
    'trigger_list',
    'trigger_get',
    'db_query',
    'db_schema',
    'shared_db_query',
    'shared_db_schema',
    'report_to_member',
])

// A subscription searches with its own tool (a CLI's, see CLAUDE_RUN_TOOLS; Grok's, see grokSearchFetch), unless
// the account was refused it.
function ownsWebSearch(ctx: RunContext): boolean {
    const runtime = providerRuntime(ctx.provider)
    return runtime.ownWebSearch && !runtime.ownWebSearchRefused?.(ctx.agent.resolved.connection)
}

// With routines off, no coworker keeps any; the Chief of Staff still keeps its promises to come back.
function routineTools(ctx: RunContext, { runsTasks = false }: { runsTasks?: boolean } = {}): ToolSet {
    if (boxHasRoutines()) return scheduleTools(ctx, { runsTasks })
    return ctx.agent.config.kind === 'foreman' ? scheduleTools(ctx, { checkInsOnly: true }) : {}
}

// The hub tools of a check-in's brief are its own read-only ones, and the token it came with opens
// nothing else on the hub. No board gesture: nobody is watching.
function checkinTools(ctx: RunContext): ToolSet {
    const cfg = ctx.agent.config.tools
    const offered: ToolSet = {
        ...filesystemTools(ctx),
        ...sharedTools(ctx),
        ...agentFilesTools(),
        ...toolResultReadTool(ctx.agent.id),
        ...conversationTools(ctx),
        ...(cfg.web ? webTools(ctx) : {}),
        ...(cfg.memory ? memoryTools(ctx) : {}),
        ...(cfg.skills ? skillTools(ctx) : {}),
        ...(cfg.brain ? foremanBrainTools(ctx) : {}),
        ...(cfg.schedule ? routineTools(ctx) : {}),
        ...(cfg.trigger && boxHasTriggers() ? triggerTools(ctx) : {}),
        ...(cfg.db ? dbTools(ctx) : {}),
        ...(cfg.sharedDb ? sharedDbTools(ctx) : {}),
        ...reportToMemberTool(ctx),
    }
    if (ownsWebSearch(ctx)) delete offered.web_search
    const tools = Object.fromEntries(Object.entries(offered).filter(([name]) => CHECKIN_TOOL_NAMES.has(name)))
    const hubSpecs = new Set((ctx.agent.brief?.tools ?? []).filter(spec => spec.kind === 'hub').map(spec => spec.name))
    for (const [name, hubTool] of Object.entries(foremanTools(ctx))) if (hubSpecs.has(name)) tools[name] = hubTool
    return tools
}

// A coworker reads a skill in a run out of four, and writes one in fewer than one out of two hundred
// (prod, 06/12/2026): the writing tools are reached on demand.
const SKILL_TOOLS_SENT = new Set(['skill_read', 'skill_read_file', 'skill_list'])
const SKILL_WRITING_GROUP = 'skillWriting'
const CAPABILITIES_GROUP = 'capabilities'
const HEALTH_GROUP = 'healthData'
const HEALTH_DESCRIPTION = 'Ask the user to share the steps, sleep, heart rate and workouts of their phone with you (Apple Health, Health Connect), when they ask for something that needs them.'
// One small tool each: held back alone, a group would bring the search and the call tools into the list for it.
const SMALL_GROUPS: ReadonlySet<string> = new Set([CAPABILITIES_GROUP, HEALTH_GROUP])
const CAPABILITIES_DESCRIPTION = 'Read your own capabilities as your Capabilities settings hold them: which are on or off, whether you only read, and whether you may write your skills or only read them.'
const SKILL_WRITING_DESCRIPTION = 'Create, change, import, share and delete skills and their files, and join the skills of the company brain. For when the user asks for a skill or tells you to go ahead.'

// A coworker's other conversations, apart from the hub's catalog and docs: a person who pastes a session
// id ("go on from session X") is understood only if the group says it reads them (RER-1638, a real model
// searched the current conversation for the id instead).
const THREAD_TOOLS = new Set(['rerun_hub_list_threads', 'rerun_hub_show_conversations', 'rerun_hub_read_thread', 'rerun_hub_write_thread', 'rerun_hub_archive_thread'])
const THREADS_GROUP = 'threads'
const THREADS_DESCRIPTION = 'Your other conversations: find one and show it as a card that reopens it, read one word for word by the session id a person pastes ("go on from session X"), write a note in one when the person asks ("post this in our old thread", "tell General"), archive a finished one.'

// 3.5K characters on every step, for a view the Chief of Staff saves in 1 % of its runs (980 runs of 30
// boxes, 12/12/2026). `card_table` stays in the list, and names the tool that saves the view it shows.
const TABLE_VIEWS_GROUP = 'tableViews'
const TABLE_VIEWS = { description: 'Save or delete a view of one of your tables: how it is drawn and which rows it shows, the tab the user opens and what card_table shows. For a table the user will browse.', names: ['table_view_save', 'table_view_delete'] }

const FOREMAN_ENGINE_GROUPS: Readonly<Record<string, { description: string; names: string[] }>> = {
    computerLink: { description: 'Offer the user to link a computer of their own to the workspace, for work that needs it.', names: ['request_computer_link'] },
    vaultSignIn: { description: 'Show the user a card that signs in a custom MCP server of the Vault waiting on its sign-in, here in the chat. It takes the `server` list_vault gives for the entry, not its name.', names: ['request_mcp_sign_in'] },
    conversations: { description: 'Search and read word for word the earlier messages of this conversation, once a summary replaced them.', names: ['conversation_search', 'conversation_read'] },
}

// `heldBackMcp` lists the MCP tools the model is not sent, when the agent's set is too heavy to be,
// and `heldBackTools` its own tools of the families that are reached on demand.
export async function buildTools(ctx: RunContext): Promise<{ tools: ToolSet; heldBackMcp?: McpCatalogEntry[]; heldBackTools?: HeldGroup[]; listedOnBridge?: string[]; close: () => Promise<void> }> {
    // Capped like any run: what a result leaves out is kept in its own workspace and read back from there.
    if (ctx.readOnly) return { tools: ctx.agent.config.kind === 'foreman' ? capToolSet(checkinTools(ctx), ctx.agent.id, { sourceOf: untrustedSourceOf(), guard: guardText({ caller: ctx.agent, signal: ctx.abortSignal }) }) : {}, close: async () => closeAgentDb(ctx.agent.id) }
    const config = runToolsConfig(ctx.agent.config)
    const cfg = config.tools
    const tools: ToolSet = {}
    const bridged = CLI_PROVIDERS.has(ctx.provider)
    const onDemand = new Map<string, { description: string; names: string[] }>()
    const { keptFamilies } = providerRuntime(ctx.provider)
    const add = (family: CapabilityKey, built: ToolSet): void => {
        Object.assign(tools, built)
        const description = onDemandFamilyNote(family, keptFamilies)
        if (description) onDemand.set(family, { description, names: [...(onDemand.get(family)?.names ?? []), ...Object.keys(built)] })
    }
    // Filled once the MCP servers answered: each of their tools brings text written outside the workspace.
    const mcpToolServers = new Map<string, string>()
    const untrusted: UntrustedGuard = { sourceOf: untrustedSourceOf(mcpToolServers), guard: guardText({ caller: ctx.agent, signal: ctx.abortSignal }) }
    const accountTools = ctx.agent.config.kind === 'foreman' ? foremanTools(ctx) : {}
    for (const group of foremanToolGroups(ctx, accountTools)) onDemand.set(group.name, { description: productText(group.description), names: group.tools })
    if (cfg.cards && !onDemandFamilyNote('cards', keptFamilies)) onDemand.set(TABLE_VIEWS_GROUP, TABLE_VIEWS)
    // Few of the Chief of Staff's runs need these (980 runs of 30 boxes, 12/12/2026: a computer link in
    // none; the earlier messages only once a summary replaced them). Called by a coworker it holds them as
    // a coworker does.
    if (ctx.agent.config.kind === 'foreman' && !ctx.called) for (const [name, group] of Object.entries(FOREMAN_ENGINE_GROUPS)) onDemand.set(name, group)
    // Called by a coworker it reaches no other coworker's files: only its own, like a coworker.
    Object.assign(tools, accountTools, ctx.agent.config.kind === 'foreman' && !ctx.called ? agentFilesTools(ctx.callableAgentIds) : {})
    Object.assign(tools, memberInstructionsTools(ctx))
    // Asked for when someone checks a limit, rarely otherwise: held back like a family on demand.
    const capabilities = myCapabilitiesTool(ctx)
    Object.assign(tools, capabilities)
    onDemand.set(CAPABILITIES_GROUP, { description: CAPABILITIES_DESCRIPTION, names: Object.keys(capabilities) })
    // Asked first: the descriptions of web_search and computer only name paid_data where it is offered.
    const paidData = cfg.paidData && (await paidDataOffered())
    if (cfg.filesystem) add('filesystem', filesystemTools(ctx))
    if (cfg.shared) add('shared', sharedTools(ctx))
    if (cfg.shell) add('shell', shellTools(ctx))
    if (cfg.web) add('web', webTools(ctx))
    if (ownsWebSearch(ctx)) delete tools.web_search
    if (cfg.memory) add('memory', memoryTools(ctx))
    if (cfg.db) add('db', dbTools(ctx))
    if (cfg.sharedDb) add('sharedDb', sharedDbTools(ctx))
    // Called by a coworker, nobody of the workspace is behind the Chief of Staff: it proposes to the
    // brain as a coworker does, rather than writing it.
    if (cfg.brain) add('brain', ctx.agent.config.kind === 'foreman' && !ctx.called ? foremanBrainTools(ctx) : brainTools(ctx))
    if (cfg.skills && !config.skillWriting) add('skills', onlySkillReading(skillTools(ctx)))
    if (cfg.skills && config.skillWriting) {
        const skills = skillTools(ctx)
        add('skills', skills)
        onDemand.set(SKILL_WRITING_GROUP, { description: SKILL_WRITING_DESCRIPTION, names: Object.keys(skills).filter(name => !SKILL_TOOLS_SENT.has(name)) })
    }
    if (cfg.skills && config.skillWriting && config.selfImprovement.enabled) add('skills', skillProposeTool(ctx))
    if (config.selfImprovement.enabled) add('self', selfTools(ctx))
    if (!tools.request_mcp_sign_in && offersVaultSignIn(ctx.agent, { inChat: !ctx.unattended && !ctx.called })) Object.assign(tools, mcpSignInTool(ctx))
    const shownTasks = offersTakeover(config) ? await listTaughtTasks(ctx.agent.id) : []
    if (cfg.schedule) add('schedule', routineTools(ctx, { runsTasks: !config.readOnly && shownTasks.some(task => task.saved) }))
    if (cfg.trigger && boxHasTriggers()) add('trigger', triggerTools(ctx))
    if (cfg.delegate) add('delegate', delegateTools(ctx, await delegationRoutes(ctx.agent)))
    if (cfg.callAgent && ctx.callTargets?.length) add('callAgent', callAgentTools(ctx))
    // The Chief of Staff's brief reads the team on the hub under other names (get_team_status, list_runs,
    // get_run, list_schedules, list_triggers): the team_ twins only stay for its runs without a brief (a
    // routine, a webhook, a coworker's call), which hold no account tool.
    if (cfg.team && !Object.hasOwn(accountTools, 'get_team_status')) add('team', teamTools(ctx))
    // The Chief of Staff creates coworkers with its own account tools, which these would replace.
    if (cfg.createAgent && ctx.agent.config.kind !== 'foreman') add('createAgent', createAgentTools(ctx))
    if (cfg.aiProviders) add('aiProviders', aiStatusTools(ctx))
    if (cfg.browser) add('browser', browserTools(ctx))
    if (offersTakeover(config)) add('browser', requestTakeoverTool(ctx))
    const pageFields = offersTakeover(config) ? pageFieldTools(ctx, shownTasks) : null
    if (pageFields) {
        // The prompt lists the tasks of a coworker that has some: their tool is sent, never searched for.
        const { [TASK_RUN_TOOL]: taskRun, ...onPage } = pageFields.tools
        add('browser', onPage)
        if (taskRun) tools[TASK_RUN_TOOL] = taskRun
    }
    // Only browser_fill types the password, on the coworker's own screen.
    if (cfg.logins && pageFields) add('logins', loginTools(ctx))
    if (cfg.vision) add('vision', visionTools(ctx))
    const computer = runOffersComputer(config, ctx.provider, ctx.model, ctx.agent.resolved.connection) ? computerTools(ctx) : null
    if (computer) add('computer', computer.tools)
    // Only once a computer is linked: a coworker of a workspace without one carries none of these.
    if (cfg.remoteComputers && remoteComputersEnabled() && (await readComputers()).length > 0) {
        add('remoteComputers', remoteComputerTools(ctx))
        // Only while a Mac lends its apps: the coworkers of the other workspaces carry no such tool.
        if ((await listComputerViews()).some(view => offeredMacApps(view).length > 0)) add('remoteComputers', remoteMacAppTools(ctx))
    }
    if (cfg.notify) add('notify', notifyTools(ctx))
    if (cfg.hub) {
        add('hub', ctx.agent.config.kind === 'foreman' ? foremanHubTools(ctx) : hubTools(ctx))
        const hub = onDemand.get('hub')
        if (hub) {
            onDemand.set('hub', { ...hub, names: hub.names.filter(name => !THREAD_TOOLS.has(name)) })
            onDemand.set(THREADS_GROUP, { description: THREADS_DESCRIPTION, names: hub.names.filter(name => THREAD_TOOLS.has(name)) })
        }
    }
    if (paidData) add('paidData', paidDataTools(ctx))
    // Only while an API of the Vault is attached: its credentials are added by the engine, never by a shell.
    Object.assign(tools, apiRequestTools(ctx))
    // Only while someone shares their phone's health data with this coworker.
    const healthReading = await healthDataTools(ctx)
    Object.assign(tools, healthReading)
    if (!ctx.unattended && !ctx.agent.config.ephemeral) {
        const healthAsking = { ...requestHealthDataTool(ctx), ...(Object.keys(healthReading).length > 0 ? {} : unsharedHealthTool()) }
        Object.assign(tools, healthAsking)
        onDemand.set(HEALTH_GROUP, { description: HEALTH_DESCRIPTION, names: Object.keys(healthAsking) })
    }
    if (cfg.meetings && meetingsRunHere()) add('meetings', meetingTools(ctx))
    if (cfg.cards) add('cards', cardTools(ctx))
    if (cfg.askUser) add('askUser', askUserTool(ctx))
    if (cfg.requestApproval) add('requestApproval', requestApprovalTool(ctx))
    if (cfg.suggestService) add('suggestService', suggestServiceTool(ctx, computer !== null))
    if (cfg.requestSecret) add('requestSecret', requestSecretTool(ctx))
    if (ctx.teamRequests) Object.assign(tools, requestFeatureTool(ctx))
    Object.assign(tools, routineOutcomeTools(ctx))
    Object.assign(tools, reactTools(ctx))
    // Not to a delegate either: nobody reads its session, so its run would end on a card nobody sees.
    if (!ctx.unattended && !ctx.agent.config.ephemeral && (await noComputerLinked(cfg.remoteComputers))) Object.assign(tools, requestComputerLinkTool(ctx))
    // Only exists while there is an installation to close, so no other agent carries a tool it
    // could never legitimately call.
    if (hasPendingSetup(ctx.agent)) Object.assign(tools, installTools(ctx))
    // Any tool's result can be cut and saved, so the way to read the rest is always there.
    Object.assign(tools, toolResultReadTool(ctx.agent.id, untrusted))
    // A compaction replaces the start of a conversation with a summary: its messages stay readable.
    Object.assign(tools, conversationTools(ctx))
    if (config.readOnly) withoutWritingTools(tools)
    // The hub names the foreman's account tools apart from the engine's (coworker_db_query beside
    // db_query): one sharing a name would be replaced here without a word.
    for (const name of Object.keys(accountTools)) if (tools[name] !== accountTools[name]) ctx.logger.warn({ tool: name }, 'an engine tool replaced a foreman account tool of the same name')
    // A person behind the run: what their role does not hold is not offered, to this run nor, through
    // `call_agent`, to the coworkers it calls. The hub checks its own tools again.
    if (ctx.permissions) for (const name of engineToolsDenied(ctx.permissions, { foreman: ctx.agent.config.kind === 'foreman' })) delete tools[name]

    const heldGroups = [...onDemand].map(([family, { description, names }]) => heldGroup(family, description, Object.fromEntries(names.filter(name => tools[name]).map(name => [name, tools[name]!])))).filter(group => group.tools.length > 0)
    const heldBackTools = heldGroups.every(group => SMALL_GROUPS.has(group.name)) ? [] : heldGroups
    const heldOwn = heldToolsOf(heldBackTools).length
    const heldLog = { logger: ctx.logger, agent: ctx.agent.id }
    // A card is left as it is: with arguments it does not take it must fail, never show.
    for (const held of heldToolsOf(heldBackTools)) if (!isHitlToolName(held.name)) tools[held.name] = checkingItsArguments(held.name, tools[held.name]!, heldLog)
    const ownRouting = heldOwn > 0 ? 2 : 0

    // The connections are the pool's, kept across runs: the run's close leaves them open.
    let heldBackMcp: McpCatalogEntry[] | undefined
    let mcpReach: McpReach = NO_MCP
    if (!CLI_PROVIDERS.has(ctx.provider) && agentMcpServers(ctx.agent).length > 0) {
        const unreachable: string[] = []
        const pooled = await pooledMcpServers(ctx.agent, name => unreachable.push(name))
        ctx.unreachableMcp = unreachable
        const servers = askingWhereAsked(config.readOnly ? pooled.map(readingMcp) : pooled, askingServers(agentMcpServers(ctx.agent)), ctx)
        const mcpTools = pooledMcpToolSet(servers)
        const listed: McpReach['tools'] = []
        for (const server of servers) {
            for (const t of server.tools) {
                const name = mcpToolNameFor(undefined, server.name, t.name)
                mcpToolServers.set(name, server.name)
                listed.push({ name, server: server.name, tool: t.name })
            }
        }
        mcpReach = { tools: listed, held: false }
        Object.assign(tools, mcpTools)
        // Too heavy to ride along on every step, or too many for the list a provider takes: the model
        // finds them with a search and runs them through one call, both always in its list. A refusal
        // of a tool it is not sent carries the schema it may not have read.
        if (keptFamilies || mcpToolsAreDeferred(mcpTools) || Object.keys(tools).length - heldOwn + ownRouting > MAX_SENT_TOOLS) {
            heldBackMcp = mcpToolCatalog(servers).filter(entry => !ROUTING_TOOL_NAMES.has(entry.name))
            mcpReach = { tools: heldBackMcp, held: true }
            Object.assign(tools, pooledMcpToolSet(servers, true), mcpSearchTool(heldBackMcp), mcpCallTool())
        }
    }
    // The Claude CLI dials the servers itself and holds their tools behind its ToolSearch (RER-1473).
    const cliMcpSearch = providerRuntime(ctx.provider).mcpToolSearch
    if (cliMcpSearch) mcpReach = { tools: [], held: false, cliSearch: { tool: cliMcpSearch, servers: agentMcpServers(ctx.agent).map(server => server.name) } }
    // Last, so that a server's tool of the same name never takes their place.
    const heldNames = new Set(heldToolsOf(heldBackTools).map(held => held.name))
    const heldMcpNames = new Set(heldBackMcp?.map(entry => entry.name) ?? [])
    const inList = (name: string): boolean => Object.hasOwn(tools, name) && !heldNames.has(name) && !heldMcpNames.has(name)
    const offFamilyOf = new Map(switchedOffFamilies(config, { heldSelfImprovement: ctx.calledBy?.heldSelfImprovement === true }).flatMap(({ name: family, tools: names }) => names.map(name => [name, family] as const)))
    const switchedOff = (name: string): string | null => offFamilyOf.get(name) ?? null
    // A CLI may leave a tool of the list out of the one its model sees (RER-1496): on the bridge, the
    // search finds it by its name and the call tool runs it.
    const runsListed = (name: string): boolean => inList(name) && !ROUTING_TOOL_NAMES.has(name)
    const listedTool = bridged ? (name: string) => (runsListed(name) ? heldToolOf(name, tools[name]!) : undefined) : undefined
    const listedOnBridge = heldOwn > 0 && bridged ? Object.keys(tools).filter(runsListed) : undefined
    if (heldOwn > 0) Object.assign(tools, toolSearchTool(heldBackTools, heldLog, mcpReach, listedTool), bridged ? {} : toolCallTool(inList, mcpReach, switchedOff, heldLog))

    const sent = Object.keys(tools).length - heldOwn - (heldBackMcp?.length ?? 0)
    if (!bridged && sent > MAX_SENT_TOOLS) ctx.logger.warn({ agent: ctx.agent.id, sent }, 'more tools sent than a chat completions provider takes')
    ctx.readLedger ??= new Map()
    const capped = withReadLedger(capToolSet(tools, ctx.agent.id, untrusted), ctx.readLedger)
    // A CLI runs a tool held back through its bridge, where the call tool runs it itself: the tool it
    // runs is cut already, so the call tool is left uncut, or a long result would be cut twice and lose
    // the path of the whole one.
    const bridgedTool = (name: string): Tool | undefined => {
        if (heldNames.has(name)) return capped[name]
        if (!runsListed(name)) return undefined
        return isHitlToolName(name) ? capped[name] : checkingItsArguments(name, capped[name]!, heldLog)
    }
    if (heldOwn > 0 && bridged) Object.assign(capped, bridgedToolCallTool(bridgedTool, inList, switchedOff, heldLog, mcpReach))

    return {
        tools: bridged ? capped : withoutSchemaUri(capped),
        heldBackMcp,
        ...(heldOwn > 0 ? { heldBackTools } : {}),
        ...(listedOnBridge ? { listedOnBridge } : {}),
        // The shared database is one handle for the whole process, so it is deliberately left
        // open: closing it here would break a run another agent still has in flight.
        close: async () => {
            computer?.release()
            pageFields?.release()
            endRunScreenSessions(ctx)
            closeAgentDb(ctx.agent.id)
        },
    }
}

// The AI SDK writes the `$schema` of draft 7 into every schema it sends: about fifty characters a tool,
// on every step, that no provider reads. A CLI bridges the zod schemas themselves, so its run keeps them.
function withoutSchemaUri(tools: ToolSet): ToolSet {
    return Object.fromEntries(
        Object.entries(tools).map(([name, t]): [string, Tool] => {
            const schema = asSchema(t.inputSchema)
            const stripped = () => {
                const sent = { ...(schema.jsonSchema as Record<string, unknown>) }
                delete sent.$schema
                return sent
            }
            return [name, { ...t, inputSchema: jsonSchema(stripped, { validate: schema.validate }) } as Tool]
        }),
    )
}
