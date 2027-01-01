import { z } from 'zod'
import type { GettingStartedItem } from '@/lib/onboarding/getting-started'
import {
    engineLastUpdateSchema,
    machineResourcesSchema,
    toolsListSchema,
    mcpServerStatusListSchema,
    type McpServerStatus,
    agentDetailSchema,
    activatedAutomationsSchema,
    agentKeysListSchema,
    connectionSummarySchema,
    connectionsListSchema,
    connectionUsageSchema as engineConnectionUsageSchema,
    deleteConnectionResultSchema as engineDeleteConnectionResultSchema,
    sessionSchema,
    sessionsListSchema,
    messagesListSchema,
    memoriesListSchema,
    fileEntriesListSchema,
    fileContentSchema,
    skillSchema,
    skillsListSchema,
    skillProposalSchema,
    skillProposalsListSchema,
    scheduleSchema,
    schedulesListSchema,
    triggerSchema,
    triggersListSchema,
    runsListSchema,
    runDetailSchema,
    runStepsListSchema,
    toolCallsListSchema,
} from '@rerun/contracts'
import type {
    BrainReaderPerson,
    ToolFamily,
    SelfImprovement,
    McpServer,
    Provider,
    Verbosity,
    AgentConfig,
    AgentSetup,
    AgentDetail,
    Session,
    SessionSource,
    Message,
    Memory,
    FileEntry,
    FileContent,
    Skill,
    SkillProposal,
    SkillFilePayload,
    ConnectionSummary,
    ConnectionsList,
    ConnectionUsage,
    BoxDefaultModel,
    BoxBackups,
    CreateConnectionInput,
    UpdateConnectionInput,
    Schedule,
    Trigger,
    TriggerMethod,
    Run,
    RunDetail,
    RunStep,
    ToolCall,
} from '@rerun/contracts'

// How to reach a box's engine. Not to be confused with a `BoxConnection`, which is an AI provider
// credential held by that box.
export type EngineConnection = {
    baseUrl: string
    apiKey: string | null
    // Whose machine it is, on a connection read for a workspace.
    workspaceId?: number
    // The person the Brain is read for (BRAIN_READER_HEADER): a page they may not read does not exist
    // for them. Absent, the workspace itself reads every page.
    brainReader?: BrainReaderPerson
}

export const engineToolsListSchema = toolsListSchema
export const engineMcpServerStatusListSchema = mcpServerStatusListSchema
export const engineAgentDetailSchema = agentDetailSchema
export const engineActivatedAutomationsSchema = activatedAutomationsSchema
export const engineAgentKeysListSchema = agentKeysListSchema
export const boxConnectionSchema = connectionSummarySchema
export const boxConnectionsListSchema = connectionsListSchema
export const connectionUsageSchema = engineConnectionUsageSchema
export const deleteConnectionResultSchema = engineDeleteConnectionResultSchema
export const engineSessionSchema = sessionSchema
export const engineSessionsListSchema = sessionsListSchema
export const engineMessagesListSchema = messagesListSchema
export const engineDeletedMessagesSchema = z.object({ deletedIds: z.array(z.string()) })
export const engineForkedConversationSchema = z.object({ sessionId: z.string(), text: z.string(), role: z.enum(['user', 'assistant']) })
export type EngineForkedConversation = z.infer<typeof engineForkedConversationSchema>
export const engineMemoriesListSchema = memoriesListSchema
export const engineFileEntriesListSchema = fileEntriesListSchema
export const engineFileContentSchema = fileContentSchema
export const engineSkillSchema = skillSchema
export const engineSkillsListSchema = skillsListSchema
const engineSkillSummarySchema = skillSchema.pick({ slug: true, name: true, description: true })
export const engineSkillSummariesListSchema = z.object({ skills: z.array(engineSkillSummarySchema) })
export const engineSkillProposalSchema = skillProposalSchema
export const engineSkillProposalsListSchema = skillProposalsListSchema
export const engineScheduleSchema = scheduleSchema
export const engineSchedulesListSchema = schedulesListSchema
export const engineTriggerSchema = triggerSchema
export const engineTriggersListSchema = triggersListSchema
export const engineRunsListSchema = runsListSchema
export const engineRunDetailSchema = runDetailSchema
export const engineRunStepsListSchema = runStepsListSchema
export const engineToolCallsListSchema = toolCallsListSchema

