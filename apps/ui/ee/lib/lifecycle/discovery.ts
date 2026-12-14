// Every Supabase read of one sweep. The rest of the module works off resolved snapshots, so this is
// the only file that has to know how a signal is stored.
//
// Two shapes recur. Anti-joins ("agents that never ran", "workspaces with no agent") are done by
// fetching the positive side over the same bounded id list and subtracting with a Set: PostgREST has
// no NOT EXISTS.
import { errorMessage } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import type { OnboardingAnswers } from '@/app/actions/onboarding'
import { isMachineEntitled, isPaidSubscription, isSubscriptionEntitled, isTrialLapsed } from '@/ee/lib/billing/entitlement'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import type { ForemanAnswers } from '@/lib/foreman/phase'
import { onboardingStep } from '@/lib/onboarding/step'
import { lastActiveAt, MARKETING_INACTIVE_AFTER_MS } from '@/lib/notifications/marketing-audience'
import { TRIAL_MAX_DAYS } from '@/lib/onboarding/trial-extension'
import { RECIPIENT_COLUMNS, whatsappRecipientOf } from '@/lib/whatsapp/recipient'
import { wantsCategoryEmail } from '@/lib/notifications/prefs'
import { loadRecommendCandidates, recommendContext, shortlistTemplates, type TemplateCandidate } from '@/lib/templates/recommend'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { selectAll, selectCount, selectInBatches, selectMany } from '@/supabase/supabase-helpers'
import { latestCompletedArchives } from '@/lib/archive/latest'
import type { LifecycleAgent, LifecycleArchive, LifecycleSnapshot } from './decide'
import { ARCHIVE_EXPIRING_LEAD_MS, LIFECYCLE_SEQUENCES, SUBSCRIPTION_ENDING_LEADS, TRIAL_ENDING_LEAD_MS, lifecycleFloor } from './sequences'
import { loadSentIndex, rowsOrThrow, sendsFor } from './store'

// Enough to drain any realistic backlog at one email per user per tick, and short enough to keep the
// IN lists well under PostgREST's URL limit.
const CANDIDATE_LIMIT = 200
const RUN_SCAN_LIMIT = 5000
const RUN_SCAN_PAGE = 1000
const DAY_MS = 24 * 60 * 60_000

// Every run the engine reports ends on one of these, whatever started it.
const RUN_COMPLETION_EVENTS = ['agent.message.completed', 'agent.schedule.completed', 'agent.trigger.completed']

// A run started from the chat carries no `source`: the engine cannot send 'chat', which is not a
// session_source on the hub side. See apps/engine/src/runtime/loop.ts.
const MANUAL_EVENT = 'agent.message.completed'

const MIN_MANUAL_RUNS = 2

type Client = SupabaseClient<Database>

export type WorkspaceRow = {
    id: number
    name: string | null
    plan: string | null
    trial_started_at: string | null
    trial_ends_at: string | null
    subscription_status: string | null
    subscription_cancel_at: string | null
    first_paid_at: string | null
    stripe_customer_id: string | null
    stripe_subscription_id: string | null
    current_period_end: string | null
    onboarded_at: string | null
    boxes_archived_at: string | null
    payment_failed_at: string | null
    organization_id: string | null
    renewal_reminder_at: string | null
    renewal_reminder_user_id: string | null
    // What the workspace's onboarding learned, read from workspace_onboarding and kept beside the
    // row because the recommendation email is the only thing that needs it.
    onboarding_answers: unknown
}

const WORKSPACE_COLUMNS = [
    'id',
    'name',
    'plan',
    'trial_started_at',
    'trial_ends_at',
    'subscription_status',
    'subscription_cancel_at',
    'first_paid_at',
    'stripe_customer_id',
    'stripe_subscription_id',
    'current_period_end',
    'onboarded_at',
    'renewal_reminder_at',
    'renewal_reminder_user_id',
    'boxes_archived_at',
    'payment_failed_at',
    'organization_id',
] as const
export type UserRow = { id: string; workspace_id: number; signed_up_at: string | null; email_notification_prefs: unknown }
type MemberRow = { workspace_id: number; user_id: string; created_at: string }

