import 'server-only'

import type { Database } from '@/app/api/database.types'
import { reconcileAgentActivation, wakePlanLimitedAgents } from '@/app/api/_services/agent-activation.service'
import { markPaymentMethodAdded } from '@/app/api/_services/getting-started.service'
import { isMachineEntitled } from '@/ee/lib/billing/entitlement'
import { hasPeriodAdvanced } from '@/ee/lib/billing/period'
import { PLAN_CURRENCY, ZERO_QUANTITIES } from '@/ee/lib/billing/plans'
import { isStaleReading, storeWorkspaceUpdate, type StoreSubscriptionState } from '@/ee/lib/billing/store/subscription-state'
import { sendPaymentFailedNotice } from '@/ee/lib/lifecycle/payment-failed-notice'
import { sendTrialStartedReceipt } from '@/ee/lib/lifecycle/trial-receipt'
import { syncWorkspaceAppSlots } from '@/lib/apps/slots-sync'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { requestAgentActivationSync } from '@/trigger/sync-agent-activation'
import { applyMachineSize, requestBoxRestore } from '@rerun/cloud/engines'
import { STORE_TRIAL_DAYS } from '@rerun/contracts'
import { reportStoreSubscriptionTransition } from '../billing-analytics.service'
import { storePlanMachineColumns } from './effects'
import { StoreSubscriptionTakenError } from './errors'
import { planConflict, planUnavailable, releaseLapsedPlan, workspaceOfPlan, type StoreWorkspace } from './workspace'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

// Writes a reading of the plan onto its workspace, then everything applySubscriptionToWorkspace does
// after its own write for a Stripe subscription: the analytics, the app accounts, the machine, the
// coworkers switched on or off to fit, the trial's capped ones woken by a conversion, the receipt of a
// trial, the box restored for somebody who comes back.
//
// Returns the status the workspace is left with: a stale reading writes nothing and leaves it as it was.
export async function applyStorePlanState(workspace: StoreWorkspace, state: StoreSubscriptionState, now: Date): Promise<string | null> {
    // A plan ends before its period only when the store took it back (a refund, a revocation).
    const revoked = workspace.subscription_status === 'canceled' && !!workspace.current_period_end && Date.parse(workspace.current_period_end) > now.getTime()
    if (isStaleReading({ subscriptionId: workspace.store_subscription_id, periodEnd: workspace.current_period_end, revoked }, state)) return workspace.subscription_status
    const supabase = createServiceRoleClient()
    if (workspace.store_subscription_id !== state.subscriptionId) await releaseLapsedPlan(state.subscriptionId, workspace.id)
    const runs = isMachineEntitled(state.status)
    const update: WorkspaceUpdate = { ...storeWorkspaceUpdate(workspace, state, now), ...(runs ? await storePlanMachineColumns(workspace.id, now) : {}) }
    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>(update).eq('id', workspace.id)
    if (error?.code === '23505') throw new StoreSubscriptionTakenError(error.message)
    if (error) throw error

    // Before the steps that can fail: a reading sent again finds the status this one just wrote.
    await reportStoreSubscriptionTransition(state, workspace.id, workspace.subscription_status, !!workspace.first_paid_at)

    if (runs) {
        // No Stripe subscription bills this plan: the accounts are the store's alone.
        await syncWorkspaceAppSlots(supabase, workspace.id, ZERO_QUANTITIES, { periodAdvanced: hasPeriodAdvanced(workspace.current_period_end, state.periodEnd) })
        await applyMachineSize(workspace.id)
    }
    // The store's declined renewal: its admins are told where to pay again, once per failure.
    if (state.status === 'past_due' && workspace.subscription_status !== 'past_due') {
        await sendPaymentFailedNotice(supabase, workspace.id, { id: null, amountDueCents: 0, currency: PLAN_CURRENCY, hostedUrl: null, firstCharge: !workspace.first_paid_at })
    }
    await requestAgentActivationSync(await reconcileAgentActivation(workspace.id))
    if (workspace.subscription_status === 'trialing' && state.status === 'active') {
        const { woken } = await wakePlanLimitedAgents(workspace.id)
        await requestAgentActivationSync(woken, { switchOn: true })
    }
    // The store charges the account it was bought with at the end of the free days, like a card.
    if (state.status === 'trialing' && state.trialEndsAt) await sendTrialStartedReceipt(supabase, workspace.id, state.trialEndsAt, STORE_TRIAL_DAYS, true)
    if (runs) {
        await markPaymentMethodAdded(workspace.id)
        await requestBoxRestore(workspace.id)
    }
    return state.status
}

export type StoreApplyOutcome = 'applied' | 'unknown' | 'conflict'

// The store's notification or the sweep's reading of the plan, keyed off the subscription alone: no
// session. A subscription no workspace of this hub holds is answered without a write, which is what a
// hub sees of the other environment's purchases (Google sends prod and staging the same notifications).
export async function applyStorePlan(state: StoreSubscriptionState, now = new Date()): Promise<StoreApplyOutcome> {
    const workspace = await workspaceOfPlan(state)
    if (!workspace) return 'unknown'
    if (planUnavailable(workspace) || planConflict(workspace, state.provider, state)) {
        // A paid period the store bills beside the plan in force is a customer charged twice: louder.
        const log = state.paid ? console.error : console.warn
        log(`[store billing] ${state.provider} plan ${state.subscriptionId} ignored on workspace ${workspace.id}, billed by ${workspace.billing_provider}`)
        return 'conflict'
    }
    try {
        await applyStorePlanState(workspace, state, now)
    } catch (err) {
        if (err instanceof StoreSubscriptionTakenError) return 'conflict'
        throw err
    }
    return 'applied'
}
