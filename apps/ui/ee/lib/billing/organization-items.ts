import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type Stripe from 'stripe'

import { formatAmount } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { withPaidTime } from '@/ee/lib/billing/currency-change'
import { stripe } from '@/ee/lib/billing/stripe'
import { MACHINE_ITEM_KIND, PRO_APP_ITEM_KIND } from '@/ee/lib/billing/white-label'
import { WORKSPACE_TRIAL_SLOT_CAP } from '@/lib/apps/slots'
import { chargeRefusalOf } from '@/lib/charge-refusal'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// What an organization adds to its white label subscription on top of its workspaces: the Pro app
// accounts it gives them (organization-pro-apps.service) and the larger machines it runs them on
// (organization-machines.service). One item per price, whose quantity is counted over the workspaces
// that run. An organization billed by hand has no subscription here: its team invoices the rest.

type Client = SupabaseClient<Database>

// The item one price should carry: `matches` finds it among the subscription's items, under any of the
// ids the price was configured with.
export type WantedItem = { price: () => string; kind: string; quantity: number; matches: (item: Stripe.SubscriptionItem) => boolean }

export async function organizationSubscription(supabase: Client, organizationId: string): Promise<Stripe.Subscription | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['billing', 'stripe_subscription_id'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    if (data?.billing !== 'stripe') return null
    if (!data.stripe_subscription_id) throw new AppError('organizationPlanNotStarted')
    return stripe.subscriptions.retrieve(data.stripe_subscription_id)
}

// A raise waiting on the bank, or a card that failed: the next change waits for it to settle. A trial
// takes add-ons too, through `setOrganizationAddOns`.
export function assertSubscriptionEditable(subscription: Stripe.Subscription): void {
    if (!['active', 'trialing'].includes(subscription.status) || subscription.pending_update) throw new AppError('organizationSubscriptionNotActive')
}

export type RunningWorkspace = Pick<Database['public']['Tables']['workspaces']['Row'], 'id' | 'machine_size'>

// The workspaces it pays add-ons for: the archived and deleted ones hold no machine to use them.
export async function runningWorkspaces(supabase: Client, organizationId: string): Promise<RunningWorkspace[]> {
    const { data, error } = await selectMany(supabase, 'workspaces', ['id', 'machine_size'] as const, { organization_id: organizationId, organization_archived_at: { isNull: true } })
    if (error) throw new Error(error.message)
    return data ?? []
}

function itemChange(subscription: Stripe.Subscription, wanted: WantedItem): Stripe.SubscriptionUpdateParams.Item {
    const item = subscription.items.data.find(wanted.matches)
    if (!item) return { price: wanted.price(), quantity: wanted.quantity, metadata: { kind: wanted.kind } }
    return wanted.quantity === 0 ? { id: item.id, deleted: true } : { id: item.id, quantity: wanted.quantity }
}

// An add-on has no screen where the bank's confirmation could be given: another card is the way out.
function addOnRefusal(err: unknown): AppError | null {
    const refusal = chargeRefusalOf(err)
    return refusal && new AppError(refusal === 'needsConfirmation' ? 'organizationAddOnConfirm' : 'chargeRefused')
}

type ItemsCharge = { charge: boolean; prorate?: boolean; onNextInvoice?: boolean; idempotencyKey?: string }

