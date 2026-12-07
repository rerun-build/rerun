export const BILLING_PARAM = 'billing'

// `success` and `cancel` come back from a Stripe Checkout, `1` and `storage` from an email that opens billing.
export type BillingLink = 'checkout_success' | 'checkout_cancel' | 'plans' | 'storage'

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
        default:
            return null
    }
}
