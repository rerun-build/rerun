import { z } from 'zod'

import { CLIENT_PLATFORMS, type ClientPlatform } from './client.js'
import { conversationMessageMetadataSchema, conversationMessageSchema } from './conversation.js'
import { proactiveSchema } from './agent.js'
import { SECTOR_IDS } from './sectors.js'
import { TEMPLATE_CATEGORIES } from './template-display.js'

// The foreman lives on every engine under this fixed id, outside the agent index: the board, the
// `call_agent` roster and `GET /agents` never see it.
export const FOREMAN_AGENT_ID = 'foreman'

// What the user calls it. `foreman` stays the id, the kind and the route everywhere.
export const FOREMAN_DISPLAY_NAME = 'Chief of Staff'

// Carries the brief's `hubToken` on the foreman's calls to the hub, which signed it: the engine key
// alone does not prove the caller is the foreman.
export const FOREMAN_HUB_TOKEN_HEADER = 'x-rerun-foreman-token'

// A board gesture the foreman asks the browser to make (open a panel, focus an agent). Sent as a
// transient data part so it fires once, live, and never replays when the conversation reloads.
export const FOREMAN_INTENT_PART = 'data-foreman-intent'

// The hub tool that posts a note in another conversation of the person with the Chief of Staff. The engine
// names it: it says which conversation asks, and keeps it from the run a note started.
export const FOREMAN_POST_NOTE_TOOL = 'post_in_conversation'
export type ForemanIntent = { tool: string; input: unknown }

// `hub` tools run on the hub through POST /api/hub, `intent` tools only emit a board gesture.
// `serial` hub tools never overlap within one engine: two `create_agent` in the same step would
// otherwise race for the same handle and the same cell.
export const foremanToolSpecSchema = z.object({
    name: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
    description: z.string(),
    inputSchema: z.record(z.string(), z.unknown()),
    kind: z.enum(['hub', 'intent']),
    serial: z.boolean().default(false),
})
export type ForemanToolSpec = z.infer<typeof foremanToolSpecSchema>

// Hub tools the engine does not send to the model on every step: it names the group and its tools in
// the prompt, and the foreman reaches them through `tool_search` and `tool_call`, like the engine's
// own families that few runs use.
export const foremanToolGroupSchema = z.object({
    name: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
    description: z.string().min(1),
    tools: z.array(z.string()).min(1),
})
export type ForemanToolGroup = z.infer<typeof foremanToolGroupSchema>

// What the hub hands the foreman on every turn: its instructions and its tools. Both live in the
// hub so that changing either is a hub deploy, never a fleet update.
// A box without ENGINE_CAPABILITY_FOREMAN_VAULT refuses a brief of more than 64 tools.
export const FOREMAN_LEGACY_MAX_TOOLS = 64
export const foremanBriefSchema = z.object({
    instructions: z.string().min(1),
    tools: z.array(foremanToolSpecSchema).max(128).default([]),
    // An engine that predates it reads the brief without it and sends every tool, as before.
    toolsOnDemand: z.array(foremanToolGroupSchema).max(32).optional(),
    hubToken: z.string().min(1).optional(),
})
export type ForemanBrief = z.infer<typeof foremanBriefSchema>

// Why the Chief of Staff woke up: the daily pulse decided there was something to look at, a
// routine it set itself to come back (a promise), or someone pressed "Check in now".
export const CHECKIN_REASONS = ['pulse', 'promise', 'manual'] as const
export const checkinReasonSchema = z.enum(CHECKIN_REASONS)
export type CheckinReason = z.infer<typeof checkinReasonSchema>

// The points of a check-in that spoke, as its card on top of « Needs you » lists them: a few short
// lines, set by the Chief of Staff when it decides to speak. The engine sends them in the metadata of
// the notifications that announce it, under `checkin.points`.
export const CHECKIN_POINTS_MAX = 5
export const CHECKIN_POINT_MAX = 160
export const checkinPointsSchema = z.array(z.string().trim().min(1).max(CHECKIN_POINT_MAX)).max(CHECKIN_POINTS_MAX)

// GET /api/v1/foreman/conversations/{id}/points: the points of one of the caller's check-in threads, for
// the card the app pins on top of « Needs you ». Read leniently: a newer hub may allow more of them.
export const checkinPointsResponseSchema = z.object({ points: z.array(z.string()) })
export type CheckinPointsResponse = z.infer<typeof checkinPointsResponseSchema>