// Every item brought to its quantity. `charge`: a raise is billed now, prorated, and refused rather than
// left unpaid when the card declines, like a slot bought from a plan; otherwise the change lands on the
// next invoice. A cut is never credited, so it goes in a call of its own when a raise is charged, unless
// `prorate`: one item swapped for a dearer one, whose unused time pays toward the new one. `onNextInvoice`:
// the raise is prorated there instead. Billed now, Stripe would draw every other change that waits with it.
export async function setOrganizationItems(subscription: Stripe.Subscription, wanted: WantedItem[], { charge, prorate = false, onNextInvoice = false, idempotencyKey }: ItemsCharge): Promise<void> {
    const raises: Stripe.SubscriptionUpdateParams.Item[] = []
    const cuts: Stripe.SubscriptionUpdateParams.Item[] = []
    for (const each of wanted) {
        const current = subscription.items.data.find(each.matches)?.quantity ?? 0
        if (each.quantity > current) raises.push(itemChange(subscription, each))
        else if (each.quantity < current) cuts.push(itemChange(subscription, each))
    }
    const key = (step: string) => (idempotencyKey ? { idempotencyKey: `${idempotencyKey}-${step}` } : undefined)
    if (!charge || raises.length === 0) {
        const items = [...cuts, ...raises]
        if (items.length > 0) await stripe.subscriptions.update(subscription.id, { items, proration_behavior: 'none' }, key('set'))
        return
    }
    try {
        const { items, invoiceItems } = withPaidTime(subscription, prorate ? [...cuts, ...raises] : raises)
        await stripe.subscriptions.update(subscription.id, { items, ...invoiceItems, ...(onNextInvoice ? { proration_behavior: 'create_prorations' } : { proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete' }) }, key('raise'))
    } catch (err) {
        throw addOnRefusal(err) ?? err
    }
    if (!prorate && cuts.length > 0) await stripe.subscriptions.update(subscription.id, { items: cuts, proration_behavior: 'none' }, key('cut'))
}

// What the subscription would carry of one kind of add-on once `wanted` is applied.
function quantityOfKind(subscription: Stripe.Subscription, wanted: WantedItem[], kind: string): number {
    const changed = wanted.filter(each => each.kind === kind).reduce((sum, each) => sum + each.quantity, 0)
    const untouched = subscription.items.data.filter(item => item.metadata?.kind === kind && !wanted.some(each => each.matches(item))).reduce((sum, item) => sum + (item.quantity ?? 0), 0)
    return changed + untouched
}

// Like a plan's trial: one Pro app account over all its workspaces, and no larger machine. Anything
// more ends the trial.
function trialHoldsAddOns(subscription: Stripe.Subscription, wanted: WantedItem[]): boolean {
    return quantityOfKind(subscription, wanted, PRO_APP_ITEM_KIND) <= WORKSPACE_TRIAL_SLOT_CAP && quantityOfKind(subscription, wanted, MACHINE_ITEM_KIND) === 0
}

function itemChanges(subscription: Stripe.Subscription, wanted: WantedItem[]): Stripe.SubscriptionUpdateParams.Item[] {
    return wanted.filter(each => each.quantity !== (subscription.items.data.find(each.matches)?.quantity ?? 0)).map(each => itemChange(subscription, each))
}

// What ending the trial with these add-ons charges today: the whole first invoice, tax included.
async function trialEndDueCents(subscription: Stripe.Subscription, wanted: WantedItem[]): Promise<number> {
    const preview = await stripe.invoices.createPreview({
        subscription: subscription.id,
        subscription_details: { items: itemChanges(subscription, wanted), trial_end: 'now', proration_behavior: 'none' },
    })
    return Math.max(preview.amount_due ?? preview.total, 0)
}

// The add-ons of an organization, its trial included. Within what the trial holds, nothing is charged
// before its end. Beyond it the trial ends and the whole subscription is billed now: refused with the
// amount until the agency confirms it (`endTrial`), then charged, and refused rather than left unpaid
// when the card declines.
export async function setOrganizationAddOns(subscription: Stripe.Subscription, wanted: WantedItem[], options: ItemsCharge & { endTrial?: boolean }): Promise<void> {
    if (subscription.status !== 'trialing') return setOrganizationItems(subscription, wanted, options)
    if (trialHoldsAddOns(subscription, wanted)) return setOrganizationItems(subscription, wanted, { charge: false, idempotencyKey: options.idempotencyKey })
    if (!options.endTrial) {
        const [dueCents, locale] = await Promise.all([trialEndDueCents(subscription, wanted), requestLocale()])
        throw new AppError('organizationTrialEnds', { amount: formatAmount(dueCents, subscription.currency, locale), cents: dueCents })
    }
    try {
        await stripe.subscriptions.update(
            subscription.id,
            { items: itemChanges(subscription, wanted), trial_end: 'now', proration_behavior: 'none', payment_behavior: 'error_if_incomplete' },
            options.idempotencyKey ? { idempotencyKey: `${options.idempotencyKey}-end-trial` } : undefined,
        )
    } catch (err) {
        throw addOnRefusal(err) ?? err
    }
}
