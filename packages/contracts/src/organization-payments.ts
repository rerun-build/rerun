import type { BillingInterval } from './billing.js'
import type { PaidMachineSize } from './machine.js'
import type { SlotAppSlug } from './paid-app.js'
import type { WhiteLabelAppsPack } from './white-label-pricing.js'

// The payments history of an organization, as its console reads it: one line per thing Stripe charged,
// tried to charge or gave back. Amounts are the ones charged, taxes included.

export type OrganizationPaymentStatus = 'paid' | 'due' | 'retrying' | 'failed' | 'refunded' | 'partlyRefunded' | 'notCharged' | 'credited'

export type OrganizationPaymentAddOn = { kind: 'workspaces'; quantity: number } | { kind: 'app'; app: SlotAppSlug; quantity: number } | { kind: 'machine'; size: PaidMachineSize; quantity: number }

export type OrganizationPaymentPlan = { workspaces: number; from: string; to: string; proApps: boolean; machines: boolean }

export type OrganizationPaymentWhat =
    | { kind: 'trialStart'; days: number }
    | ({ kind: 'firstMonth' } & OrganizationPaymentPlan)
    | ({ kind: 'plan' } & OrganizationPaymentPlan)
    | { kind: 'addOns'; addOns: OrganizationPaymentAddOn[] }
    | { kind: 'planChange' }
    | { kind: 'credits'; credits: number }
    | { kind: 'apps'; pack: WhiteLabelAppsPack; interval: BillingInterval; setup: boolean }
    // Something sold by hand: `label` is what Stripe calls it.
    | { kind: 'other'; label: string | null }

export type OrganizationPayment = {
    id: string
    at: string
    // `payment` for what was charged or tried, `refund` for money sent back to the card, `credit` for a
    // credit note kept for the next invoice. The last two carry a negative amount and what they undo.
    kind: 'payment' | 'refund' | 'credit'
    what: OrganizationPaymentWhat
    cents: number
    currency: string
    status: OrganizationPaymentStatus
    card: { brand: string; last4: string } | null
    // The next time Stripe tries the card, while `retrying`.
    retryAt: string | null
    // Its invoice, or its receipt when it has none.
    documentUrl: string | null
    // Where it is paid, only while paying it still changes something.
    payUrl: string | null
}

export type OrganizationPaymentsPage = { payments: OrganizationPayment[]; next: string | null }
