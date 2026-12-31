import type { Database } from '@/app/api/database.types'
import { BASE_PLAN_SLUG, baseLimitsToColumns, currencyOf } from '@/ee/lib/billing/plans'
import { maxLimit, mergeHeldLimits } from '@/ee/lib/billing/held-limits'
import { storeOptionTotals, withStoreOptions } from '@/ee/lib/billing/store/options'
import { replacedInAnotherCurrency, trialStartOf } from '@/ee/lib/billing/currency-change'
import { isMachineEntitled } from '@/ee/lib/billing/entitlement'
import { PAUSE_STARTS_AT_METADATA_KEY } from '@/ee/lib/billing/cancel-flow'
import { isTemplateSubscription, stripeTimestampIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { isLifetimeAddonsSubscription } from '@/ee/lib/billing/lifetime-addons'
import { machineColumns } from '@/ee/lib/billing/plan-items'
import { isSameSubscription, isStoreBilled, shouldAdoptSubscription } from '@/ee/lib/billing/ownership'
import { hasPeriodAdvanced, rerunPeriodUpdate } from '@/ee/lib/billing/period'
import { basePriceId, isBasePriceId, quantitiesFromItems, stripe, subscriptionOfInvoice } from '@/ee/lib/billing/stripe'
import { TRIAL_ACTIVE_AGENTS, TRIAL_DAYS } from '@rerun/contracts'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { reconcileAgentActivation, wakePlanLimitedAgents } from '@/app/api/_services/agent-activation.service'
import { syncWorkspaceAppSlots } from '@/lib/apps/slots-sync'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { requestAgentActivationSync } from '@/trigger/sync-agent-activation'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { sendPaymentFailedNotice } from '@/ee/lib/lifecycle/payment-failed-notice'
import { sendTrialStartedReceipt } from '@/ee/lib/lifecycle/trial-receipt'
import { reportSubscriptionCancelled, reportSubscriptionTransition, reportTrialConverted, reportTrialPaymentFailed } from '../billing-analytics.service'
import { applyMachineSize, requestBoxRestore } from '@rerun/cloud/engines'
import type Stripe from 'stripe'

type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

// Webhook side: no auth session, every call is keyed off the Stripe event.

export async function findWorkspaceId(subscription: Stripe.Subscription): Promise<number | null> {
    const fromMeta = subscription.metadata?.workspace_id
    if (fromMeta && !Number.isNaN(Number(fromMeta))) return Number(fromMeta)

    const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
    const supabase = createServiceRoleClient()
    const { data, error } = await selectMaybeSingle(supabase, 'workspaces', ['id'] as const, { stripe_customer_id: customerId })
    if (error) throw new Error(`[billing] could not find the workspace of ${subscription.id}: ${error.message}`)
    return data?.id ?? null
}

// Is this the subscription the workspace is billed on? A customer can carry several plan
// subscriptions — a renewal that failed keeps retrying for days while the user re-subscribes — and
// all of them resolve to the same workspace here. Only the one it holds may move its status, or a
// dead sibling's retries flip a paid workspace to past_due, and its cancellation switches the
// agents off. A read that fails throws, so Stripe retries the event rather than it being acknowledged
// as someone else's subscription.
async function ownsWorkspacePlan(workspaceId: number, subscription: Stripe.Subscription): Promise<boolean> {
    const supabase = createServiceRoleClient()
    const { data, error } = await selectMaybeSingle(supabase, 'workspaces', ['stripe_subscription_id', 'organization_id', 'billing_provider', 'subscription_status'] as const, { id: workspaceId })
    if (error) throw new Error(`[billing] could not read the plan of workspace ${workspaceId}: ${error.message}`)
    // Left over from before its organization took it on: whatever becomes of it, the workspace stays.
    if (isManagedWorkspace(data)) return false
    // Left over from before the mobile app's store took the plan on: the store moves its status now.
    if (isStoreBilled(data)) {
        console.warn(`[billing] ignoring ${subscription.id} for workspace ${workspaceId}, billed by ${data?.billing_provider}`)
        return false
    }
    const owns = isSameSubscription(data?.stripe_subscription_id, subscription.id)
    if (!owns) console.warn(`[billing] ignoring ${subscription.id} for workspace ${workspaceId}, which is billed on ${data?.stripe_subscription_id}`)
    return owns
}

// Checkout hands the collected card to the subscription it just created, and leaves the customer
// itself without a default. Anything else billed on that customer, a template sold as a monthly
// subscription first of all, then has no card to fall back on. So the plan checkout's card becomes
// the customer's default. Best effort: a failure here must not 500 the webhook into a retry loop.
export async function adoptCheckoutPaymentMethodAsDefault(session: Stripe.Checkout.Session, subscription: Stripe.Subscription): Promise<void> {
    try {
        const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
        const paymentMethodId = await checkoutPaymentMethodId(session, subscription)
        if (!customerId || !paymentMethodId) return

        await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: paymentMethodId } })
    } catch (err) {
        console.error('[billing] could not adopt the checkout card as the customer default', err)
    }
}

