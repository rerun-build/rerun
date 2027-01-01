import type { Provider } from '@rerun/contracts'
import { buildBrainSection, buildForemanBrainSection } from '../../brain/prompt.js'
import { runBrainReader } from '../../brain/reader.js'
import { boxHasRoutines, boxHasTriggers } from '../../brand/brand.js'
import { readAgentDbSchema } from '../../db/agentDb.js'
import { listMembers, type Member } from '../../db/repos/members.js'
import { readSharedDbSchema } from '../../db/sharedDb.js'
import { buildMemoryIndex } from '../../memory/index.js'
import { paidDataOffered } from '../../paid-data/price.js'
import { mayAskForHealth, offersTeamRequests, personOf, runsUnattended, type RunTrigger } from '../../runtime/context.js'
import { buildScheduleIndex } from '../../schedules/index.js'
import { buildSkillIndex } from '../../skills/index.js'
import { buildTaughtTaskIndex } from '../../taught-tasks/index.js'
import { runOffersComputer } from '../../tools/builtin/computer.js'
import { offersTakeover } from '../../tools/builtin/hitl.js'
import { buildMcpIndex } from '../../tools/mcp-index.js'
import { runToolsConfig } from '../../tools/read-only.js'
import { offersVaultSignIn } from '../../vault/runtime.js'
import type { McpCatalogEntry } from '../../tools/mcp-search.js'
import type { HeldGroup } from '../../tools/tool-search.js'
import { buildTriggerIndex } from '../../triggers/index.js'
import { noComputerLinked, remoteComputersNote } from '../remote-computers-note.js'
import type { TurnOrder } from '../turn-order.js'
import type { LoadedAgent } from '../types.js'
import { readOrLeaveOut } from './section.js'
import { SHARED_SCHEMA_BUDGET } from './sections/shared-database.js'

// `foreman` is the Chief of Staff in a conversation, `checkin` the Chief of Staff woken on its own.
export type PromptKind = 'coworker' | 'foreman' | 'checkin'

// The tools a run does not send to the model: the MCP tools of a heavy set, and its own tools of the
// families reached on demand. `callAgent`: whether the run holds call_agent, which only a coworker it may
// call brings.
export type HeldBack = { mcp?: McpCatalogEntry[]; tools?: HeldGroup[]; callAgent?: boolean; unreachableMcp?: string[] }

export type PromptRun = { agent: LoadedAgent; trigger: RunTrigger; provider: Provider; order: TurnOrder; heldBack: Promise<HeldBack> }

// Everything the sections read, computed once per prompt. A store a kind never shows is not read for it.
export type PromptContext = Omit<PromptRun, 'heldBack'> & {
    kind: PromptKind
    tools: LoadedAgent['config']['tools']
    calledByCoworker: boolean
    learns: boolean
    // A sub-coworker talks to the coworker that called it, never to a person.
    conversational: boolean
    computer: boolean
    takeover: boolean
    paidDataShown: boolean
    computers: string | null
    computerLink: boolean
    vaultSignIn: boolean
    teamRequests: boolean
    healthAsk: boolean
    skillIndex: string
    taughtTaskIndex: string
    scheduleIndex: string
    triggerIndex: string
    memoryIndex: string
    mcpIndex: string
    dbSchema: string
    sharedDbSchema: string
    brain: string
    heldTools: HeldGroup[]
    callAgent: boolean
    members: Member[]
}

export type PromptSection = (ctx: PromptContext) => string

// The Chief of Staff called by a coworker reads the brain as that coworker would. Only the pages both the
// coworker and the person behind the run may read are listed (brain/reader.ts).
async function readBrain(kind: PromptKind, agent: LoadedAgent, trigger: RunTrigger, calledByCoworker: boolean): Promise<string> {
    const reader = await runBrainReader(agent, personOf(trigger)?.brainReader)
    if (kind === 'coworker') return buildBrainSection(calledByCoworker, agent.id, reader)
    return calledByCoworker ? buildBrainSection(true, null, reader) : buildForemanBrainSection(reader)
}

