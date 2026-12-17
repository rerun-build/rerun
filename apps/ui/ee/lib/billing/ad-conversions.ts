import { adEventId, planPriceCents, whiteLabelMonthlyCents, type AdConversion } from '@rerun/contracts'

import { ZERO_QUANTITIES } from './plans'

type CheckoutConversion = Extract<AdConversion, { event: 'InitiateCheckout' }>
type TrialConversion = Extract<AdConversion, { event: 'StartTrial' }>

// What a trial is worth to the ads: the base plan it turns into, without the add-ons picked with it.
const PLAN_TRIAL_VALUE = planPriceCents(ZERO_QUANTITIES, 'monthly') / 100

export function checkoutConversion(checkoutSessionId: string, valueCents: number, priceIds: string[]): CheckoutConversion {
    return { event: 'InitiateCheckout', eventId: adEventId.checkout(checkoutSessionId), value: valueCents / 100, currency: 'USD', contentIds: priceIds }
}

export function planTrialConversion(subscriptionId: string): TrialConversion {
    return { event: 'StartTrial', eventId: adEventId.trial(subscriptionId), value: PLAN_TRIAL_VALUE, currency: 'USD' }
}

export function whiteLabelTrialConversion(subscriptionId: string, workspaces: number): TrialConversion {
    return { event: 'StartTrial', eventId: adEventId.trial(subscriptionId), value: whiteLabelMonthlyCents(workspaces) / 100, currency: 'USD' }
}