// POST /api/v1/foreman/conversations/{id}/secret: the values a form of the Chief of Staff asked for in
// that conversation, written where the form says (its variables, or the Vault with the caller's rights).
// `vaultEntry` names the entry that now holds them, null when they went to its variables.
export const foremanSecretAnswerSchema = z.object({ values: z.record(z.string(), z.string().min(1)) })
export type ForemanSecretAnswer = z.infer<typeof foremanSecretAnswerSchema>
export const foremanSecretAnsweredSchema = z.object({ vaultEntry: z.object({ id: z.string(), name: z.string() }).nullable() })
export type ForemanSecretAnswered = z.infer<typeof foremanSecretAnsweredSchema>

// A thread the Chief of Staff opened on its own to tell something (a check-in that spoke, a heads-up of
// one of its routines): it waits to be read, not answered, and the newest is the card pinned on top of
// « Needs you ».
export function isChiefOfStaffRecap(item: { agentId: string; status: string }): boolean {
    return item.agentId === FOREMAN_AGENT_ID && item.status === 'awaiting_ack'
}

/** The points a check-in's notification carries, none for an engine older than them or a malformed list. */
export function checkinPointsOf(metadata: unknown): string[] {
    const checkin = (metadata as { checkin?: { points?: unknown } } | null)?.checkin
    const parsed = checkinPointsSchema.safeParse(checkin?.points)
    return parsed.success ? parsed.data : []
}

// POST /api/foreman/checkin-brief, from the box: the brief of a check-in. Its tools only read, and
// its token only opens the hub tools that read.
export const checkinBriefRequestSchema = z.object({ reason: checkinReasonSchema })

// What the box sees of its workspace when it takes its daily pulse: numbers and short labels only,
// never a message, a file or a run's output. The hub's triage reads it as it is, so it stays small.
export const NEVER_USED_FEATURES = ['scheduled_tasks', 'webhook_triggers', 'company_brain', 'shared_database'] as const
const DIGEST_LABEL = z.string().min(1).max(60)
const DIGEST_COUNT = z.number().int().min(0).max(1_000_000)
export const checkinDigestSchema = z.strictObject({
    workspaceAgeDays: DIGEST_COUNT,
    daysSinceLastCheckin: DIGEST_COUNT.nullable(),
    daysSinceLastHumanMessage: DIGEST_COUNT.nullable(),
    coworkers: DIGEST_COUNT,
    failedRuns24h: DIGEST_COUNT,
    failingCoworkers: z.array(DIGEST_LABEL).max(20),
    pendingQuestions: DIGEST_COUNT,
    appsNeedingSignIn: DIGEST_COUNT,
    inactiveCoworkers: z.array(DIGEST_LABEL).max(20),
    openSkillProposals: DIGEST_COUNT,
    neverUsed: z.array(z.enum(NEVER_USED_FEATURES)).max(NEVER_USED_FEATURES.length),
})
export type CheckinDigest = z.infer<typeof checkinDigestSchema>

// POST /api/foreman/triage, from the box, when its rules cannot tell whether today is worth a
// check-in. `checkin` is the hub's answer, `probability` how sure the model was that it is.
export const checkinTriageRequestSchema = z.strictObject({ digest: checkinDigestSchema })
export const checkinTriageResponseSchema = z.object({ checkin: z.boolean(), probability: z.number().min(0).max(1) })
export type CheckinTriageResponse = z.infer<typeof checkinTriageResponseSchema>

// GET /agents/foreman/checkins: its check-in settings, whether the box lets them run at all (its own
// switch), the latest check-ins newest first, and when it next looks at the workspace (the earliest
// of its daily pulse and its own promises), null when nothing is planned.
export const checkinEntrySchema = z.object({
    runId: z.string(),
    sessionId: z.string(),
    status: z.string(),
    startedAt: z.string(),
    reason: checkinReasonSchema,
    note: z.string().optional(),
    title: z.string().optional(),
    reportedTo: z.string().optional(),
    announcedAt: z.string().optional(),
})
export type CheckinEntry = z.infer<typeof checkinEntrySchema>
export const foremanCheckinsSchema = z.object({ proactive: proactiveSchema, available: z.boolean(), checkins: z.array(checkinEntrySchema), nextAt: z.string().nullable() })
export type ForemanCheckins = z.infer<typeof foremanCheckinsSchema>

// POST /agents/foreman/checkins/run: the check-in it started, or the one already under way.
export const checkinStartedSchema = z.object({ runId: z.string(), sessionId: z.string() })

// DELETE /agents/foreman/checkins: how many finished check-ins left its Recent list. One under way stays.
export const checkinsClearedSchema = z.object({ cleared: z.number() })

