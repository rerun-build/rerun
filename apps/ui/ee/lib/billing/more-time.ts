// The offer of a trial's last day: three more days, for someone who came back at least three days
// out of the first four. Shown in the app, sent by WhatsApp (or by email when WhatsApp cannot carry
// it), and taken in one click from any of them. Once per workspace, under the ceiling every trial
// extension shares.
//
// No 'server-only': the lifecycle sweep and the WhatsApp sequence read it from Trigger.dev tasks.
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

export const MORE_TIME_DAYS = 3

const DAY_MS = 24 * 60 * 60_000
const FIRST_DAYS = 4
const ACTIVE_DAYS_NEEDED = 3

export type MoreTimeFacts = {
    trialing: boolean
    startedAt: Date | null
    endsAt: Date | null
    // A trial cancelled from the cancel flow is never offered more of it.
    cancelling: boolean
    // A trial without a card ends without a charge: more days of it are machine time nobody pays for.
    hasCard: boolean
    claimedAt: Date | null
    // The days, `YYYY-MM-DD` in UTC, the person had the web or the mobile app open.
    activeDays: ReadonlySet<string>
}

function utcDay(date: Date): number {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

// How many of the trial's first four days (its first day counting as one) the person came back on.
export function activeFirstDays(activeDays: ReadonlySet<string>, startedAt: Date): number {
    const first = utcDay(startedAt)
    let count = 0
    for (const day of activeDays) {
        const index = (Date.parse(`${day}T00:00:00.000Z`) - first) / DAY_MS
        if (index >= 0 && index < FIRST_DAYS) count += 1
    }
    return count
}

// When the offer opens: the trial's last day.
export function moreTimeOpensAt(endsAt: Date): Date {
    return new Date(endsAt.getTime() - DAY_MS)
}

export function isMoreTimeOffered(facts: MoreTimeFacts, now: Date): boolean {
    const { startedAt, endsAt } = facts
    if (!facts.trialing || facts.cancelling || !facts.hasCard || facts.claimedAt || !startedAt || !endsAt) return false
    if (now >= endsAt || now < moreTimeOpensAt(endsAt)) return false
    if (grantableTrialDays({ startedAt, endsAt }, MORE_TIME_DAYS) < MORE_TIME_DAYS) return false
    return activeFirstDays(facts.activeDays, startedAt) >= ACTIVE_DAYS_NEEDED
}

const WORKSPACE_COLUMNS = ['subscription_status', 'trial_started_at', 'trial_ends_at', 'subscription_cancel_at', 'trial_more_time_at'] as const

// The facts for one person on one workspace: the web days on that workspace and the mobile app's days.
export async function loadMoreTimeFacts(supabase: SupabaseClient<Database>, workspaceId: number, userId: string): Promise<MoreTimeFacts | null> {
    const { data: workspace, error } = await selectMaybeSingle(supabase, 'workspaces', WORKSPACE_COLUMNS, { id: workspaceId })
    if (error) throw new Error(error.message)
    if (!workspace?.trial_started_at) return null
    const since = workspace.trial_started_at.slice(0, 10)
    const [card, webDays, appDays] = await Promise.all([
        selectMaybeSingle(supabase, 'workspace_getting_started', ['item'] as const, { workspace_id: workspaceId, item: 'payment_method' }),
        selectMany(supabase, 'user_active_days', ['day'] as const, { user_id: userId, workspace_id: workspaceId, day: { gte: since } }),
        selectMany(supabase, 'app_build_days', ['day'] as const, { user_id: userId, day: { gte: since } }),
    ])
    for (const result of [card, webDays, appDays]) if (result.error) throw new Error(result.error.message)
    return {
        trialing: workspace.subscription_status === 'trialing',
        startedAt: new Date(workspace.trial_started_at),
        endsAt: workspace.trial_ends_at ? new Date(workspace.trial_ends_at) : null,
        cancelling: !!workspace.subscription_cancel_at,
        hasCard: !!card.data,
        claimedAt: workspace.trial_more_time_at ? new Date(workspace.trial_more_time_at) : null,
        activeDays: new Set([...(webDays.data ?? []), ...(appDays.data ?? [])].map(row => row.day)),
    }
}