// The card the session's SetupIntent just collected comes first: on a past-due subscription the
// subscription's own default is the card that was declined, and paying with it again only gets
// `previously_declined_do_not_retry`. The subscription's default is the fallback for a session that
// collected nothing (a subscription checkout without trial) and for `customer.subscription.created`,
// which carries no session; a null answer there simply means "ask again on the checkout event".
export async function checkoutPaymentMethodId(session: Stripe.Checkout.Session | undefined, subscription: Stripe.Subscription): Promise<string | null> {
    if (session?.setup_intent) {
        const setupIntentId = typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent.id
        const setupIntent = await stripe.setupIntents.retrieve(setupIntentId)
        if (setupIntent.payment_method) return typeof setupIntent.payment_method === 'string' ? setupIntent.payment_method : setupIntent.payment_method.id
    }

    const fromSubscription = subscription.default_payment_method
    if (!fromSubscription) return null
    return typeof fromSubscription === 'string' ? fromSubscription : fromSubscription.id
}

// The pause of the cancel flow, as the claim wrote it: its start in the metadata, its end in
// `resumes_at`. Always written, so a pause lifted from Billing or by Stripe itself clears both.
function pauseColumns(subscription: Stripe.Subscription): Pick<WorkspaceUpdate, 'pause_starts_at' | 'pause_ends_at'> {
    const pause = subscription.pause_collection
    if (!pause) return { pause_starts_at: null, pause_ends_at: null }
    return { pause_starts_at: subscription.metadata?.[PAUSE_STARTS_AT_METADATA_KEY] || null, pause_ends_at: stripeTimestampIso(pause.resumes_at) }
}