export async function readPromptContext(kind: PromptKind, { agent, trigger, provider, order, heldBack }: PromptRun): Promise<PromptContext> {
    // What the run holds to: a read-only coworker is never told of a tool it does not get.
    const config = runToolsConfig(agent.config)
    const checkin = kind === 'checkin'
    const calledByCoworker = trigger.source === 'chat' && trigger.calledBy !== undefined
    const conversational = kind !== 'coworker' || !agent.config.ephemeral
    // A person whose role, or whose organization, keeps the Brain from them gets nothing of it, not even its
    // index, nor the schema of the shared database that opens with it.
    const readsBrain = personOf(trigger)?.permissions?.includes('brain.read') ?? true
    const tools = { ...config.tools, sharedDb: config.tools.sharedDb && readsBrain }
    const brainRead = tools.brain && readsBrain
    const read = <T>(sectionName: string, wanted: boolean, work: () => Promise<T>, fallback: T): Promise<T> => (wanted ? readOrLeaveOut(sectionName, agent.id, work(), fallback) : Promise.resolve(fallback))

    const [skillIndex, taughtTaskIndex, scheduleIndex, triggerIndex, memoryIndex, mcpIndex, dbSchema, sharedDbSchema, brain, held, paidDataShown, computers, computerLink, members] = await Promise.all([
        read('skills', tools.skills, () => buildSkillIndex(agent.id, { offersBrain: agent.config.skillWriting }), ''),
        read('taught_tasks', !checkin && offersTakeover(config) && !config.readOnly, () => buildTaughtTaskIndex(agent.id), ''),
        read('scheduled_tasks', tools.schedule && boxHasRoutines(), () => buildScheduleIndex(agent.id), ''),
        read('webhook_triggers', !checkin && tools.trigger && boxHasTriggers(), () => buildTriggerIndex(agent.id), ''),
        read('memory_index', tools.memory, () => buildMemoryIndex(agent.id), ''),
        read('connected_services', !checkin, () => heldBack.then(held => buildMcpIndex(agent, provider, held.mcp, held.unreachableMcp)), ''),
        read('database', !checkin && tools.db, () => readAgentDbSchema(agent.id), ''),
        read('shared_database', tools.sharedDb, () => readSharedDbSchema(SHARED_SCHEMA_BUDGET), ''),
        read('company_brain', brainRead, () => readBrain(kind, agent, trigger, calledByCoworker), ''),
        read<HeldBack>('tools_on_demand', !checkin, () => heldBack, {}),
        read('paid_data', !checkin && tools.paidData, paidDataOffered, false),
        checkin ? null : remoteComputersNote(tools.remoteComputers),
        checkin || runsUnattended(trigger) ? false : noComputerLinked(tools.remoteComputers),
        read<Member[]>('member_instructions', checkin, listMembers, []),
    ])

    return {
        kind,
        agent,
        trigger,
        provider,
        order,
        tools,
        calledByCoworker,
        learns: config.selfImprovement.enabled,
        conversational,
        computer: runOffersComputer(config, provider, agent.resolved.model, agent.resolved.connection),
        takeover: offersTakeover(config),
        paidDataShown,
        computers,
        computerLink,
        vaultSignIn: !checkin && offersVaultSignIn(agent, { inChat: !runsUnattended(trigger) }),
        teamRequests: conversational && offersTeamRequests(trigger),
        healthAsk: conversational && mayAskForHealth(trigger),
        skillIndex,
        taughtTaskIndex,
        scheduleIndex,
        triggerIndex,
        memoryIndex,
        mcpIndex,
        dbSchema,
        sharedDbSchema,
        brain,
        heldTools: held.tools ?? [],
        callAgent: held.callAgent ?? false,
        members,
    }
}
