import { adEventId, currencyOf, planPriceCents, whiteLabelMonthlyCents, type AdConversion, type AdCurrency, type Currency } from '@rerun/contracts'

import { INCLUDED_MACHINE_SIZE, ZERO_QUANTITIES } from './plans'

type CheckoutConversion = Extract<AdConversion, { event: 'InitiateCheckout' }>
type TrialConversion = Extract<AdConversion, { event: 'StartTrial' }>

export function adCurrency(currency: string | null): AdCurrency {
    return currencyOf(currency) === 'eur' ? 'EUR' : 'USD'
}

export function checkoutConversion(checkoutSessionId: string, valueCents: number, currency: Currency, priceIds: string[]): CheckoutConversion {
    return { event: 'InitiateCheckout', eventId: adEventId.checkout(checkoutSessionId), value: valueCents / 100, currency: adCurrency(currency), contentIds: priceIds }
}

// What a trial is worth to the ads: the base plan it turns into, without the add-ons picked with it.
export function planTrialConversion(subscriptionId: string, currency: Currency): TrialConversion {
    return { event: 'StartTrial', eventId: adEventId.trial(subscriptionId), value: planPriceCents(ZERO_QUANTITIES, 'monthly', INCLUDED_MACHINE_SIZE, currency) / 100, currency: adCurrency(currency) }
}

export function whiteLabelTrialConversion(subscriptionId: string, workspaces: number, currency: Currency): TrialConversion {
    return { event: 'StartTrial', eventId: adEventId.trial(subscriptionId), value: whiteLabelMonthlyCents(workspaces, currency) / 100, currency: adCurrency(currency) }
}