// Sync a Stripe subscription onto its workspace: derived limits + subscription state.
// Called by the webhook on create/update/checkout-completed.
//
// The limit columns are derived from the subscription's item quantities (base + add-ons).
// Mid-period the merge takes the max of the existing columns and the derived limits: an
// increase (billed immediately) lands instantly, while a decrease (no proration) is held —
// the user keeps what they paid for until the period advances, at which point the derived
// limits are written exactly and any pending downgrade lands.
//
// A workspace's Stripe customer also carries its template subscriptions, and findWorkspaceId falls
// back to `stripe_customer_id`, so anything that is not a plan has to bail before the update: this
// snapshot is the workspace's own billing state and a marketplace purchase has no business in it.
//
// `adopt` says whether this subscription may become the workspace's plan subscription when it is
// not already. True for a deliberate purchase (Checkout completed, subscription created); false for
// the lifecycle events of a subscription that merely shares the customer, which must never rewrite
// the snapshot of the one being billed.
export async function applySubscriptionToWorkspace(subscription: Stripe.Subscription, { adopt = true, statusBeforeEvent }: { adopt?: boolean; statusBeforeEvent?: string } = {}): Promise<void> {
    if (isTemplateSubscription(subscription) || isLifetimeAddonsSubscription(subscription)) return

    const workspaceId = await findWorkspaceId(subscription)
    if (!workspaceId) return

    const { hasBase, quantities } = quantitiesFromItems(subscription.items?.data ?? [])
    // Belt and braces with the guard above: a subscription without the base plan item cannot be
    // allowed to rewrite the limit columns just because its metadata was empty.
    if (!hasBase) return

    const supabase = createServiceRoleClient()
    const newPeriodEnd = subscriptionPeriodEndIso(subscription)

    const { data: existing } = await selectMaybeSingle(
        supabase,
        'workspaces',
        ['current_period_end', 'subscription_status', 'stripe_subscription_id', 'max_agents', 'max_seats', 'rerun_budget_micros', 'machine_size', 'storage_packs', 'organization_id', 'billing_provider'] as const,
        { id: workspaceId },
    )
    // Its organization pays for it: a subscription left over never writes a plan back over it.
    if (isManagedWorkspace(existing)) return
    // The mobile app's store bills its plan: Stripe only gets it back once that subscription is over.
    if (isStoreBilled(existing)) {
        console.warn(`[billing] ignoring ${subscription.id} for workspace ${workspaceId}, billed by ${existing?.billing_provider}`)
        return
    }

    if (!adopt && !shouldAdoptSubscription({ id: existing?.stripe_subscription_id, status: existing?.subscription_status }, subscription.id)) {
        console.warn(`[billing] ignoring ${subscription.id} for workspace ${workspaceId}, which is billed on ${existing?.stripe_subscription_id}`)
        return
    }

    const derived = baseLimitsToColumns()
    const advanced = hasPeriodAdvanced(existing?.current_period_end, newPeriodEnd)
    const limits = advanced || !existing ? derived : mergeHeldLimits(existing, derived)

    const trialEndsAt = stripeTimestampIso(subscription.trial_end)
    const trialStartedAt = stripeTimestampIso(trialStartOf(subscription))
    // A machine or storage bought in the mobile app's store is the store's to take back, not Stripe's.
    const storeOptions = await storeOptionTotals(supabase, workspaceId, new Date())
    const update: WorkspaceUpdate = {
        billing_provider: 'stripe',
        stripe_subscription_id: subscription.id,
        stripe_price_id: subscription.items.data.find(item => isBasePriceId(item.price?.id))?.price.id ?? basePriceId(),
        subscription_status: subscription.status,
        billing_currency: currencyOf(subscription.currency),
        // Stripe sends this and `invoice.payment_failed` in no set order: whichever lands first dates
        // the decline, so the teardown never reads a past_due without a date, or with an old one.
        ...(subscription.status === 'past_due' && existing?.subscription_status !== 'past_due' ? { payment_failed_at: new Date().toISOString() } : {}),
        current_period_end: newPeriodEnd,
        // Always written, never spread conditionally: a cancellation withdrawn from the portal has
        // to clear this back to null, and it is the only signal the reminder ladder counts down
        // from. Stripe fills `cancel_at` when `cancel_at_period_end` is set, but not in every API
        // version, so the period end is the fallback.
        subscription_cancel_at: subscription.cancel_at ? stripeTimestampIso(subscription.cancel_at) : subscription.cancel_at_period_end ? newPeriodEnd : null,
        // When that end was asked for: Stripe's `canceled_at` is the latest request for a subscription
        // set to end. Cleared with it.
        subscription_cancel_requested_at: subscription.cancel_at || subscription.cancel_at_period_end ? stripeTimestampIso(subscription.canceled_at) : null,
        ...pauseColumns(subscription),
        // Never cleared once set: non-null marks the workspace's one free trial as spent, which is
        // what gates the trial in createCheckoutSession.
        ...(trialEndsAt ? { trial_ends_at: trialEndsAt } : {}),
        // Stripe keeps trial_start where it was when extendTrial pushes trial_end back: the WhatsApp
        // trial sequence counts its days from here, never from trial_ends_at.
        ...(trialStartedAt ? { trial_started_at: trialStartedAt } : {}),
        plan: BASE_PLAN_SLUG,
        ...limits,
        ...withStoreOptions(machineColumns(subscription.items.data, existing, { held: !advanced }), quantities.storage_pack, storeOptions),
        // Spread, never Object.assign: assigning after the literal is what let these two columns
        // through unchecked, and one of them is the workspace's credit.
        ...rerunPeriodUpdate(advanced, subscription.status, new Date().toISOString()),
    }

    // A trial adds no monthly credit: it runs on the signup top-up. The budget is held where it was,
    // after the merge, otherwise the max would hand out the full plan budget. The derived budget
    // arrives on conversion, when this runs again with an entitled `active` status. Credit bought
    // once is not in this column, so holding it swallows none.
    if (subscription.status === 'trialing') update.rerun_budget_micros = existing?.rerun_budget_micros ?? 0

    // A trial runs TRIAL_ACTIVE_AGENTS, not the plan's count, and the column is what the gate reads.
    // Held past an advanced period too: extendTrial moves the period end, and a trial raised by hand
    // in the admin must keep its number until conversion writes the plan's.
    if (subscription.status === 'trialing') update.max_agents = maxLimit(existing?.max_agents ?? TRIAL_ACTIVE_AGENTS, TRIAL_ACTIVE_AGENTS)

    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>(update).eq('id', workspaceId)
    if (error) throw error

    // Before the steps that can fail: a delivery Stripe sends again reads the status this one just
    // wrote, and would find no transition left to report.
    await reportSubscriptionTransition(subscription, workspaceId, existing?.subscription_status ?? null)

    await syncWorkspaceAppSlots(supabase, workspaceId, quantities, { periodAdvanced: advanced })
    await applyMachineSize(workspaceId)

    // The held-limits merge means max_agents only ever falls when the period advances, so this is
    // exactly where a downgrade lands: whatever no longer fits is switched off, never deleted.
    await requestAgentActivationSync(await reconcileAgentActivation(workspaceId))

    // The other way round: a trial turning into a plan lifts its cap on active coworkers, and the
    // ones the cap had switched off come back on with it rather than waiting for a click each. The
    // status the event itself left behind counts too: a delivery that failed after the workspace
    // write is sent again with the row already `active`.
    const wasTrialing = existing?.subscription_status === 'trialing' || statusBeforeEvent === 'trialing'
    if (wasTrialing && subscription.status === 'active') {
        const { woken } = await wakePlanLimitedAgents(workspaceId)
        await requestAgentActivationSync(woken, { switchOn: true })
    }

    // Only the cardless trial is cancelled for a missing card: a Checkout trial always has one.
    if (subscription.status === 'trialing' && trialEndsAt) await sendTrialStartedReceipt(supabase, workspaceId, trialEndsAt, TRIAL_DAYS, subscription.trial_settings?.end_behavior?.missing_payment_method !== 'cancel')

    // Somebody who comes back should find their Box on, not wait for the next hourly sweep. A
    // no-op unless the teardown had powered it off.
    if (isMachineEntitled(subscription.status)) await requestBoxRestore(workspaceId)
}

