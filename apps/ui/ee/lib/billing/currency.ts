import 'server-only'

import { CURRENCY_COOKIE, currencyOf, preferredCurrency, type Currency } from '@rerun/contracts'
import { cookies } from 'next/headers'

import { isLiveSubscription, stripe } from '@/ee/lib/billing/stripe'
import { requestTimeZone } from '@/lib/i18n/request-locale'

// What the person behind the request pays in when nothing is billed yet: the currency they picked, else
// the one of their country.
export async function requestCurrency(): Promise<Currency> {
    return preferredCurrency((await cookies()).get(CURRENCY_COOKIE)?.value, await requestTimeZone())
}

// The currency a customer is already billed in, null when no subscription of theirs is live. Stripe
// refuses two live subscriptions in two currencies on one customer, whatever each of them sells.
export async function billedCurrency(customerId: string): Promise<Currency | null> {
    const { data: subscriptions } = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })
    const live = subscriptions.find(subscription => isLiveSubscription(subscription.status))
    return live ? currencyOf(live.currency) : null
}

// What the next purchase of a customer is made in. `picked` is what the page showed them, sent along
// because a browser may refuse the cookie.
export async function saleCurrency(customerId: string, picked?: Currency): Promise<Currency> {
    return (await billedCurrency(customerId)) ?? picked ?? (await requestCurrency())
}
