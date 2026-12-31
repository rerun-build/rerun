// No 'server-only': the trials of the paid apps are swept from Trigger.dev.

type ChargeRefusal = 'needsConfirmation' | 'declined'

const NEEDS_CONFIRMATION_CODES: readonly unknown[] = ['subscription_payment_intent_requires_action', 'authentication_required']

// Stripe's answer to a card charged while nobody is there to pay: its bank wants the holder to confirm, or
// it was declined. Null for anything else, a failure of Stripe included, which says nothing of the card.
export function chargeRefusalOf(err: unknown): ChargeRefusal | null {
    const { type, code, decline_code: declineCode } = (err ?? {}) as { type?: string; code?: string; decline_code?: string }
    if (NEEDS_CONFIRMATION_CODES.includes(code) || NEEDS_CONFIRMATION_CODES.includes(declineCode)) return 'needsConfirmation'
    return type === 'StripeCardError' ? 'declined' : null
}
