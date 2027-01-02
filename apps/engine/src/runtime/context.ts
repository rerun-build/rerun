import type { BrainReaderPerson, CheckinReason, MeetingWakeReason, MessageAuthor, Provider, ReasoningEffort, VoiceCall } from '@rerun/contracts'
import type { UIMessageStreamWriter } from 'ai'
import type { TurnOrder } from '../agents/turn-order.js'
import { boxBrand } from '../brand/brand.js'
import type { LoadedAgent } from '../agents/types.js'
import type { AgentRow } from '../db/schema.js'
import type { Logger } from '../lib/logger.js'
import type { HostBreaker } from '../tools/host-breaker.js'
import type { ScreenBudget } from './screen-budget.js'
import type { ScreenshotStore } from './screenshots.js'

// The coworker that started the run with call_agent. `waiting`: it blocks on the answer. `chain`: every
// coworker the calls went through, from the first caller to this one included, so a chain can neither
// loop nor grow without end. `reply`: the run answers a call of the coworker that started it.
// `memberId`: the member the first run of the chain worked for, so a coworker called further down still
// reaches them where it stops. `heldSelfImprovement`: the coworker called improves itself in its own
// conversations, and the call takes that away for this run (its config arrives with it off either way).
// `continued`: the call carries on a thread its conversation already holds with this coworker (RER-1645).
// `fromGeneral`: it comes from the caller's General, so the wake it may send lands there too.
export type CalledBy = { id: string; name: string; waiting: boolean; chain: string[]; reply: boolean; memberId?: string; heldSelfImprovement?: boolean; continued?: true; fromGeneral?: true }

// What the person behind a run may do, read from the hub as the run starts (`person-access.ts`).
type PersonRights = { callableAgentIds?: string[]; permissions?: string[]; brainReader?: BrainReaderPerson }

// `checkin`: the Chief of Staff woke on its own (checkins/run.ts). Its session keeps the `schedule`
// source, which the published apps know; only the run's `trigger_source` says `checkin`. `slug` and
// `name` are those of the routine that asked for it, or the check-in's own.
// `inApp`: written in Rerun's own chat, on the web, the desktop or the phone, never through the API.
export type RunTrigger =
    | { source: 'chat'; author?: MessageAuthor; userLanguage?: string; callableAgentIds?: string[]; permissions?: string[]; brainReader?: BrainReaderPerson; hubToken?: string; calledBy?: CalledBy; teamRequests?: boolean; healthCard?: boolean; privateSetup?: boolean; call?: VoiceCall; receivedAt?: number; withoutBackups?: true; general?: true; inApp?: true }
    // `inConversation`: the run carries on the conversation the routine was created from (RER-1186), the
    // thread of a routine or a check-in someone answered in included (RER-1368). `oneOff`: a one-off
    // reminder, no check, which writes whatever it finds.
    | { source: 'schedule'; slug: string; name: string; inConversation?: boolean; oneOff?: true }
    // `readOnly`: the hub asked for a run that only reads and asks (a mail to an address set to Strict).
    | { source: 'trigger'; slug: string; name: string; readOnly?: true }
    | ({ source: 'job'; computer: string; jobId: string } & PersonRights)
    // A task the coworker sent another one with call_agent failed, or ended after the person answered it
    // (`call-end-wake.ts`): `coworker` is the engine id of the coworker it was sent to. `chain`: the chain
    // of the failed call, that coworker included, so waking up does not start a fresh one. The rights are
    // those of the person behind the call. Not their token: a wake may come days later, once it expired,
    // and the run then names that person on its calls to the hub.
    | { source: 'call_end'; coworker: string; callSessionId: string; failed: boolean; endKey?: string; general?: true; chain?: string[]; callableAgentIds?: string[]; permissions?: string[]; privateSetup?: boolean; brainReader?: BrainReaderPerson }
    | { source: 'checkin'; slug: string; name: string; reason: CheckinReason }
    // A video call the coworker sits in: someone spoke to it there, or the call is over (`meetings/wake.ts`).
    | ({ source: 'meeting'; meetingId: string; reason: MeetingWakeReason } & PersonRights)