export type LifecycleContext = {
    snapshots: LifecycleSnapshot[]
    // Carried beside the snapshots because the emails need them and the decision does not.
    users: Map<string, UserRow>
    workspaces: Map<number, WorkspaceRow>
    agentNames: Map<string, string>
}

function since(now: Date, ms: number, floor: Date | null): string {
    const start = new Date(now.getTime() - ms)
    return (floor && floor > start ? floor : start).toISOString()
}

// Onboarding is a workspace fact, so whether a signup finished it is only known once their workspace
// is read: every recent signup comes in, and the rung itself leaves out the onboarded ones.
async function findCandidateUsers(supabase: Client, now: Date): Promise<Set<string>> {
    const data = rowsOrThrow('users', await selectMany(
        supabase,
        'users',
        ['id'] as const,
        { signed_up_at: { gte: since(now, LIFECYCLE_SEQUENCES.onboarding_resume.maxAgeMs, lifecycleFloor()) } },
        { column: 'signed_up_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    return new Set(data.map(row => row.id))
}

async function findOnboardedWorkspaces(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id'] as const,
        { onboarded_at: { gte: since(now, LIFECYCLE_SEQUENCES.agent_recommendations.maxAgeMs, lifecycleFloor()) } },
        { column: 'onboarded_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    return new Set(data.map(row => row.id))
}

// Newest first on both sides of the deadline, with the lower bounds applied in TypeScript. Read
// oldest first, the trials already handled filled the limit and the newest ones never got their
// notice, which also meant their box was never torn down.
async function findCandidateWorkspaces(supabase: Client, now: Date): Promise<Set<number>> {
    const trialsByLatestEnd = (upTo: Date) =>
        selectMany(supabase, 'workspaces', ['id', 'trial_ends_at'] as const, { trial_ends_at: { lte: upTo.toISOString() } }, { column: 'trial_ends_at', ascending: false }, CANDIDATE_LIMIT)

    const [endingSoon, ended] = (await Promise.all([trialsByLatestEnd(new Date(now.getTime() + TRIAL_ENDING_LEAD_MS)), trialsByLatestEnd(now)])).map(result => rowsOrThrow('workspaces', result))
    const endedSince = Date.parse(since(now, LIFECYCLE_SEQUENCES.trial_ended.maxAgeMs, lifecycleFloor()))

    return new Set([
        ...endingSoon.filter(row => row.trial_ends_at && Date.parse(row.trial_ends_at) > now.getTime()).map(row => row.id),
        ...ended.filter(row => row.trial_ends_at && Date.parse(row.trial_ends_at) >= endedSince).map(row => row.id),
    ])
}

// The workspaces whose subscription has an end date in the next week.
async function findEndingWorkspaces(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id', 'subscription_cancel_at'] as const,
        { subscription_cancel_at: { gte: now.toISOString() } },
        { column: 'subscription_cancel_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    const horizon = now.getTime() + LIFECYCLE_SEQUENCES.subscription_ending_7d.maxAgeMs + SUBSCRIPTION_ENDING_LEADS.subscription_ending_7d
    return new Set(data.filter(row => row.subscription_cancel_at && Date.parse(row.subscription_cancel_at) <= horizon).map(row => row.id))
}

// Archives expiring within the notice's week, soonest first, then checked against each workspace's
// latest archive: an older one left by an earlier pause can be expiring while the current one has
// months to go.
async function findExpiringArchives(supabase: Client, now: Date): Promise<Map<number, LifecycleArchive>> {
    const expiring = rowsOrThrow('workspace_archives', await selectMany(
        supabase,
        'workspace_archives',
        ['workspace_id', 'expires_at'] as const,
        { archived_at: { notNull: true }, expires_at: { gte: now.toISOString() } },
        { column: 'expires_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    const horizon = now.getTime() + ARCHIVE_EXPIRING_LEAD_MS
    const workspaceIds = [...new Set(expiring.filter(row => row.expires_at && Date.parse(row.expires_at) <= horizon).map(row => row.workspace_id))]
    if (workspaceIds.length === 0) return new Map()

    const archives = rowsOrThrow('workspace_archives', await selectInBatches(workspaceIds, batch => selectAll(supabase, 'workspace_archives', ['workspace_id', 'archived_at', 'expires_at'] as const, { workspace_id: batch, archived_at: { notNull: true } }, { column: 'id' })))
    const paused = new Map<number, LifecycleArchive>()
    for (const [workspaceId, archive] of latestCompletedArchives(archives)) {
        if (archive.archived_at && archive.expires_at) paused.set(workspaceId, { archivedAt: new Date(archive.archived_at), expiresAt: new Date(archive.expires_at) })
    }
    return paused
}

// The trials still running: their calendar (trial-calendar.ts) speaks while they run.
async function findRunningTrials(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id'] as const,
        { subscription_status: 'trialing', trial_started_at: { gte: since(now, TRIAL_MAX_DAYS * DAY_MS, lifecycleFloor()) }, trial_ends_at: { gt: now.toISOString() } },
        { column: 'trial_started_at', ascending: false },
        CANDIDATE_LIMIT,
    ))
    return new Set(data.map(row => row.id))
}

// What the trial's calendar reads for each person and workspace: the steps done, whether WhatsApp
// reaches them, and when each trial message went.
async function loadCalendarFacts(supabase: Client, userIds: string[], workspaceIds: number[], now: Date) {
    const since = new Date(now.getTime() - TRIAL_MAX_DAYS * DAY_MS).toISOString()
    const [steps, phones, messages] = await Promise.all([
        selectInBatches(workspaceIds, batch => selectAll(supabase, 'workspace_getting_started', ['workspace_id', 'item'] as const, { workspace_id: batch }, { column: 'workspace_id' })).then(result => rowsOrThrow('workspace_getting_started', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'user_phones', ['user_id', ...RECIPIENT_COLUMNS] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('user_phones', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'whatsapp_messages', ['user_id', 'template_key', 'created_at', 'status'] as const, { user_id: batch, created_at: { gte: since } }, { column: 'created_at' })).then(result => rowsOrThrow('whatsapp_messages', result)),
    ])
    const stepsDone = new Map<number, Set<string>>()
    for (const row of steps) stepsDone.set(row.workspace_id, (stepsDone.get(row.workspace_id) ?? new Set()).add(row.item))
    const reachable = new Set(phones.filter(row => whatsappRecipientOf(row, 'marketing').ok).map(row => row.user_id))
    const whatsappSent = new Map<string, Map<string, Date>>()
    for (const row of messages) {
        if (row.status === 'failed' || row.status === 'rejected') continue
        const sent = whatsappSent.get(row.user_id) ?? new Map<string, Date>()
        const at = new Date(row.created_at)
        const earlier = sent.get(row.template_key)
        if (!earlier || at < earlier) sent.set(row.template_key, at)
        whatsappSent.set(row.user_id, sent)
    }
    return { stepsDone, reachable, whatsappSent }
}

// The workspaces a declined payment has just paused.
async function findPausedAfterDecline(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id'] as const,
        { boxes_archived_at: { gte: since(now, LIFECYCLE_SEQUENCES.workspace_paused.maxAgeMs, lifecycleFloor()) }, payment_failed_at: { notNull: true } },
        { column: 'boxes_archived_at', ascending: false },
        CANDIDATE_LIMIT,
    ))
    return new Set(data.map(row => row.id))
}

// The people whose renewal reminder is due. They are recipients in their own right, not through
// their workspace's founder: the reminder goes to whoever asked for it.
async function findReminderRequesters(supabase: Client, now: Date): Promise<Set<string>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['renewal_reminder_at', 'renewal_reminder_user_id'] as const,
        { renewal_reminder_at: { gte: new Date(now.getTime() - LIFECYCLE_SEQUENCES.renewal_reminder_7d.maxAgeMs).toISOString() } },
        { column: 'renewal_reminder_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    return new Set(data.flatMap(row => (row.renewal_reminder_user_id && row.renewal_reminder_at && Date.parse(row.renewal_reminder_at) <= now.getTime() ? [row.renewal_reminder_user_id] : [])))
}

async function findIdleAgents(supabase: Client, now: Date): Promise<Map<number, LifecycleAgent[]>> {
    const agents = rowsOrThrow('agents', await selectMany(
        supabase,
        'agents',
        ['id', 'workspace_id', 'name', 'created_at'] as const,
        { kind: 'coworker', created_at: { gte: since(now, LIFECYCLE_SEQUENCES.agent_idle.maxAgeMs, lifecycleFloor()) }, disabled_at: { isNull: true } },
        { column: 'created_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    if (agents.length === 0) return new Map()

    const ran = rowsOrThrow('notifications', await selectInBatches(agents.map(agent => agent.id), batch => selectAll(supabase, 'notifications', ['agent_id'] as const, { agent_id: batch, event: RUN_COMPLETION_EVENTS }, { column: 'id' })))
    const everRan = new Set(ran.map(row => row.agent_id))

    const byWorkspace = new Map<number, LifecycleAgent[]>()
    for (const agent of agents) {
        if (everRan.has(agent.id)) continue
        const list = byWorkspace.get(agent.workspace_id) ?? []
        list.push({ id: agent.id, name: agent.name, at: new Date(agent.created_at) })
        byWorkspace.set(agent.workspace_id, list)
    }
    return byWorkspace
}

type RunScan = {
    firstSuccessByWorkspace: Map<number, Date>
    successesByWorkspace: Map<number, number>
    manualByAgent: Map<string, { count: number; last: Date; workspaceId: number }>
    scheduledAgents: Set<string>
}

// Page by page: PostgREST answers at most `max_rows` (1000) whatever the limit asked, so a single
// read of RUN_SCAN_LIMIT rows silently stopped at the first thousand.
async function readRecentRuns(supabase: Client, now: Date) {
    const rows: { workspace_id: number; agent_id: string | null; event: string; kind: string; source: string | null; created_at: string }[] = []
    for (let offset = 0; offset < RUN_SCAN_LIMIT; offset += RUN_SCAN_PAGE) {
        const data = rowsOrThrow('notifications', await selectMany(
            supabase,
            'notifications',
            ['workspace_id', 'agent_id', 'event', 'kind', 'source', 'created_at'] as const,
            { created_at: { gte: since(now, LIFECYCLE_SEQUENCES.automate_agent.maxAgeMs, lifecycleFloor()) }, agent_id: { notNull: true }, event: RUN_COMPLETION_EVENTS },
            // Newest first: past the limit it is the far end of the window that is dropped, and a
            // workspace whose first result landed this morning is exactly who these emails are for.
            { column: 'created_at', ascending: false },
            RUN_SCAN_PAGE,
            offset,
        ))
        rows.push(...data)
        if (data.length < RUN_SCAN_PAGE) break
    }
    return rows
}

// One pass over the run log serves both the team invite and the automation nudge, which read the
// same rows for different reasons.
async function scanRuns(supabase: Client, now: Date): Promise<RunScan> {
    const rows = await readRecentRuns(supabase, now)

    const scan: RunScan = { firstSuccessByWorkspace: new Map(), successesByWorkspace: new Map(), manualByAgent: new Map(), scheduledAgents: new Set() }
    for (const row of rows) {
        if (!row.agent_id) continue
        const at = new Date(row.created_at)

        if (row.event === 'agent.schedule.completed') scan.scheduledAgents.add(row.agent_id)
        if (row.kind !== 'done') continue

        const earliest = scan.firstSuccessByWorkspace.get(row.workspace_id)
        if (!earliest || at < earliest) scan.firstSuccessByWorkspace.set(row.workspace_id, at)
        scan.successesByWorkspace.set(row.workspace_id, (scan.successesByWorkspace.get(row.workspace_id) ?? 0) + 1)

        if (row.event === MANUAL_EVENT && row.source === null) {
            const entry = scan.manualByAgent.get(row.agent_id)
            scan.manualByAgent.set(row.agent_id, { count: (entry?.count ?? 0) + 1, last: entry && entry.last > at ? entry.last : at, workspaceId: row.workspace_id })
        }
    }
    return scan
}

// The run scan only proves no schedule fired inside its window. The "ever" half is confirmed one
// query per finalist, a handful per tick, rather than by widening the scan for everyone.
async function neverScheduled(supabase: Client, agentIds: string[]): Promise<Set<string>> {
    const never = new Set<string>()
    await Promise.all(
        agentIds.map(async agentId => {
            const { data, error } = await selectCount(supabase, 'notifications', { agent_id: agentId, event: 'agent.schedule.completed' })
            if (error) throw new Error(`lifecycle: reading notifications failed: ${errorMessage(error, JSON.stringify(error))}`)
            if ((data ?? 0) === 0) never.add(agentId)
        }),
    )
    return never
}

function tally<T>(rows: T[], key: (row: T) => number): Map<number, number> {
    const counts = new Map<number, number>()
    for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
    return counts
}

function foundersOf(members: MemberRow[]): Map<number, string> {
    const earliest = new Map<number, MemberRow>()
    for (const member of members) {
        const current = earliest.get(member.workspace_id)
        if (!current || member.created_at < current.created_at) earliest.set(member.workspace_id, member)
    }
    return new Map([...earliest].map(([workspaceId, member]) => [workspaceId, member.user_id]))
}

// The latest sign of life of each person: the web app's presence beat and the last day the mobile
// app called the hub inside the inactivity window. Older app days cannot change the answer.
async function loadLastSeen(supabase: Client, userIds: string[], now: Date): Promise<{ presence: Map<string, Date>; appDays: Map<string, Date> }> {
    if (userIds.length === 0) return { presence: new Map(), appDays: new Map() }
    const since = new Date(now.getTime() - MARKETING_INACTIVE_AFTER_MS).toISOString().slice(0, 10)
    const [presenceRows, dayRows] = await Promise.all([
        selectInBatches(userIds, batch => selectAll(supabase, 'user_presence', ['user_id', 'last_seen_at'] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('user_presence', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'app_build_days', ['user_id', 'day'] as const, { user_id: batch, day: { gte: since } }, { column: 'day' })).then(result => rowsOrThrow('app_build_days', result)),
    ])
    const presence = new Map(presenceRows.map(row => [row.user_id, new Date(row.last_seen_at)]))
    const appDays = new Map<string, Date>()
    for (const row of dayRows) {
        const day = new Date(row.day)
        const current = appDays.get(row.user_id)
        if (!current || day > current) appDays.set(row.user_id, day)
    }
    return { presence, appDays }
}

async function loadAgentNames(supabase: Client, agentIds: string[]): Promise<Map<string, string>> {
    if (agentIds.length === 0) return new Map()
    const data = rowsOrThrow('agents', await selectInBatches(agentIds, batch => selectAll(supabase, 'agents', ['id', 'name'] as const, { id: batch }, { column: 'id' })))
    return new Map(data.map(row => [row.id, row.name]))
}

// The catalogue is read once for the whole tick, and only when someone could actually receive the
// recommendation email.
async function loadTemplatesIfNeeded(supabase: Client, users: UserRow[], workspaces: Map<number, WorkspaceRow>, agentCounts: Map<number, number>): Promise<TemplateCandidate[] | null> {
    const needed = users.some(user => workspaces.get(user.workspace_id)?.onboarded_at && (agentCounts.get(user.workspace_id) ?? 0) === 0)
    return needed ? loadRecommendCandidates(supabase) : null
}

function habitAgentsFor(runs: RunScan, confirmed: Set<string>, names: Map<string, string>, workspaceId: number): LifecycleAgent[] {
    return [...runs.manualByAgent.entries()]
        .filter(([agentId, entry]) => confirmed.has(agentId) && entry.workspaceId === workspaceId)
        .map(([agentId, entry]) => ({ id: agentId, name: names.get(agentId) ?? 'your coworker', at: entry.last, runs: entry.count }))
}

/**
 * One snapshot per person the sweeper should consider. `only` narrows the whole sweep to a few
 * accounts, which is how the task is exercised by hand without touching anybody else.
 */
export async function loadLifecycleContext(supabase: Client, now: Date, only?: string[]): Promise<LifecycleContext> {
    const empty: LifecycleContext = { snapshots: [], users: new Map(), workspaces: new Map(), agentNames: new Map() }

    const [userIds, workspaceIds, endingWorkspaceIds, onboardedWorkspaceIds, expiringArchives, reminderRequesters, idleAgents, runs, pausedAfterDecline, runningTrials] = await Promise.all([
        findCandidateUsers(supabase, now),
        findCandidateWorkspaces(supabase, now),
        findEndingWorkspaces(supabase, now),
        findOnboardedWorkspaces(supabase, now),
        findExpiringArchives(supabase, now),
        findReminderRequesters(supabase, now),
        findIdleAgents(supabase, now),
        scanRuns(supabase, now),
        findPausedAfterDecline(supabase, now),
        findRunningTrials(supabase, now),
    ])

    for (const userId of reminderRequesters) userIds.add(userId)

    for (const workspaceId of endingWorkspaceIds) workspaceIds.add(workspaceId)
    for (const workspaceId of pausedAfterDecline) workspaceIds.add(workspaceId)
    for (const workspaceId of runningTrials) workspaceIds.add(workspaceId)
    for (const workspaceId of expiringArchives.keys()) workspaceIds.add(workspaceId)
    for (const workspaceId of onboardedWorkspaceIds) workspaceIds.add(workspaceId)

    for (const workspaceId of idleAgents.keys()) workspaceIds.add(workspaceId)
    for (const workspaceId of runs.firstSuccessByWorkspace.keys()) workspaceIds.add(workspaceId)
    for (const entry of runs.manualByAgent.values()) workspaceIds.add(entry.workspaceId)
    if (workspaceIds.size === 0 && userIds.size === 0) return empty

    // Read once here to turn the candidate workspaces into recipients, and again below over the
    // wider set, once the users have brought their own workspaces in.
    const memberRows = rowsOrThrow('workspace_members', await selectInBatches([...workspaceIds], batch => selectWorkspaceMembers(supabase, ['workspace_id', 'user_id', 'created_at'] as const, { workspace_id: batch })))
    for (const founder of foundersOf(memberRows).values()) userIds.add(founder)

    if (only) for (const id of [...userIds]) if (!only.includes(id)) userIds.delete(id)
    if (userIds.size === 0) return empty

    const userRows = rowsOrThrow('users', await selectInBatches([...userIds], batch => selectAll(supabase, 'users', ['id', 'workspace_id', 'signed_up_at', 'email_notification_prefs'] as const, { id: batch }, { column: 'id' })))
    const users = userRows as UserRow[]
    const allWorkspaceIds = [...new Set([...workspaceIds, ...users.map(user => user.workspace_id)])]

    const [workspaceRows, onboardingRows, allMembers, allAgents] = await Promise.all([
        selectInBatches(allWorkspaceIds, batch => selectAll(supabase, 'workspaces', WORKSPACE_COLUMNS, { id: batch }, { column: 'id' })).then(result => rowsOrThrow('workspaces', result)),
        selectInBatches(allWorkspaceIds, batch => selectAll(supabase, 'workspace_onboarding', ['workspace_id', 'answers'] as const, { workspace_id: batch }, { column: 'workspace_id' })).then(result => rowsOrThrow('workspace_onboarding', result)),
        // Rows rather than a count per workspace: one query per batch beats one per workspace.
        selectInBatches(allWorkspaceIds, batch => selectWorkspaceMembers(supabase, ['workspace_id', 'user_id', 'created_at'] as const, { workspace_id: batch })).then(result => rowsOrThrow('workspace_members', result)),
        selectInBatches(allWorkspaceIds, batch => selectAll(supabase, 'agents', ['workspace_id'] as const, { workspace_id: batch, kind: 'coworker' }, { column: 'id' })).then(result => rowsOrThrow('agents', result)),
    ])

    const answersByWorkspace = new Map(onboardingRows.map(row => [row.workspace_id, row.answers]))
    const workspaces = new Map(workspaceRows.map(row => [row.id, { ...row, onboarding_answers: answersByWorkspace.get(row.id) ?? null } as WorkspaceRow]))
    const memberCounts = tally(allMembers, row => row.workspace_id)
    const agentCounts = tally(allAgents, row => row.workspace_id)
    const founders = foundersOf(allMembers)

    const habitFinalists = [...runs.manualByAgent.entries()].filter(([agentId, entry]) => entry.count >= MIN_MANUAL_RUNS && !runs.scheduledAgents.has(agentId)).map(([agentId]) => agentId)
    const confirmedHabit = await neverScheduled(supabase, habitFinalists)

    const [agentNames, templates, sent, lastSeen, calendar] = await Promise.all([
        loadAgentNames(supabase, [...new Set([...confirmedHabit, ...[...idleAgents.values()].flat().map(agent => agent.id)])]),
        loadTemplatesIfNeeded(supabase, users, workspaces, agentCounts),
        loadSentIndex(supabase, [...userIds], allWorkspaceIds),
        loadLastSeen(supabase, [...userIds], now),
        loadCalendarFacts(supabase, [...userIds], allWorkspaceIds, now),
    ])

    // Trials, prices, nudges, what Rerun keeps and for how long: none of it is for the people of a
    // workspace an organization runs. What concerns its organization is sent apart. An account whose
    // workspace row is gone gets nothing either.
    const recipients = users.filter(user => {
        const workspace = workspaces.get(user.workspace_id)
        return !!workspace && !isManagedWorkspace(workspace)
    })

    const snapshots = recipients.map(user => {
        const workspace = workspaces.get(user.workspace_id)
        const answers = (workspace?.onboarding_answers ?? null) as OnboardingAnswers | null

        return {
            userId: user.id,
            workspaceId: user.workspace_id,
            isFounder: founders.get(user.workspace_id) === user.id,
            signedUpAt: user.signed_up_at ? new Date(user.signed_up_at) : null,
            lastActiveAt: lastActiveAt({ lastSeenAt: lastSeen.presence.get(user.id) ?? null, lastAppDay: lastSeen.appDays.get(user.id) ?? null, signedUpAt: user.signed_up_at ? new Date(user.signed_up_at) : null }),
            onboardingCompletedAt: workspace?.onboarded_at ? new Date(workspace.onboarded_at) : null,
            onboardingStep: workspace && !workspace.onboarded_at ? onboardingStep({ answers: (answers ?? {}) as ForemanAnswers, entitled: isSubscriptionEntitled(workspace.subscription_status), billing: BILLING_ENABLED }) : null,
            trialStartedAt: workspace?.trial_started_at ? new Date(workspace.trial_started_at) : null,
            trialEndsAt: workspace?.trial_ends_at ? new Date(workspace.trial_ends_at) : null,
            subscriptionEntitled: isMachineEntitled(workspace?.subscription_status),
            trialLapsed: !!workspace && isTrialLapsed(workspace.subscription_status, workspace.first_paid_at),
            trialPaymentFailed: workspace?.subscription_status === 'past_due',
            subscriptionPaid: isPaidSubscription(workspace?.subscription_status),
            // A lifetime plan never ends: a date there is the one its cancelled trial left before the code.
            subscriptionCancelAt: workspace?.subscription_cancel_at && !isLifetimePlan(workspace) ? new Date(workspace.subscription_cancel_at) : null,
            boxesArchivedAt: workspace?.boxes_archived_at ? new Date(workspace.boxes_archived_at) : null,
            paymentFailedAt: workspace?.payment_failed_at ? new Date(workspace.payment_failed_at) : null,
            pausedArchive: expiringArchives.get(user.workspace_id) ?? null,
            renewalReminderAt: workspace?.renewal_reminder_at && workspace.renewal_reminder_user_id === user.id ? new Date(workspace.renewal_reminder_at) : null,
            memberCount: memberCounts.get(user.workspace_id) ?? 1,
            agentCount: agentCounts.get(user.workspace_id) ?? 0,
            firstSuccessfulRunAt: runs.firstSuccessByWorkspace.get(user.workspace_id) ?? null,
            successfulRuns: runs.successesByWorkspace.get(user.workspace_id) ?? 0,
            idleAgents: idleAgents.get(user.workspace_id) ?? [],
            habitAgents: habitAgentsFor(runs, confirmedHabit, agentNames, user.workspace_id),
            recommendationCount: templates ? shortlistTemplates(templates, recommendContext(answers, now)).length : 0,
            sent: sendsFor(sent, user.id, user.workspace_id),
            stepsDone: calendar.stepsDone.get(user.workspace_id) ?? new Set(),
            whatsappReachable: calendar.reachable.has(user.id),
            whatsappSent: calendar.whatsappSent.get(user.id) ?? new Map(),
            wantsProduct: wantsCategoryEmail(user.email_notification_prefs, 'product'),
            wantsBilling: wantsCategoryEmail(user.email_notification_prefs, 'billing'),
        } satisfies LifecycleSnapshot
    })

    return { snapshots, users: new Map(recipients.map(user => [user.id, user])), workspaces, agentNames }
}
