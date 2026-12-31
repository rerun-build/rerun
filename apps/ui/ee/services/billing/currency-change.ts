import { reportBestEffortFailure, type Currency } from '@rerun/contracts'
import type Stripe from 'stripe'

import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { paidItemMetadata, replacedMetadata, replacementMetadata, withoutReplacedMark } from '@/ee/lib/billing/currency-change'
import { currencyOf } from '@/ee/lib/billing/plans'
import { idOf, isLegacyPlanItemPriceId, stripe } from '@/ee/lib/billing/stripe'
import { AppError } from '@/lib/i18n/action-error'

import { CURRENCY_LOCK_EXPAND, currencyLock } from './currency-lock'
import { withTrialExtension } from './plan-change'
import { requireEditablePlanSubscription } from './subscription'
import { applySubscriptionToWorkspace, markSubscriptionCanceled } from './webhooks'

// Moves a running subscription to the other currency. Stripe freezes the currency of a subscription
// and refuses a second one beside it on the same customer, so it is cancelled, then opened again on
// the date the period already paid ends: nothing is charged nor refunded on the day.

function couponsOf(subscription: Stripe.Subscription): { coupon: string }[] {
    return (subscription.discounts ?? []).flatMap(discount => {
        const coupon = typeof discount === 'string' ? null : idOf(discount.source?.coupon)
        return coupon ? [{ coupon }] : []
    })
}

function keptItems(subscription: Stripe.Subscription): Stripe.SubscriptionItem[] {
    return subscription.items.data.filter(item => !isLegacyPlanItemPriceId(item.price.id))
}

function periodEndOf(subscription: Stripe.Subscription): number {
    return Math.max(...subscription.items.data.map(item => item.current_period_end))
}

// What each item costs for a whole period in the other currency, discounts taken off, before tax. Read
// off a preview of the invoice to come, without the customer, whom Stripe holds to its current
// currency: a price it cannot bill in the new one stops the change here, with nothing touched.
async function periodCentsByPrice(subscription: Stripe.Subscription, currency: Currency): Promise<Map<string, number>> {
    const customer = await stripe.customers.retrieve(idOf(subscription.customer)!)
    const address = customer.deleted ? null : customer.address
    const preview = await stripe.invoices.createPreview({
        currency,
        ...(address?.country ? { automatic_tax: { enabled: subscription.automatic_tax.enabled }, customer_details: { address: { ...address, country: address.country } as Stripe.AddressParam } } : {}),
        discounts: couponsOf(subscription),
        subscription_details: { items: keptItems(subscription).map(item => ({ price: item.price.id, quantity: item.quantity })) },
    })
    const cents = new Map<string, number>()
    for (const line of preview.lines.data) {
        const price = idOf(line.pricing?.price_details?.price)
        if (!price) continue
        const off = (line.discount_amounts ?? []).reduce((sum, discount) => sum + discount.amount, 0)
        cents.set(price, (cents.get(price) ?? 0) + line.amount - off)
    }
    return cents
}

function replacementParams(subscription: Stripe.Subscription, currency: Currency, periodCents: Map<string, number>): Stripe.SubscriptionCreateParams {
    const trialEnd = subscription.status === 'trialing' ? subscription.trial_end : null
    const endsAt = trialEnd ?? periodEndOf(subscription)
    return {
        customer: idOf(subscription.customer)!,
        currency,
        items: keptItems(subscription).map(item => ({
            price: item.price.id,
            quantity: item.quantity,
            metadata: { ...item.metadata, ...(trialEnd ? {} : paidItemMetadata(endsAt, periodCents.get(item.price.id) ?? 0, item.quantity ?? 1)) },
        })),
        ...(trialEnd ? { trial_end: trialEnd, trial_settings: subscription.trial_settings ?? undefined } : { billing_cycle_anchor: endsAt, proration_behavior: 'none' }),
        automatic_tax: { enabled: subscription.automatic_tax.enabled },
        ...(subscription.default_payment_method ? { default_payment_method: idOf(subscription.default_payment_method)! } : {}),
        discounts: couponsOf(subscription),
        ...(subscription.description ? { description: subscription.description } : {}),
        metadata: replacementMetadata(subscription, currency, endsAt),
        off_session: true,
    }
}

type CurrencyReplacement = { subscription: Stripe.Subscription; switched: boolean }

// Cancels `subscription` and opens it again in `currency`. When Stripe refuses the new one, the same
// opens again in the currency it had (`switched` is false); when that fails too, it throws with the
// subscription gone, and the caller ends what it paid for.
export async function replaceInCurrency(subscription: Stripe.Subscription, currency: Currency): Promise<CurrencyReplacement> {
    const current = currencyOf(subscription.currency)
    const [target, back] = await Promise.all([periodCentsByPrice(subscription, currency), periodCentsByPrice(subscription, current)])
    const key = `currency-${subscription.id}-${currency}`

    await stripe.subscriptions.update(subscription.id, { metadata: replacedMetadata(currency) })
    try {
        await stripe.subscriptions.cancel(subscription.id, { prorate: false, invoice_now: false }, { idempotencyKey: `${key}-cancel` })
    } catch (err) {
        await stripe.subscriptions.update(subscription.id, { metadata: replacedMetadata(null) })
        throw err
    }
    try {
        return { subscription: await stripe.subscriptions.create(replacementParams(subscription, currency, target), { idempotencyKey: `${key}-create` }), switched: true }
    } catch (err) {
        reportBestEffortFailure(err, 'billing.currency-change', { subscription: subscription.id, currency })
        return { subscription: await stripe.subscriptions.create(replacementParams(subscription, current, back), { idempotencyKey: `${key}-restore` }), switched: false }
    }
}

// From Billing, on the plan of the workspace. The next invoice is the first one in the new currency.
export async function changePlanCurrency(currency: Currency): Promise<void> {
    const workspaceId = await requireWorkspaceId()
    let switched = false
    const ran = await withTrialExtension(workspaceId, async () => {
        const { subscription: held } = await requireEditablePlanSubscription()
        if (currencyOf(held.currency) === currency) return (switched = true)
        const subscription = await stripe.subscriptions.retrieve(held.id, { expand: CURRENCY_LOCK_EXPAND })
        if (await currencyLock(subscription, currency)) throw new AppError('currencyLocked')
        const replacement = await replaceInCurrency(subscription, currency).catch(async err => {
            if ((await stripe.subscriptions.retrieve(subscription.id)).status !== 'canceled') throw err
            reportBestEffortFailure(err, 'billing.currency-change-lost', { workspaceId, subscription: subscription.id })
            await markSubscriptionCanceled(withoutReplacedMark(subscription))
            throw new AppError('currencyChangeLost')
        })
        // The webhook of the new subscription writes it too: the change is made, whatever fails here.
        await applySubscriptionToWorkspace(replacement.subscription).catch(err => reportBestEffortFailure(err, 'billing.currency-change-sync', { workspaceId }))
        switched = replacement.switched
        return true
    })
    if (!ran) throw new AppError('currencyChangeBusy')
    if (!switched) throw new AppError('currencyChangeFailed')
}
