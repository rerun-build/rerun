export const BILLING_PARAM = 'billing'

// `success` and `cancel` come back from a Stripe Checkout, `1`, `storage` and `referrals` from an email
// that opens billing.
export type BillingLink = 'checkout_success' | 'checkout_cancel' | 'plans' | 'storage' | 'referrals'

export function billingLinkOf(value: string | null): BillingLink | null {
    switch (value) {
        case 'success':
            return 'checkout_success'
        case 'cancel':
            return 'checkout_cancel'
        case '1':
            return 'plans'
        case 'storage':
            return 'storage'
        case 'referrals':
            return 'referrals'
        default:
            return null
    }
}