export type EngineToolFamily = ToolFamily
export type EngineMcpServer = McpServer
export type EngineMcpServerStatus = McpServerStatus
export type EngineAgentConfigPatch = Partial<Omit<AgentConfig, 'tools' | 'selfImprovement' | 'setup'>> & {
    tools?: Record<string, boolean>
    selfImprovement?: Partial<SelfImprovement>
    setup?: Partial<AgentSetup>
}
export type EngineAgentDetail = AgentDetail
export type EngineAgentSetup = AgentSetup
// An AI provider credential held by a box: what an agent points at through `config.connectionId`.
export type BoxConnection = ConnectionSummary
export type BoxConnectionUsage = ConnectionUsage
// The connection and model an agent runs on when it has picked none. Set once per box.
export type BoxDefault = BoxDefaultModel
// The models a run moves to, in order, when its subscription hits its usage limit or its model fails.
export type BoxBackupModels = BoxBackups
export type BoxConnectionsList = ConnectionsList
export type CreateBoxConnectionInput = CreateConnectionInput
export type UpdateBoxConnectionInput = UpdateConnectionInput
export type EngineSession = Session
export type { SessionSource }
export type EngineMessage = Message
export type EngineMemory = Memory
export type EngineFileEntry = FileEntry
export type EngineFileContent = FileContent
export type EngineSkill = Skill
export type EngineSkillWithSource = EngineSkill & { fromConnector: boolean }
export type EngineSkillSummary = z.infer<typeof engineSkillSummarySchema>
export type EngineSkillFilePayload = SkillFilePayload
export type EngineSkillProposal = SkillProposal
// The model a conversation is set to, carried by the accept of a skill proposal: the job writes on it
// when the subscription the proposal was made on is out.
export type EngineModelPick = { connectionId: string; model: string }
export type EngineProvider = Provider
export type EngineVerbosity = Verbosity
export type EngineSchedule = Schedule
export type EngineTrigger = Trigger
export type EngineTriggerMethod = TriggerMethod
export type EngineRun = Run
export type EngineRunDetail = RunDetail
export type EngineRunStep = RunStep
export type EngineToolCall = ToolCall

export const engineUploadResultSchema = z.object({ path: z.string(), bytes: z.number() })

export { healthSchema as engineHealthSchema } from '@rerun/contracts'
export type { Health as EngineHealth } from '@rerun/contracts'

export const machineResourcesAnswerSchema = z.object({ resources: machineResourcesSchema.nullable() })

export const engineUpdateResultSchema = z.object({
    started: z.boolean(),
    reason: z.string().optional(),
    activeRuns: z.number().optional(),
    backgroundCommands: z.number().optional(),
    commit: z.string().nullable().optional(),
    lastUpdate: engineLastUpdateSchema.nullable().optional(),
})
export type EngineUpdateResult = z.infer<typeof engineUpdateResultSchema>

export {
    engineDbTablesListSchema,
    engineDbRowsSchema,
    engineDeleteRowsResultSchema,
    engineUsageSchema,
    dbQueryResultSchema,
    dbExecuteResultSchema,
} from '@rerun/contracts'
export type { EngineDbColumn, EngineDbTable, EngineDbRows, EngineUsageBucket, DbQueryInput, DbQueryResult, DbExecuteInput, DbExecuteResult } from '@rerun/contracts'

export { statsResponseSchema as engineStatsResponseSchema } from '@rerun/contracts'
export { engineDoctorSchema } from '@rerun/contracts'
export type { EngineDoctor } from '@rerun/contracts'
export type { StatsPoint as EngineStatsPoint, StatsQuery as EngineStatsQuery } from '@rerun/contracts'

export type ApprovalChoice = 'once' | 'session' | 'always' | 'deny'

// `alert` was merged into `info`, but an engine that has not taken the update yet keeps sending it.
// It means exactly the same thing, and the database no longer carries the label, so coerce on the way in.
export const notificationKindSchema = z.preprocess(value => (value === 'alert' ? 'info' : value), z.enum(['info', 'question', 'approval', 'connector', 'done', 'error']))
export type NotificationKind = z.infer<typeof notificationKindSchema>

