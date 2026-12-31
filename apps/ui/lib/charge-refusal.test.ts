import { describe, expect, it } from 'vitest'

import { chargeRefusalOf } from './charge-refusal'

describe('chargeRefusalOf', () => {
    it.each([
        ['a subscription whose payment waits on the bank', { type: 'StripeCardError', code: 'subscription_payment_intent_requires_action' }, 'needsConfirmation'],
        ['a charge the bank wants authenticated', { type: 'StripeCardError', code: 'authentication_required' }, 'needsConfirmation'],
        ['a decline that asks for authentication', { type: 'StripeCardError', code: 'card_declined', decline_code: 'authentication_required' }, 'needsConfirmation'],
        ['a declined card', { type: 'StripeCardError', code: 'card_declined', decline_code: 'insufficient_funds' }, 'declined'],
        ['an outage of Stripe', { type: 'StripeAPIError' }, null],
        ['a request Stripe does not take', { type: 'StripeInvalidRequestError', code: 'resource_missing' }, null],
        ['an error of ours', new Error('No price'), null],
        ['nothing', null, null],
    ])('reads %s', (_answer, err, expected) => {
        expect(chargeRefusalOf(err)).toBe(expected)
    })
})