// The workspace a real charge for its own plan was taken from, or null for anything else: a `$0`
// trial invoice, a template, the slots of a lifetime workspace, a dead sibling subscription.
export async function paidPlanInvoiceWorkspace(invoice: Stripe.Invoice): Promise<{ workspaceId: number; subscription: Stripe.Subscription } | null> {
    if (!invoice.amount_paid || invoice.amount_paid <= 0) return null

    const subscription = await subscriptionOfInvoice(invoice)
    if (!subscription || isTemplateSubscription(subscription) || isLifetimeAddonsSubscription(subscription)) return null

    const workspaceId = await findWorkspaceId(subscription)
    if (!workspaceId) return null
    if (!(await ownsWorkspacePlan(workspaceId, subscription))) return null
    return { workspaceId, subscription }
}

/**
 * Stamps the moment a workspace first paid for its plan. This is the hard guardrail behind the
 * teardown: a workspace with `first_paid_at` set never has its Box deleted automatically, only
 * powered off. Only a real charge counts -- a `$0` invoice is the trial's own, and an `active`
 * status proves nothing on its own (a full-discount coupon reaches it without a payment).
 */
export async function stampFirstPlanPayment(invoice: Stripe.Invoice): Promise<void> {
    const paid = await paidPlanInvoiceWorkspace(invoice)
    if (!paid) return
    const { workspaceId, subscription } = paid

    const supabase = createServiceRoleClient()
    const { data: existing, error: readError } = await selectMaybeSingle(supabase, 'workspaces', ['first_paid_at'] as const, { id: workspaceId })
    if (readError) throw readError
    if (existing?.first_paid_at) return

    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>({ first_paid_at: new Date().toISOString() }).eq('id', workspaceId)
    if (error) throw error

    await reportTrialConverted(subscription, workspaceId)
}

