import 'server-only'
import { isMachineEntitled } from '@rerun/cloud/billing'
import { DEFAULT_CURRENCY, basePriceCents } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import type { AppsOverview, CoworkerAppSlug } from '@/lib/apps/types'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Whether a workspace may connect an account of an app at all, whatever the app costs.
export type AppAccess = { entitled: boolean; boxesArchived: boolean; app: { status: string } | null }

// Slack and Telegram come with every plan, white label and self-hosted included: a coworker only needs
// a workspace that runs.
export async function readCoworkerAppAccess(supabase: SupabaseClient<Database>, workspaceId: number, slug: CoworkerAppSlug): Promise<AppAccess> {
    const [{ data: workspace }, { data: app }] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', ['subscription_status', 'boxes_archived_at', 'asleep_at'] as const, { id: workspaceId }),
        selectMaybeSingle(supabase, 'workspace_apps', ['status'] as const, { workspace_id: workspaceId, app_slug: slug }),
    ])
    return { entitled: isMachineEntitled(workspace?.subscription_status), boxesArchived: !!workspace?.boxes_archived_at && !workspace.asleep_at, app: app ?? null }
}

// What an app costs a workspace and leaves it, without its accounts.
export type AppTerms = Omit<AppsOverview, 'slug' | 'name' | 'accountCount' | 'connections'>

// Slack and Telegram: as many coworkers as the workspace has, nothing billed.
export function freeTerms(access: AppAccess): AppTerms {
    return {
        stripeSlots: 0,
        heldSlots: 0,
        slotPriceCents: 0,
        planPriceCents: basePriceCents('monthly'),
        currency: DEFAULT_CURRENCY,
        interval: 'monthly',
        workspaceTrialing: false,
        subscribed: access.entitled,
        slotsCheckout: false,
        slotsCheckoutTrialDays: 0,
        lifetime: false,
        managed: false,
        slotsEndAt: null,
        resumes: null,
        paused: access.boxesArchived || access.app?.status === 'frozen',
        subscriberTrialEndsAt: null,
        allowance: 'free_slot',
        slotsInUse: 0,
        canRemoveSlot: false,
    }
}
