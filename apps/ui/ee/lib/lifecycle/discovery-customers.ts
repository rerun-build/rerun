// The reads that find the paying customers the plan emails speak to (send-customers.ts builds them):
// a first payment or a lifetime redeem at one of the moments those emails go out, every subscriber
// on the one sweep a day that looks for a drop in use, the accounts a week and two into their
// signup, the cancellations of a few days. Each brings workspaces or people into discovery.ts, which
// reads them in full like any other candidate.
import type { SupabaseClient } from '@supabase/supabase-js'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { isPaidSubscription } from '@/ee/lib/billing/entitlement'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { isYearlyBasePriceId } from '@/ee/lib/billing/stripe'
import { selectAll, selectInBatches, selectMany } from '@/supabase/supabase-helpers'
import type { LifecycleSnapshot } from './decide'
import type { WorkspaceRow } from './discovery'
import {
    AGENCY_CANCELLED_AFTER_MS,
    AGENCY_WHITE_LABEL_AFTER_MS,
    LIFECYCLE_SEQUENCES,
    REFERRAL_INVITE_AFTER_MS,
    SWITCH_TO_YEARLY_AFTER_MS,
    TRUSTPILOT_AFTER_MS,
    USAGE_DROP_PAYING_FOR_MS,
    USAGE_REVIEW_MONTHS,
} from './sequences'
import { CANDIDATE_LIMIT, foundersOf, rowsOrThrow } from './store'
import { DAY_MS } from '@rerun/contracts'

type Client = SupabaseClient<Database>
type Window = { fromMs: number; toMs: number }