// `progress` was removed: its notifications are dropped rather than stored. The wire still accepts it
// so an engine that has not taken the update yet gets a 202 instead of a rejected webhook, but it
// never reaches `NotificationKind`, which is what every per-kind map and preference is keyed on.
export const RETIRED_NOTIFICATION_KIND = 'progress'
const wireNotificationKindSchema = z.union([notificationKindSchema, z.literal(RETIRED_NOTIFICATION_KIND)])

export const notificationPayloadSchema = z.object({
    event: z.enum(['agent.notification', 'agent.message.completed', 'agent.schedule.completed', 'agent.trigger.completed', 'agent.session.created']),
    kind: wireNotificationKindSchema,
    agentId: z.string().min(1),
    sessionId: z.string().nullable().optional(),
    runId: z.string().nullable().optional(),
    message: z.string().min(1).max(16_000),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
    title: z.string().max(200).nullable().optional(),
    source: z.enum(['dashboard', 'builder', 'schedule', 'agent', 'delegate', 'api', 'trigger']).nullable().optional(),
    originAgentId: z.string().nullable().optional(),
    // The caller's conversation, on a session `call_agent` opened: the thread is named after it.
    originSessionId: z.string().nullable().optional(),
    timestamp: z.string(),
})
export type NotificationPayload = z.infer<typeof notificationPayloadSchema>

// Something was added to a conversation with no run behind it (a task shown, a task run from its button):
// news for nobody, but the chats that show it read it again.
export const engineSessionWrittenSchema = z.object({ event: z.literal('agent.session.written'), agentId: z.string().min(1), sessionId: z.string().min(1) })

// A box telling the hub that something was just created on it. It is news for nobody, so it stays
// out of the notification payload (and its required agent: a connection has none). A schedule or a
// trigger written during a chat names its author in `metadata.authorId`.
export const GETTING_STARTED_EVENT_STEP: Partial<Record<EngineCreatedEvent['event'], GettingStartedItem>> = { 'agent.schedule.created': 'schedule', 'box.connection.connected': 'ai_provider' }
export const engineCreatedEventSchema = z.object({
    event: z.enum(['agent.schedule.created', 'agent.trigger.created', 'box.connection.connected']),
    agentId: z.string().nullable().optional(),
    // The provider of the account `box.connection.connected` names.
    message: z.string().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
})
export type EngineCreatedEvent = z.infer<typeof engineCreatedEventSchema>

// A Vault entry whose token can no longer be refreshed. The entry itself now says `needs_auth`, which
// is what the Vault and the coworkers using it show: the event only has to be taken, not stored.
export const engineVaultSignedOutSchema = z.object({ event: z.literal('box.vault.signed_out'), message: z.string().nullable().optional(), metadata: z.record(z.string(), z.unknown()).nullable().optional() })

// An AI account its provider signed out while a backup serves its runs, sent once per sign-out: no run
// fails, so only this says the account needs a new sign-in. `message` is its provider.
export const engineAccountSignedOutSchema = z.object({ event: z.literal('box.connection.signed_out'), message: z.string().nullable().optional() })

// An AI account that still works, whose sign-in ends within days whatever is done with it (Claude's
// lasts about a month). Sent every day until someone signs in again.
export const engineSignInEndingSchema = z.object({ event: z.literal('box.connection.sign_in_ending'), metadata: z.object({ connectionId: z.string().min(1) }) })

// What a box tells the hub only so the workspace's outgoing webhooks hear of it: a run that started,
// a schedule that could not start, a change proposed to the Brain. Nothing is stored nor shown.
export const engineWebhookEventSchema = z.object({
    event: z.enum(['agent.run.started', 'agent.schedule.skipped', 'agent.brain.proposed']),
    agentId: z.string().min(1),
    sessionId: z.string().nullable().optional(),
    runId: z.string().nullable().optional(),
    message: z.string().max(16_000),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
    title: z.string().max(200).nullable().optional(),
    source: z.string().nullable().optional(),
})
export type EngineWebhookEvent = z.infer<typeof engineWebhookEventSchema>
