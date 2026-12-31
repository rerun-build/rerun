import type { Currency } from '@rerun/contracts'
import type Stripe from 'stripe'

import { currencyLockOf, type CurrencyLock } from '@/ee/lib/billing/currency-change'
import { idOf, isLiveSubscription, stripe } from '@/ee/lib/billing/stripe'

export const CURRENCY_LOCK_EXPAND = ['discounts.source.coupon.currency_options', 'latest_invoice', 'customer.invoice_credit_balance']

// Everything that holds a change of currency back, Stripe asked for what the subscription alone does
// not say: credit or a charge waiting on the customer in the current currency, and another
// subscription, which would keep the customer in that currency.
export async function currencyLock(subscription: Stripe.Subscription, currency: Currency): Promise<CurrencyLock | null> {
    const lock = currencyLockOf(subscription, currency)
    if (lock) return lock
    const customer = idOf(subscription.customer)!
    const [{ data: waiting }, { data: others }] = await Promise.all([stripe.invoiceItems.list({ customer, pending: true, limit: 100 }), stripe.subscriptions.list({ customer, limit: 100 })])
    const balance = typeof subscription.customer === 'object' && !subscription.customer.deleted ? (subscription.customer.invoice_credit_balance?.[subscription.currency] ?? 0) : 0
    if (balance !== 0 || waiting.some(item => item.currency === subscription.currency)) return 'credit'
    return others.some(other => other.id !== subscription.id && isLiveSubscription(other.status)) ? 'otherSubscription' : null
}