// The workspaces whose first payment falls inside one of these windows, each `[from, to)` ago: the
// moments of a customer's life the plan emails speak at.
async function findFirstPaidWithin(supabase: Client, now: Date, windows: readonly Window[]): Promise<Set<number>> {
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

// When the review is asked for, and the last moment it still is: past it only the catch-up does
// (ee/trigger/trustpilot-catch-up.ts).
const TRUSTPILOT_WINDOW: Window = { fromMs: TRUSTPILOT_AFTER_MS, toMs: TRUSTPILOT_AFTER_MS + LIFECYCLE_SEQUENCES.trustpilot_invite.maxAgeMs }

// Every lifetime deal redeemed inside this window, however many: a week can bring in more of them than
// CANDIDATE_LIMIT, and read oldest first the newest would hear a day or more late.
async function findAllRedeemedWithin(supabase: Client, now: Date, window: Window): Promise<Set<number>> {
    const data = rowsOrThrow('invitation_redemptions', await selectAll(
        supabase,
        'invitation_redemptions',
        ['workspace_id'] as const,
        { redeemed_at: { gte: new Date(now.getTime() - window.toMs).toISOString(), lte: new Date(now.getTime() - window.fromMs).toISOString() } },
        { column: 'redeemed_at', ascending: true },
    ))
    return new Set(data.map(row => row.workspace_id))
}

// The lifetime deals redeemed inside one of these windows, each `[from, to)` ago.
async function findRedeemedWithin(supabase: Client, now: Date, windows: readonly Window[]): Promise<Set<number>> {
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
export async function loadRedeemedAt(supabase: Client, workspaceIds: number[]): Promise<Map<number, Date>> {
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
async function findSignedUpWithin(supabase: Client, now: Date, windows: readonly Window[]): Promise<Set<string>> {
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

// How many workspaces each person started (the oldest member of each), and who belongs to an
// organization: the agency emails read both. Started, not joined: every account has its own default
// workspace, so anyone invited into another is a member of two.
export async function loadAgencyFacts(supabase: Client, userIds: string[]): Promise<{ workspaceCounts: Map<string, number>; inOrganization: Set<string> }> {
    const [memberships, organizations] = await Promise.all([
        selectInBatches(userIds, batch => selectWorkspaceMembers(supabase, ['workspace_id'] as const, { user_id: batch })).then(result => rowsOrThrow('workspace_members', result)),
        selectInBatches(userIds, batch => selectAll(supabase, 'organization_members', ['user_id'] as const, { user_id: batch }, { column: 'user_id' })).then(result => rowsOrThrow('organization_members', result)),
    ])
    const workspaceIds = [...new Set(memberships.map(row => row.workspace_id))]
    const members = rowsOrThrow('workspace_members', await selectInBatches(workspaceIds, batch => selectWorkspaceMembers(supabase, ['user_id', 'workspace_id', 'created_at'] as const, { workspace_id: batch })))
    const workspaceCounts = new Map<string, number>()
    for (const founder of foundersOf(members).values()) workspaceCounts.set(founder, (workspaceCounts.get(founder) ?? 0) + 1)
    return { workspaceCounts, inOrganization: new Set(organizations.map(row => row.user_id)) }
}

// How a workspace pays for its plan. A legacy yearly price reads as monthly here: the email that
// offers the yearly price asks Stripe again before it goes.
export function planIntervalOf(workspace: WorkspaceRow | undefined): LifecycleSnapshot['planInterval'] {
    if (!workspace) return null
    if (isLifetimePlan(workspace)) return 'lifetime'
    if (!isPaidSubscription(workspace.subscription_status)) return null
    return isYearlyBasePriceId(workspace.stripe_price_id) ? 'yearly' : 'monthly'
}

// Every customer the plan emails could reach on this sweep.
export async function findCustomerCandidates(supabase: Client, now: Date): Promise<{ workspaceIds: Set<number>; userIds: Set<string> }> {
    const [paying, lifetime, lifetimeToAsk, subscribers, signups, cancelling] = await Promise.all([
        findFirstPaidWithin(supabase, now, [
            { fromMs: SWITCH_TO_YEARLY_AFTER_MS, toMs: SWITCH_TO_YEARLY_AFTER_MS + LIFECYCLE_SEQUENCES.switch_to_yearly.maxAgeMs },
            { fromMs: REFERRAL_INVITE_AFTER_MS, toMs: REFERRAL_INVITE_AFTER_MS + LIFECYCLE_SEQUENCES.referral_invite.maxAgeMs },
            ...USAGE_REVIEW_WINDOWS,
            TRUSTPILOT_WINDOW,
        ]),
        findRedeemedWithin(supabase, now, USAGE_REVIEW_WINDOWS),
        findAllRedeemedWithin(supabase, now, TRUSTPILOT_WINDOW),
        findSubscribersOfAMonth(supabase, now),
        findSignedUpWithin(supabase, now, [
            { fromMs: AGENCY_WHITE_LABEL_AFTER_MS, toMs: AGENCY_WHITE_LABEL_AFTER_MS + LIFECYCLE_SEQUENCES.agency_white_label.maxAgeMs },
        ]),
        findCancelRequested(supabase, now),
    ])
    return { workspaceIds: new Set([...paying, ...lifetime, ...lifetimeToAsk, ...subscribers, ...cancelling]), userIds: signups }
}

// The paying customers past the window of `trustpilot_invite`, in no organization: who the catch-up
// considers.
export async function findTrustpilotBacklog(supabase: Client, now: Date): Promise<Set<number>> {
    const customers = rowsOrThrow('workspaces', await selectAll(supabase, 'workspaces', ['id', 'plan', 'first_paid_at'] as const, { subscription_status: 'active', organization_id: { isNull: true } }, { column: 'id' }))
    const redeemedAt = await loadRedeemedAt(supabase, customers.filter(isLifetimePlan).map(workspace => workspace.id))
    const closedBefore = now.getTime() - TRUSTPILOT_WINDOW.toMs
    return new Set(customers.flatMap(workspace => {
        const since = isLifetimePlan(workspace) ? redeemedAt.get(workspace.id)?.getTime() : workspace.first_paid_at && Date.parse(workspace.first_paid_at)
        return since && since < closedBefore ? [workspace.id] : []
    }))
}
