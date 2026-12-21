import 'server-only'

import { captureServer, deterministicUuid } from '@rerun/analytics/server'

import type { Database } from '@/app/api/database.types'
import { resolveWorkspaceOwner } from '@/app/api/_services/workspace-owner.service'
import { loadMoreTimeFacts, MORE_TIME_DAYS, moreTimeTier, type MoreTimeTier } from '@/ee/lib/billing/more-time'
import { stripe } from '@/ee/lib/billing/stripe'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { isStoreProvider } from '@rerun/contracts'
import { extendTrial } from './plan-change'
import { subscriptionHasPaymentMethod } from './subscription'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

export type MoreTimeOffer = { offered: false } | { offered: true; days: number; endsAt: string; tier: MoreTimeTier }

// The offer as this person would see it now. Only the trial's owner is offered it: the days it
// counts are theirs. A store's trial is never offered it: its length is the store's.
export async function readMoreTimeOffer(workspaceId: number, userId: string, now = new Date()): Promise<MoreTimeOffer> {
    const owner = await resolveWorkspaceOwner(workspaceId)
    if (owner?.userId !== userId) return { offered: false }
    const supabase = createServiceRoleClient()
    const { data: billed } = await selectMaybeSingle(supabase, 'workspaces', ['billing_provider'] as const, { id: workspaceId })
    if (isStoreProvider(billed?.billing_provider)) return { offered: false }
    const facts = await loadMoreTimeFacts(supabase, workspaceId, userId)
    const tier = facts?.endsAt ? moreTimeTier(facts, now) : null
    if (!facts?.endsAt || !tier) return { offered: false }
    return { offered: true, days: MORE_TIME_DAYS, endsAt: facts.endsAt.toISOString(), tier }
}

export async function moreTimeClaimed(workspaceId: number): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'workspaces', ['trial_more_time_at'] as const, { id: workspaceId })
    return !!data?.trial_more_time_at
}

/**
 * Adds the three days. The stamp on the workspace is the claim, taken before Stripe is called and
 * given back when the extension does not go through, so two clicks (the app and the WhatsApp link)
 * add them once. Stripe's idempotency key covers a retry of the same call. The card is checked on
 * Stripe itself: the getting-started row the offer was shown on can lag behind a card removed since.
 */
export async function claimMoreTime(workspaceId: number, userId: string, now = new Date()): Promise<{ endsAt: string }> {
    const offer = await readMoreTimeOffer(workspaceId, userId, now)
    if (!offer.offered) throw new AppError('offerUnavailable')

    const supabase = createServiceRoleClient()
    const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['stripe_subscription_id'] as const, { id: workspaceId })
    const subscriptionId = workspace?.stripe_subscription_id
    if (!subscriptionId) throw new AppError('offerUnavailable')
    if (!(await subscriptionHasPaymentMethod(await stripe.subscriptions.retrieve(subscriptionId)))) throw new AppError('offerUnavailable')

    const { data: claimed, error } = await supabase.from('workspaces').update<WorkspaceUpdate>({ trial_more_time_at: now.toISOString() }).eq('id', workspaceId).is('trial_more_time_at', null).select('id')
    if (error) throw new Error(error.message)
    if (!claimed?.length) throw new AppError('offerUnavailable')

    const release = () => supabase.from('workspaces').update<WorkspaceUpdate>({ trial_more_time_at: null }).eq('id', workspaceId)
    try {
        if (!(await extendTrial(workspaceId, subscriptionId, MORE_TIME_DAYS, `trial-more-time-ws-${workspaceId}`))) {
            await release()
            throw new AppError('offerUnavailable')
        }
    } catch (err) {
        if (!(err instanceof AppError)) await release()
        throw err
    }

    const owner = await resolveWorkspaceOwner(workspaceId)
    if (owner) {
        await captureServer(owner.email, 'trial_extended', { days: MORE_TIME_DAYS, source: 'more_time' }, { uuid: deterministicUuid(`trial_extended:more_time:${workspaceId}`), workspaceId }).catch(err => console.error('[more time] capture failed', err))
    }
    return { endsAt: new Date(new Date(offer.endsAt).getTime() + MORE_TIME_DAYS * 24 * 60 * 60_000).toISOString() }
}
