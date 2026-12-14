// Every Supabase read of one sweep. The rest of the module works off resolved snapshots, so this is
// the only file that has to know how a signal is stored.
//
// Two shapes recur. Anti-joins ("agents that never ran", "workspaces with no agent") are done by
// fetching the positive side over the same bounded id list and subtracting with a Set: PostgREST has
// no NOT EXISTS.
import type { SupabaseClient } from '@supabase/supabase-js'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import type { OnboardingAnswers } from '@/app/actions/onboarding'
import { isMachineEntitled, isPaidSubscription, isSubscriptionEntitled, isTrialLapsed } from '@/ee/lib/billing/entitlement'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { isYearlyBasePriceId } from '@/ee/lib/billing/stripe'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import type { ForemanAnswers } from '@/lib/foreman/phase'
import { isAgencySector } from '@/lib/onboarding/sectors'
import { onboardingStep } from '@/lib/onboarding/step'
import { lastActiveAt, MARKETING_INACTIVE_AFTER_MS } from '@/lib/notifications/marketing-audience'
import { TRIAL_MAX_DAYS } from '@/lib/onboarding/trial-extension'
import { RECIPIENT_COLUMNS, whatsappRecipientOf } from '@/lib/whatsapp/recipient'
import { wantsCategoryEmail } from '@/lib/notifications/prefs'
import { loadRecommendCandidates, recommendContext, shortlistTemplates, type TemplateCandidate } from '@/lib/templates/recommend'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { selectAll, selectInBatches, selectMany } from '@/supabase/supabase-helpers'
import { latestCompletedArchives } from '@/lib/archive/latest'
import type { LifecycleAgent, LifecycleArchive, LifecycleSnapshot } from './decide'
import { AGENCY_CANCELLED_AFTER_MS, AGENCY_FOLLOWUP_AFTER_MS, AGENCY_WHITE_LABEL_AFTER_MS, ARCHIVE_EXPIRING_LEAD_MS, LIFECYCLE_SEQUENCES, PAUSE_RESUMING_LEAD_MS, REFERRAL_INVITE_AFTER_MS, SUBSCRIPTION_ENDING_LEADS, SWITCH_TO_YEARLY_AFTER_MS, TRIAL_ENDING_LEAD_MS, TRUSTPILOT_AFTER_SECOND_PAYMENT_MS, TRUSTPILOT_LIFETIME_AFTER_MS, TRUSTPILOT_YEARLY_AFTER_MS, USAGE_DROP_PAYING_FOR_MS, USAGE_REVIEW_MONTHS, lifecycleFloor } from './sequences'
import { loadSentIndex, rowsOrThrow, sendsFor } from './store'

// Enough to drain any realistic backlog at one email per user per tick, and short enough to keep the
// IN lists well under PostgREST's URL limit.
const CANDIDATE_LIMIT = 200
const RUN_SCAN_LIMIT = 5000
const RUN_SCAN_PAGE = 1000
const DAY_MS = 24 * 60 * 60_000

// Every run the engine reports ends on one of these, whatever started it.
export const RUN_COMPLETION_EVENTS = ['agent.message.completed', 'agent.schedule.completed', 'agent.trigger.completed']

// A whole trial, past its longest extension.
const RUN_SCAN_WINDOW_MS = 14 * DAY_MS

type Client = SupabaseClient<Database>

export type WorkspaceRow = {
    id: number
    name: string | null
    plan: string | null
    trial_started_at: string | null
    trial_ends_at: string | null
    subscription_status: string | null
    subscription_cancel_at: string | null
    subscription_cancel_requested_at: string | null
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
    trial_more_time_at: string | null
    pause_starts_at: string | null
    pause_ends_at: string | null
    plan: string
    stripe_price_id: string | null
    // What the workspace's onboarding learned, read from workspace_onboarding and kept beside the
    // row because the recommendation email is the only thing that needs it.
    onboarding_answers: unknown
}