type PersonTrigger = Extract<RunTrigger, { source: 'chat' | 'call_end' | 'job' | 'meeting' }>

// The person a run works for, when there is one: who wrote in the chat, whose call to another coworker
// ended, who had the job started on a computer, who sent the coworker into a video call.
export const personOf = (trigger: RunTrigger): PersonTrigger | undefined => (trigger.source === 'chat' || trigger.source === 'call_end' || trigger.source === 'job' || trigger.source === 'meeting' ? trigger : undefined)

// No one is in the chat: a schedule, a trigger, a check-in, the end of a job on a linked computer or of
// a call to another coworker, or another coworker started the run. A call that carries on a thread is a
// turn of that conversation instead (RER-1645).
// A run whose next step follows within minutes and that no one answers afterwards writes a cache that
// lives five minutes. A job on a linked computer is left out: one run in five there waits more than
// five minutes between two steps (prod, 06/12/2026), and a write lost after five minutes is paid again.
export const cachesBriefly = (trigger: RunTrigger): boolean => trigger.source === 'schedule' || trigger.source === 'trigger' || trigger.source === 'checkin' || (trigger.source === 'chat' && trigger.calledBy !== undefined && !trigger.calledBy.continued)

export const runsUnattended = (trigger: RunTrigger): boolean => trigger.source === 'schedule' || trigger.source === 'trigger' || trigger.source === 'checkin' || trigger.source === 'job' || trigger.source === 'call_end' || trigger.source === 'meeting' || (trigger.source === 'chat' && trigger.calledBy !== undefined)

// Someone is in the chat and the hub has a team at the other end (Rerun Cloud): the coworker may draft
// a request for that team. A coworker another one called has nobody to send it, and an organization's
// clients write to the organization.
export const offersTeamRequests = (trigger: RunTrigger): boolean => trigger.source === 'chat' && trigger.teamRequests === true && trigger.calledBy === undefined && !boxBrand().whiteLabel

// Someone is in the chat, on whatever app: the coworker may ask for their health data. The tool stays in
// its list from one app to the other, so the cached prompt holds, and refuses where no card can show.
export const mayAskForHealth = (trigger: RunTrigger): boolean => trigger.source === 'chat' && trigger.calledBy === undefined

// Someone writes in Rerun's own chat, where an emoji shows under their message.
export const mayReact = (trigger: RunTrigger): boolean => trigger.source === 'chat' && trigger.inApp === true && trigger.calledBy === undefined

// A call that asked for its model only fails where it would move along the backups, the Rerun credit of
// the box included, and so do the delegates of that run. Only this run: the coworker's chats keep its chain.
export const runsWithoutBackups = (trigger: RunTrigger): boolean => trigger.source === 'chat' && trigger.withoutBackups === true

// Where the organization hides how its coworkers are set up, every run keeps it to itself: a chat as
// the hub ruled for its sender (the organization's own team reads it), the end of a call as the chat it
// answers (it runs in that person's conversation), any other run (a routine, a webhook, a meeting, the
// end of a job) as the workspace is set.
export const keepsSetupPrivate = (trigger: RunTrigger): boolean => (trigger.source === 'chat' || trigger.source === 'call_end' ? trigger.privateSetup === true : boxBrand().privateSetup === true)

// A check-in only reads and suggests: its tools, its CLI sandbox and its end all follow from this.
export const runsReadOnly = (trigger: RunTrigger): boolean => trigger.source === 'checkin'

// A call the hub asked to only read (a mail to an address set to Strict) runs the coworker as a read-only
// one: its apps only answer what reads, nothing is sent, published nor run, and it asks with a card first.
export const readsOnlyFor = <A extends { config: { readOnly: boolean } }>(agent: A, trigger: RunTrigger): A => (trigger.source === 'trigger' && trigger.readOnly && !agent.config.readOnly ? { ...agent, config: { ...agent.config, readOnly: true } } : agent)

