import { adEventId, currencyOf, reportBestEffortFailure } from '@rerun/contracts'
import type Stripe from 'stripe'

import { resolveWorkspaceOwner } from '@/app/api/_services/workspace-owner.service'
import { adCurrency, planTrialConversion, whiteLabelTrialConversion } from '@/ee/lib/billing/ad-conversions'
import { wasAlreadyBilled } from '@/ee/lib/billing/currency-change'
import { stripe, subscriptionOfInvoice } from '@/ee/lib/billing/stripe'
import { isOrganizationSubscription, readOrganizationCheckoutMetadata, seatsOfSubscription } from '@/ee/lib/billing/white-label'
import { reportStoredConversion } from '@/lib/ads/server-conversions'
import { accountEmail } from '@/lib/auth/account-email'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { findWorkspaceId, paidPlanInvoiceWorkspace } from './billing/webhooks'

// The trials and payments the Stripe webhook sees, told to the ads under the account that opened them.
// Best effort like every report: a failure is reported, never thrown into a Stripe retry.

type Account = { id: string; email: string | null }

async function workspaceAccount(subscription: Stripe.Subscription): Promise<Account | null> {
    const workspaceId = await findWorkspaceId(subscription)
    const owner = workspaceId ? await resolveWorkspaceOwner(workspaceId) : null
    return owner ? { id: owner.userId, email: owner.email } : null
}

// The account that opened the organization: its checkout wrote it on the subscription.
async function organizationAccount(subscription: Stripe.Subscription): Promise<Account | null> {
    const userId = readOrganizationCheckoutMetadata(subscription.metadata)?.userId
    return userId ? { id: userId, email: await accountEmail(createServiceRoleClient(), userId) } : null
}

// Called once the card check has settled the trial: a trial refused for a card that already had one
// is cancelled before, and never reaches here.
export async function reportPlanTrialAdConversion(subscription: Stripe.Subscription): Promise<void> {
    try {
        if (subscription.status !== 'trialing') return
        const account = await workspaceAccount(subscription)
        if (account) await reportStoredConversion(account, planTrialConversion(subscription.id, currencyOf(subscription.currency)))
    } catch (err) {
        reportBestEffortFailure(err, 'ads trial not reported', { subscriptionId: subscription.id })
    }
}

export async function reportWhiteLabelTrialAdConversion(subscription: Stripe.Subscription): Promise<void> {
    try {
        if (subscription.status !== 'trialing') return
        const account = await organizationAccount(subscription)
        if (account) await reportStoredConversion(account, whiteLabelTrialConversion(subscription.id, seatsOfSubscription(subscription), currencyOf(subscription.currency)))
    } catch (err) {
        reportBestEffortFailure(err, 'ads white label trial not reported', { subscriptionId: subscription.id })
    }
}

export async function reportPlanPaymentAdConversions(invoice: Stripe.Invoice): Promise<void> {
    try {
        const paid = await paidPlanInvoiceWorkspace(invoice)
        if (!paid) return
        const account = await workspaceAccount(paid.subscription)
        if (account) await reportPayment(invoice, paid.subscription, account)
    } catch (err) {
        reportBestEffortFailure(err, 'ads payment not reported', { invoiceId: invoice.id })
    }
}

export async function reportOrganizationPaymentAdConversions(invoice: Stripe.Invoice): Promise<void> {
    try {
        if (!invoice.amount_paid || invoice.amount_paid <= 0) return
        const subscription = await subscriptionOfInvoice(invoice)
        if (!subscription || !isOrganizationSubscription(subscription)) return
        const account = await organizationAccount(subscription)
        if (account) await reportPayment(invoice, subscription, account)
    } catch (err) {
        reportBestEffortFailure(err, 'ads organization payment not reported', { invoiceId: invoice.id })
    }
}

// Every charge is a purchase; the first one of a subscription is also the subscription itself,
// whatever brought it (its creation, the end of its trial, a trial paid early).
async function reportPayment(invoice: Stripe.Invoice, subscription: Stripe.Subscription, account: Account): Promise<void> {
    if (!invoice.id) return
    const paid = { value: invoice.amount_paid / 100, currency: adCurrency(invoice.currency) }
    const told = await reportStoredConversion(account, { event: 'Purchase', eventId: adEventId.invoice(invoice.id), ...paid })
    if (told && (await isFirstCharge(invoice, subscription))) await reportStoredConversion(account, { event: 'Subscribe', eventId: adEventId.subscription(subscription.id), ...paid })
}

async function isFirstCharge(invoice: Stripe.Invoice, subscription: Stripe.Subscription): Promise<boolean> {
    if (wasAlreadyBilled(subscription)) return false
    const { data: paid } = await stripe.invoices.list({ subscription: subscription.id, status: 'paid', limit: 100 })
    return !paid.some(earlier => earlier.id !== invoice.id && earlier.amount_paid > 0 && earlier.created <= invoice.created)
}