// Which foreman the workspace talks to: the onboarding's on the hub, the everyday one on the engine, or
// none at all for a workspace past its onboarding with no machine.
export const foremanSurfaceSchema = z.enum(['onboarding', 'engine', 'none'])
export type ForemanSurface = z.infer<typeof foremanSurfaceSchema>

export const FOREMAN_PHASES = ['waitlist', 'discover', 'plan', 'trial', 'build', 'companion'] as const
export const foremanPhaseSchema = z.enum(FOREMAN_PHASES)
export type ForemanPhase = z.infer<typeof foremanPhaseSchema>

// Where the onboarding is walked. The mobile app sells nothing, so the hub keeps every price, card and
// payment out of what it says there, and its trial starts without a card.
export const foremanClientSchema = z.enum(['web', ...CLIENT_PLATFORMS])
export type ForemanClient = z.infer<typeof foremanClientSchema>

export function isMobileClient(client: ForemanClient | null | undefined): client is ClientPlatform {
    return (CLIENT_PLATFORMS as readonly string[]).includes(client ?? '')
}

// The message an app sends for the Chief of Staff to speak first: never something the person wrote, so
// no client shows it.
export const FOREMAN_KICKOFF_MARKER = '[[foreman:start]]'

// GET /api/chat/foreman/state. `greet`: the onboarding just handed over, and the Chief of Staff on the
// engine owes them its first words. `name`: what the workspace calls it, absent until someone gave it
// one, and absent from a hub that predates it.
export const foremanStateSchema = z.looseObject({ surface: foremanSurfaceSchema, phase: foremanPhaseSchema, firstName: z.string(), greet: z.boolean().optional(), name: z.string().optional() })
export type ForemanStateResponse = z.infer<typeof foremanStateSchema>

// The Chief of Staff's own conversations never hold a message it sent for someone, so they keep the
// shape the shipped builds read: a change inside a branch of the answer's `anyOf` reads to them as a new branch.
const foremanMessageSchema = conversationMessageSchema.extend({ metadata: conversationMessageMetadataSchema.omit({ relayedBy: true }).optional() })

// GET /api/chat/foreman/engine: the caller's General with the engine's foreman, null before they
// first spoke in it. With `?sessionId=`, that conversation, General or a thread.
export const foremanEngineConversationSchema = z
    .looseObject({ sessionId: z.string(), title: z.string().nullable().optional(), messages: z.array(foremanMessageSchema), activeRunId: z.string().nullable().optional() })
    .nullable()
export const foremanEngineMessagesSchema = z.object({ messages: z.array(foremanMessageSchema) })

const templateCategorySchema = z.enum(TEMPLATE_CATEGORIES)

// POST /api/v1/onboarding/intake: the welcome card's answers, the same four the web card hands over.
// `decidedIndustry` is what POST /api/v1/onboarding/industry made of the site while they kept answering.
export const foremanIntakeSchema = z.object({
    companyUrl: z.string().trim().max(500).nullable(),
    industry: templateCategorySchema.nullable(),
    decidedIndustry: templateCategorySchema.nullable(),
    industryLabel: z.string().trim().max(200).nullable(),
    position: z.string().trim().max(200).nullable(),
    firstName: z.string().trim().max(100).nullable(),
    // The line of work picked from the list (the phone's questions), finer than the industry.
    sector: z.enum(SECTOR_IDS).nullable().optional(),
})
export type ForemanIntakeRequest = z.infer<typeof foremanIntakeSchema>
export const foremanIndustryRequestSchema = z.object({ input: z.string().trim().min(1).max(500) })
// The industry the profile was written with, or the fast guess for a site: null when nothing could be told.
export const foremanIndustryResultSchema = z.object({ industry: templateCategorySchema.nullable() })

// POST /api/v1/onboarding/trial: false when the workspace cannot start one from the app (a trial already spent).
// `purchaseRequired`: the stores sell the plan to this build, which opens its paywall instead of a
// trial: absent for an older build, which reads `entitled: false` as a workspace the web takes further.
export const foremanTrialResultSchema = z.object({ entitled: z.boolean(), purchaseRequired: z.boolean().optional() })
export type ForemanTrialResult = z.infer<typeof foremanTrialResultSchema>

// GET /api/v1/foreman/files: whether the engine's foreman takes files in its own workspace. A box
// that predates it refuses every upload, so the app offers no attachment there.
export const foremanEngineFilesSchema = z.object({ supported: z.boolean() })
export type ForemanEngineFiles = z.infer<typeof foremanEngineFilesSchema>