// Mark a workspace's subscription as canceled. Plan/limits are kept and nothing is deleted; what
// ends is the right to run, so every agent is switched off. Re-subscribing gives the slots back and
// the user picks which agents fill them.
export async function markSubscriptionCanceled(subscription: Stripe.Subscription): Promise<void> {
    if (isTemplateSubscription(subscription) || isLifetimeAddonsSubscription(subscription)) return
    const workspaceId = await findWorkspaceId(subscription)
    if (!workspaceId) return
    if (await replacedInAnotherCurrency(subscription, () => ownsWorkspacePlan(workspaceId, subscription))) return
    if (!(await ownsWorkspacePlan(workspaceId, subscription))) return
    const supabase = createServiceRoleClient()
    // A pause ends with the plan: the board would otherwise keep saying it comes back on its own.
    const { error } = await supabase.from('workspaces').update<WorkspaceUpdate>({ subscription_status: 'canceled', pause_starts_at: null, pause_ends_at: null }).eq('id', workspaceId)
    if (error) throw error
    await requestAgentActivationSync(await reconcileAgentActivation(workspaceId))
    await reportSubscriptionCancelled(subscription, workspaceId)
}

// The invoice of a change held by `updateWithPayment` while the bank asks for 3-D Secure: Stripe
// sends `invoice.payment_failed` for it, yet the subscription is untouched and nothing is owed.
function awaitsPendingUpdatePayment(subscription: Stripe.Subscription, invoice: Stripe.Invoice): boolean {
    if (!subscription.pending_update) return false
    const latestInvoiceId = typeof subscription.latest_invoice === 'string' ? subscription.latest_invoice : subscription.latest_invoice?.id
    return !!invoice.id && latestInvoiceId === invoice.id
}

// Flag a workspace as past_due after a failed invoice payment. The subscription is kept, so Stripe's
// retries or a new card bring it back at the same price, and so is the machine for a few more days:
// the teardown counts from `payment_failed_at` (paymentFailedPauseAt), also dated by
// applySubscriptionToWorkspace when its event comes first. The owner is told here, on the first
// decline heard of: the first attempt, or a retry whose earlier attempts never reached us. A retry
// neither restarts the countdown nor writes it again, unless the workspace was not past_due yet or
// has no date: without one, the teardown would have none to wait on.
export async function markSubscriptionPastDue(subscription: Stripe.Subscription, invoice: Stripe.Invoice): Promise<void> {
    if (isTemplateSubscription(subscription) || isLifetimeAddonsSubscription(subscription)) return
    if (awaitsPendingUpdatePayment(subscription, invoice)) return
    const workspaceId = await findWorkspaceId(subscription)
    if (!workspaceId) return
    if (!(await ownsWorkspacePlan(workspaceId, subscription))) return
    const supabase = createServiceRoleClient()
    const { data: existing, error: readError } = await selectMaybeSingle(supabase, 'workspaces', ['subscription_status', 'first_paid_at', 'payment_failed_at'] as const, { id: workspaceId })
    if (readError) throw readError
    const firstAttempt = invoice.attempt_count <= 1
    const startsCountdown = firstAttempt || existing?.subscription_status !== 'past_due' || !existing?.payment_failed_at
    const { error } = await supabase
        .from('workspaces')
        .update<WorkspaceUpdate>({ subscription_status: 'past_due', ...(startsCountdown ? { payment_failed_at: new Date().toISOString() } : {}) })
        .eq('id', workspaceId)
    if (error) throw error
    if (existing?.subscription_status === 'trialing') await reportTrialPaymentFailed(subscription, workspaceId, invoice)
    if (firstAttempt || existing?.subscription_status !== 'past_due') {
        await sendPaymentFailedNotice(supabase, workspaceId, {
            id: invoice.id ?? null,
            amountDueCents: invoice.amount_due,
            currency: invoice.currency,
            hostedUrl: invoice.hosted_invoice_url ?? null,
            firstCharge: !existing?.first_paid_at,
        })
    }
}