const WORKSPACE_COLUMNS = [
    'id',
    'name',
    'trial_started_at',
    'trial_ends_at',
    'subscription_status',
    'subscription_cancel_at',
    'subscription_cancel_requested_at',
    'first_paid_at',
    'stripe_customer_id',
    'stripe_subscription_id',
    'current_period_end',
    'onboarded_at',
    'renewal_reminder_at',
    'renewal_reminder_user_id',
    'trial_more_time_at',
    'pause_starts_at',
    'pause_ends_at',
    'plan',
    'stripe_price_id',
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
// is read: every recent signup comes in, and the rung itself leaves out the onboarded ones. The card
// screen comes after the signup, so its emails reach a day further back.
async function findCandidateUsers(supabase: Client, now: Date): Promise<Set<string>> {
    const data = rowsOrThrow('users', await selectMany(
        supabase,
        'users',
        ['id'] as const,
        { signed_up_at: { gte: since(now, Math.max(LIFECYCLE_SEQUENCES.onboarding_resume.maxAgeMs, LIFECYCLE_SEQUENCES.card_abandoned_24h.maxAgeMs + DAY_MS), lifecycleFloor()) } },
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

// The workspaces whose first payment falls inside one of these windows, each `[from, to)` ago: the
// moments of a customer's life the plan emails speak at.
async function findFirstPaidWithin(supabase: Client, now: Date, windows: readonly { fromMs: number; toMs: number }[]): Promise<Set<number>> {
    const found = new Set<number>()
    for (const window of windows) {
        const data = rowsOrThrow('workspaces', await selectMany(
            supabase,
            'workspaces',
            ['id', 'first_paid_at'] as const,
            { first_paid_at: { gte: new Date(now.getTime() - window.toMs).toISOString() } },
            { column: 'first_paid_at', ascending: true },
            CANDIDATE_LIMIT,
        ))
        const latest = now.getTime() - window.fromMs
        for (const row of data) if (row.first_paid_at && Date.parse(row.first_paid_at) <= latest) found.add(row.id)
    }
    return found
}

// The lifetime deals redeemed inside one of these windows, each `[from, to)` ago.
async function findRedeemedWithin(supabase: Client, now: Date, windows: readonly { fromMs: number; toMs: number }[]): Promise<Set<number>> {
    const found = new Set<number>()
    for (const window of windows) {
        const data = rowsOrThrow('invitation_redemptions', await selectMany(
            supabase,
            'invitation_redemptions',
            ['workspace_id', 'redeemed_at'] as const,
            { redeemed_at: { gte: new Date(now.getTime() - window.toMs).toISOString() } },
            { column: 'redeemed_at', ascending: true },
            CANDIDATE_LIMIT,
        ))
        const latest = now.getTime() - window.fromMs
        for (const row of data) if (Date.parse(row.redeemed_at) <= latest) found.add(row.workspace_id)
    }
    return found
}

// When each workspace redeemed its code: the latest one, a retired beta code redeemed earlier being
// older. Only a lifetime plan reads it.
async function loadRedeemedAt(supabase: Client, workspaceIds: number[]): Promise<Map<number, Date>> {
    const rows = rowsOrThrow('invitation_redemptions', await selectInBatches(workspaceIds, batch => selectAll(supabase, 'invitation_redemptions', ['workspace_id', 'redeemed_at'] as const, { workspace_id: batch }, { column: 'redeemed_at' })))
    const latest = new Map<number, Date>()
    for (const row of rows) {
        const at = new Date(row.redeemed_at)
        const known = latest.get(row.workspace_id)
        if (!known || at > known) latest.set(row.workspace_id, at)
    }
    return latest
}

// Around each quarter of a customer's life, wide enough for any month length: the rung keeps the exact date.
const USAGE_REVIEW_WINDOWS = Object.values(USAGE_REVIEW_MONTHS).map(months => ({ fromMs: months * 28 * DAY_MS, toMs: months * 31 * DAY_MS + LIFECYCLE_SEQUENCES.usage_review_3m.maxAgeMs }))

// A drop in use can befall any subscriber, so finding one reads every paying workspace and its
// founder's month of activity: done on one sweep a day, the one that starts in this hour, rather than
// on all 96. The email has no hour to keep.
const USAGE_DROP_SCAN_HOUR_UTC = 9
const SWEEP_EVERY_MS = 15 * 60_000

export function isUsageDropScan(now: Date): boolean {
    return now.getUTCHours() === USAGE_DROP_SCAN_HOUR_UTC && now.getUTCMinutes() * 60_000 + now.getUTCSeconds() * 1000 < SWEEP_EVERY_MS
}

async function findSubscribersOfAMonth(supabase: Client, now: Date): Promise<Set<number>> {
    if (!isUsageDropScan(now)) return new Set()
    const data = rowsOrThrow('workspaces', await selectAll(
        supabase,
        'workspaces',
        ['id'] as const,
        { subscription_status: 'active', first_paid_at: { lte: new Date(now.getTime() - USAGE_DROP_PAYING_FOR_MS).toISOString() } },
        { column: 'id' },
    ))
    return new Set(data.map(row => row.id))
}

// The people who signed up inside one of these windows, each `[from, to)` ago.
async function findSignedUpWithin(supabase: Client, now: Date, windows: readonly { fromMs: number; toMs: number }[]): Promise<Set<string>> {
    const found = new Set<string>()
    for (const window of windows) {
        const data = rowsOrThrow('users', await selectMany(
            supabase,
            'users',
            ['id', 'signed_up_at'] as const,
            { signed_up_at: { gte: new Date(now.getTime() - window.toMs).toISOString() } },
            { column: 'signed_up_at', ascending: true },
            CANDIDATE_LIMIT,
        ))
        const latest = now.getTime() - window.fromMs
        for (const row of data) if (row.signed_up_at && Date.parse(row.signed_up_at) <= latest) found.add(row.id)
    }
    return found
}

// The workspaces whose cancellation was asked for long enough ago for the agency email.
async function findCancelRequested(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id', 'subscription_cancel_requested_at'] as const,
        { subscription_cancel_requested_at: { gte: new Date(now.getTime() - AGENCY_CANCELLED_AFTER_MS - LIFECYCLE_SEQUENCES.agency_cancelled.maxAgeMs).toISOString() } },
        { column: 'subscription_cancel_requested_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    const latest = now.getTime() - AGENCY_CANCELLED_AFTER_MS
    return new Set(data.filter(row => row.subscription_cancel_requested_at && Date.parse(row.subscription_cancel_requested_at) <= latest).map(row => row.id))
}

// Who is in two workspaces or more, and who belongs to an organization: the agency emails read both.
async function loadAgencyFacts(supabase: Client, userIds: string[]): Promise<{ workspaceCounts: Map<string, number>; inOrganization: Set<string> }> {
    const [memberships, organizations] = await Promise.all([
        selectInBatches(userIds, batch => selectWorkspaceMembers(supabase, ['user_id', 'workspace_id'] as const, { user_id: batch })).then(result => rowsOrThrow('workspace_members', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'organization_members', ['user_id'] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('organization_members', result)),
    ])
    const workspaceCounts = new Map<string, number>()
    for (const row of memberships) workspaceCounts.set(row.user_id, (workspaceCounts.get(row.user_id) ?? 0) + 1)
    return { workspaceCounts, inOrganization: new Set(organizations.map(row => row.user_id)) }
}

// How a workspace pays for its plan. A legacy yearly price reads as monthly here: the email that
// offers the yearly price asks Stripe again before it goes.
function planIntervalOf(workspace: WorkspaceRow | undefined): LifecycleSnapshot['planInterval'] {
    if (!workspace) return null
    if (isLifetimePlan(workspace)) return 'lifetime'
    if (!isPaidSubscription(workspace.subscription_status)) return null
    return isYearlyBasePriceId(workspace.stripe_price_id) ? 'yearly' : 'monthly'
}

// The paying customers' emails read a month of activity.
const ACTIVITY_WINDOW_DAYS = 30

// What the trial's calendar reads for each person and workspace: the steps done, whether WhatsApp
// reaches them, when each trial message went, and the days they had the web app open.
async function loadCalendarFacts(supabase: Client, userIds: string[], workspaceIds: number[], now: Date) {
    const since = new Date(now.getTime() - TRIAL_MAX_DAYS * DAY_MS).toISOString()
    const activitySince = new Date(now.getTime() - Math.max(TRIAL_MAX_DAYS, ACTIVITY_WINDOW_DAYS) * DAY_MS).toISOString().slice(0, 10)
    const [steps, phones, messages, webDays] = await Promise.all([
        selectInBatches(workspaceIds, batch => selectAll(supabase, 'workspace_getting_started', ['workspace_id', 'item'] as const, { workspace_id: batch }, { column: 'workspace_id' })).then(result => rowsOrThrow('workspace_getting_started', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'user_phones', ['user_id', ...RECIPIENT_COLUMNS] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('user_phones', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'whatsapp_messages', ['user_id', 'template_key', 'created_at', 'status'] as const, { user_id: batch, created_at: { gte: since } }, { column: 'created_at' })).then(result => rowsOrThrow('whatsapp_messages', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'user_active_days', ['user_id', 'workspace_id', 'day'] as const, { user_id: batch, day: { gte: activitySince } }, { column: 'day' })).then(result => rowsOrThrow('user_active_days', result)),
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
    const webDaysOf = new Map<string, Set<string>>()
    for (const row of webDays) {
        const key = `${row.user_id}:${row.workspace_id}`
        webDaysOf.set(key, (webDaysOf.get(key) ?? new Set()).add(row.day))
    }
    return { stepsDone, reachable, whatsappSent, webDaysOf }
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

// The workspaces whose pause, chosen in the cancel flow, ends within the notice's three days.
async function findPausedEnding(supabase: Client, now: Date): Promise<Set<number>> {
    const data = rowsOrThrow('workspaces', await selectMany(
        supabase,
        'workspaces',
        ['id', 'pause_ends_at'] as const,
        { pause_ends_at: { gt: now.toISOString() } },
        { column: 'pause_ends_at', ascending: true },
        CANDIDATE_LIMIT,
    ))
    const horizon = now.getTime() + PAUSE_RESUMING_LEAD_MS
    return new Set(data.filter(row => row.pause_ends_at && Date.parse(row.pause_ends_at) <= horizon).map(row => row.id))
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

type RunScan = { successesByWorkspace: Map<number, number> }

// Page by page: PostgREST answers at most `max_rows` (1000) whatever the limit asked, so a single
// read of RUN_SCAN_LIMIT rows silently stopped at the first thousand.
async function readRecentRuns(supabase: Client, now: Date) {
    const rows: { workspace_id: number }[] = []
    for (let offset = 0; offset < RUN_SCAN_LIMIT; offset += RUN_SCAN_PAGE) {
        const data = rowsOrThrow('notifications', await selectMany(
            supabase,
            'notifications',
            ['workspace_id'] as const,
            { created_at: { gte: since(now, RUN_SCAN_WINDOW_MS, lifecycleFloor()) }, agent_id: { notNull: true }, event: RUN_COMPLETION_EVENTS, kind: 'done' },
            // Newest first: past the limit it is the far end of the window that is dropped.
            { column: 'created_at', ascending: false },
            RUN_SCAN_PAGE,
            offset,
        ))
        rows.push(...data)
        if (data.length < RUN_SCAN_PAGE) break
    }
    return rows
}

// What a trial's last email tells: how many runs its coworkers finished.
async function scanRuns(supabase: Client, now: Date): Promise<RunScan> {
    const rows = await readRecentRuns(supabase, now)
    return { successesByWorkspace: tally(rows, row => row.workspace_id) }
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
async function loadLastSeen(supabase: Client, userIds: string[], now: Date): Promise<{ presence: Map<string, Date>; appDays: Map<string, Date>; appDaySets: Map<string, Set<string>> }> {
    if (userIds.length === 0) return { presence: new Map(), appDays: new Map(), appDaySets: new Map() }
    const since = new Date(now.getTime() - MARKETING_INACTIVE_AFTER_MS).toISOString().slice(0, 10)
    const [presenceRows, dayRows] = await Promise.all([
        selectInBatches(userIds, batch => selectAll(supabase, 'user_presence', ['user_id', 'last_seen_at'] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('user_presence', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'app_build_days', ['user_id', 'day'] as const, { user_id: batch, day: { gte: since } }, { column: 'day' })).then(result => rowsOrThrow('app_build_days', result)),
    ])
    const presence = new Map(presenceRows.map(row => [row.user_id, new Date(row.last_seen_at)]))
    const appDays = new Map<string, Date>()
    const appDaySets = new Map<string, Set<string>>()
    for (const row of dayRows) {
        const day = new Date(row.day)
        const current = appDays.get(row.user_id)
        if (!current || day > current) appDays.set(row.user_id, day)
        appDaySets.set(row.user_id, (appDaySets.get(row.user_id) ?? new Set()).add(row.day))
    }
    return { presence, appDays, appDaySets }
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

/**
 * One snapshot per person the sweeper should consider. `only` narrows the whole sweep to a few
 * accounts, which is how the task is exercised by hand without touching anybody else.
 */
export async function loadLifecycleContext(supabase: Client, now: Date, only?: string[]): Promise<LifecycleContext> {
    const empty: LifecycleContext = { snapshots: [], users: new Map(), workspaces: new Map(), agentNames: new Map() }

    const [userIds, workspaceIds, endingWorkspaceIds, onboardedWorkspaceIds, expiringArchives, reminderRequesters, idleAgents, runs, pausedAfterDecline, runningTrials, pausedEnding, payingMilestones, lifetimeMilestones, subscribers, agencySignups, cancelRequested] = await Promise.all([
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
        findPausedEnding(supabase, now),
        findFirstPaidWithin(supabase, now, [
            { fromMs: SWITCH_TO_YEARLY_AFTER_MS, toMs: SWITCH_TO_YEARLY_AFTER_MS + LIFECYCLE_SEQUENCES.switch_to_yearly.maxAgeMs },
            { fromMs: REFERRAL_INVITE_AFTER_MS, toMs: REFERRAL_INVITE_AFTER_MS + LIFECYCLE_SEQUENCES.referral_invite.maxAgeMs },
            ...USAGE_REVIEW_WINDOWS,
            // The renewal a month in, of any length, and the yearly plan's month.
            { fromMs: 28 * DAY_MS + TRUSTPILOT_AFTER_SECOND_PAYMENT_MS, toMs: 31 * DAY_MS + TRUSTPILOT_AFTER_SECOND_PAYMENT_MS + LIFECYCLE_SEQUENCES.trustpilot_invite.maxAgeMs },
            { fromMs: TRUSTPILOT_YEARLY_AFTER_MS, toMs: TRUSTPILOT_YEARLY_AFTER_MS + LIFECYCLE_SEQUENCES.trustpilot_invite.maxAgeMs },
        ]),
        findRedeemedWithin(supabase, now, [...USAGE_REVIEW_WINDOWS, { fromMs: TRUSTPILOT_LIFETIME_AFTER_MS, toMs: TRUSTPILOT_LIFETIME_AFTER_MS + LIFECYCLE_SEQUENCES.trustpilot_invite.maxAgeMs }]),
        findSubscribersOfAMonth(supabase, now),
        findSignedUpWithin(supabase, now, [
            { fromMs: AGENCY_WHITE_LABEL_AFTER_MS, toMs: AGENCY_WHITE_LABEL_AFTER_MS + LIFECYCLE_SEQUENCES.agency_white_label.maxAgeMs },
            { fromMs: AGENCY_FOLLOWUP_AFTER_MS, toMs: AGENCY_FOLLOWUP_AFTER_MS + LIFECYCLE_SEQUENCES.agency_white_label_followup.maxAgeMs },
        ]),
        findCancelRequested(supabase, now),
    ])

    for (const userId of reminderRequesters) userIds.add(userId)
    for (const userId of agencySignups) userIds.add(userId)

    for (const workspaceId of endingWorkspaceIds) workspaceIds.add(workspaceId)
    for (const workspaceId of pausedAfterDecline) workspaceIds.add(workspaceId)
    for (const workspaceId of runningTrials) workspaceIds.add(workspaceId)
    for (const workspaceId of pausedEnding) workspaceIds.add(workspaceId)
    for (const workspaceId of payingMilestones) workspaceIds.add(workspaceId)
    for (const workspaceId of lifetimeMilestones) workspaceIds.add(workspaceId)
    for (const workspaceId of subscribers) workspaceIds.add(workspaceId)
    for (const workspaceId of cancelRequested) workspaceIds.add(workspaceId)
    for (const workspaceId of expiringArchives.keys()) workspaceIds.add(workspaceId)
    for (const workspaceId of onboardedWorkspaceIds) workspaceIds.add(workspaceId)

    for (const workspaceId of idleAgents.keys()) workspaceIds.add(workspaceId)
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
        selectInBatches(allWorkspaceIds, batch => selectAll(supabase, 'agents', ['workspace_id', 'id', 'name', 'created_at'] as const, { workspace_id: batch, kind: 'coworker' }, { column: 'created_at' })).then(result => rowsOrThrow('agents', result)),
    ])

    const answersByWorkspace = new Map(onboardingRows.map(row => [row.workspace_id, row.answers]))
    const workspaces = new Map(workspaceRows.map(row => [row.id, { ...row, onboarding_answers: answersByWorkspace.get(row.id) ?? null } as WorkspaceRow]))
    const memberCounts = tally(allMembers, row => row.workspace_id)
    const agentCounts = tally(allAgents, row => row.workspace_id)
    // The oldest coworker of each workspace: the one the trial's emails speak of.
    const firstAgents = new Map<number, { id: string; name: string }>()
    for (const agent of allAgents) if (!firstAgents.has(agent.workspace_id)) firstAgents.set(agent.workspace_id, { id: agent.id, name: agent.name })
    const founders = foundersOf(allMembers)

    const lifetimeIds = [...workspaces.values()].filter(workspace => isLifetimePlan(workspace)).map(workspace => workspace.id)
    const [agentNames, templates, sent, lastSeen, calendar, redeemedAt, agency] = await Promise.all([
        loadAgentNames(supabase, [...new Set([...idleAgents.values()].flat().map(agent => agent.id))]),
        loadTemplatesIfNeeded(supabase, users, workspaces, agentCounts),
        loadSentIndex(supabase, [...userIds], allWorkspaceIds),
        loadLastSeen(supabase, [...userIds], now),
        loadCalendarFacts(supabase, [...userIds], allWorkspaceIds, now),
        loadRedeemedAt(supabase, lifetimeIds),
        loadAgencyFacts(supabase, [...userIds]),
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
            cardScreenShownAt: answers?.onboarding?.trialShownAt ? new Date(answers.onboarding.trialShownAt) : null,
            onboardingStep: workspace && !workspace.onboarded_at ? onboardingStep({ answers: (answers ?? {}) as ForemanAnswers, entitled: isSubscriptionEntitled(workspace.subscription_status), billing: BILLING_ENABLED }) : null,
            trialStartedAt: workspace?.trial_started_at ? new Date(workspace.trial_started_at) : null,
            trialEndsAt: workspace?.trial_ends_at ? new Date(workspace.trial_ends_at) : null,
            subscriptionEntitled: isMachineEntitled(workspace?.subscription_status),
            trialLapsed: !!workspace && isTrialLapsed(workspace.subscription_status, workspace.first_paid_at),
            trialPaymentFailed: workspace?.subscription_status === 'past_due',
            subscriptionPaid: isPaidSubscription(workspace?.subscription_status),
            firstPaidAt: workspace?.first_paid_at ? new Date(workspace.first_paid_at) : null,
            planInterval: planIntervalOf(workspace),
            lifetimeSince: redeemedAt.get(user.workspace_id) ?? null,
            agencySignal: isAgencySector(answers?.onboarding?.sector) || (agency.workspaceCounts.get(user.id) ?? 0) >= 2,
            inOrganization: agency.inOrganization.has(user.id),
            cancelRequestedAt: workspace?.subscription_cancel_at && workspace.subscription_cancel_requested_at ? new Date(workspace.subscription_cancel_requested_at) : null,
            // A lifetime plan never ends: a date there is the one its cancelled trial left before the code.
            subscriptionCancelAt: workspace?.subscription_cancel_at && !isLifetimePlan(workspace) ? new Date(workspace.subscription_cancel_at) : null,
            boxesArchivedAt: workspace?.boxes_archived_at ? new Date(workspace.boxes_archived_at) : null,
            paymentFailedAt: workspace?.payment_failed_at ? new Date(workspace.payment_failed_at) : null,
            pausedArchive: expiringArchives.get(user.workspace_id) ?? null,
            pauseStartsAt: workspace?.pause_starts_at ? new Date(workspace.pause_starts_at) : null,
            pauseEndsAt: workspace?.pause_ends_at ? new Date(workspace.pause_ends_at) : null,
            renewalReminderAt: workspace?.renewal_reminder_at && workspace.renewal_reminder_user_id === user.id ? new Date(workspace.renewal_reminder_at) : null,
            memberCount: memberCounts.get(user.workspace_id) ?? 1,
            agentCount: agentCounts.get(user.workspace_id) ?? 0,
            successfulRuns: runs.successesByWorkspace.get(user.workspace_id) ?? 0,
            idleAgents: idleAgents.get(user.workspace_id) ?? [],
            firstAgent: firstAgents.get(user.workspace_id) ?? null,
            activeDays: new Set([...(calendar.webDaysOf.get(`${user.id}:${user.workspace_id}`) ?? []), ...(lastSeen.appDaySets.get(user.id) ?? [])]),
            moreTimeClaimedAt: workspace?.trial_more_time_at ? new Date(workspace.trial_more_time_at) : null,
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