// The routine a run carries out, by its name: the author its files are filed under.
export const routineOf = (trigger: RunTrigger): string | undefined => (trigger.source === 'schedule' ? trigger.name : undefined)

// A recurring routine's run in the conversation it was created in: with nothing new, it leaves no trace there.
export const routineInConversation = (trigger: RunTrigger): boolean => trigger.source === 'schedule' && trigger.inConversation === true && !trigger.oneOff

export type PartialResult = { label: string; text: string }

export type SkillProposalNotice = { proposalId: string; mode: string; title: string }

export type RunContext = {
    agent: LoadedAgent
    sessionId: string
    runId?: string
    logger: Logger
    provider: Provider
    model: string
    // The effort this turn runs at (see `runEffort`), handed to the delegates it starts.
    effort?: ReasoningEffort | null
    turnOrder: TurnOrder
    author?: MessageAuthor
    writer?: UIMessageStreamWriter
    abortSignal?: AbortSignal
    callTargets?: AgentRow[]
    // The MCP servers the run started without, out of reach when it dialed them (RER-1689).
    unreachableMcp?: string[]
    // Who the person behind the run reaches, handed down to every coworker it calls.
    callableAgentIds?: string[]
    // What the role of that person holds: the engine tools that ask for anything else are left out
    // (ENGINE_TOOL_PERMISSIONS). Absent, nobody is behind the run.
    permissions?: ReadonlySet<string>
    // Who that person is for the pages of the Brain (brain/reader.ts), handed down like `permissions`.
    brainPerson?: BrainReaderPerson
    // The hub asked this run to keep the coworker's make-up to itself; a coworker it calls does too.
    privateSetup?: boolean
    hostBreaker?: HostBreaker
    partialResults?: PartialResult[]
    skillProposals?: SkillProposalNotice[]
    screenshots?: ScreenshotStore
    screenBudget?: ScreenBudget
    // What the run's compaction summaries cost, added to the cost of its steps when it settles.
    compactionCostMicros?: number
    // The user's turn goes to the database without holding the run up: a tool that reads the
    // session history back waits on it first.
    userTurnStored?: Promise<unknown>
    // See `runsUnattended`.
    unattended?: boolean
    // The run carries on a conversation with a person: see `inConversation` of the schedule trigger.
    inConversation?: boolean
    // Called by another coworker through call_agent, nobody of the workspace behind it.
    called?: boolean
    // Started by a note the coworker posted from another of its conversations: it posts none itself.
    openedByNote?: boolean
    calledBy?: CalledBy
    // See `runsWithoutBackups`: its delegates start without backups too.
    withoutBackups?: boolean
    // Woken because a task sent to this coworker failed: it is not called again from this run.
    callEndedFrom?: string
    // The chain of calls a run woken by a failed call carries on, for a run with no `calledBy`.
    callChain?: string[]
    // The run is in the coworker's General: a call it sends opens a thread of its own (RER-1645).
    inGeneral?: boolean
    // See `runsReadOnly`.
    readOnly?: boolean
    // The routine that started the run: what it writes in the shared folder is filed under it.
    routine?: string
    // A routine's run in its conversation (`routineInConversation`): the run says it found nothing new.
    noteNothingNew?: () => void
    // See `mayReact`: what the coworker set, kept for the end of the run.
    noteReaction?: (emoji: string) => void
    // The person speaks to the coworker and hears its answers.
    onCall?: boolean
    // See `offersTeamRequests`.
    teamRequests?: boolean
    // The app this turn was written from can show the card that shares health data.
    healthCard?: boolean
    // What the run has read, by tool and arguments (`withReadLedger`): a summary of the run clears it.
    readLedger?: Map<string, string>
}
