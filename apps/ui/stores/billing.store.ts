import { create } from 'zustand'
import type { AddonKey } from '@rerun/cloud/billing'

// The trial's coworker cap: the checkout opens straight on paying now, which is what lifts it. The
// value is the one `paywall_viewed` has always carried for this gate, so its series stays whole.
export const AGENT_LIMIT_TRIGGER = 'entitlement_gate'

// A paywall opened from a coworker that stopped: the checkout names it, and `onPaid` lets the chat
// pick the stopped task back up once the plan is paid.
export type BillingUpgrade = { coworker?: string; onPaid?: () => void }

// `credit_pack` opens the purchase of Rerun credit, bought once outside the plan. `referrals` opens
// the plan dialog on Refer a friend.
export type BillingHighlight = AddonKey | 'credit_pack' | 'referrals' | 'machine'

type BillingState = {
    // Asked and not yet routed: the billing dialog host sends an admin of the workspace to the Billing
    // page of Settings, and keeps the dialogs that are not a page (an organization's credit, a member).
    open: boolean
    highlightAddon: BillingHighlight | null
    // What surfaced the paywall (trial_pill, budget_exhausted, entitlement_gate, …), for `paywall_viewed`.
    trigger: string | null
    upgrade: BillingUpgrade | null
    // Opens billing, optionally highlighting an add-on (e.g. from a feature gate).
    openBilling: (highlight?: BillingHighlight, trigger?: string, upgrade?: BillingUpgrade) => void
    // The request is now the Billing page's: what it highlights stays until that page is left.
    handOff: () => void
    setOpen: (open: boolean) => void
}

export const useBillingStore = create<BillingState>(set => ({
    open: false,
    highlightAddon: null,
    trigger: null,
    upgrade: null,
    openBilling: (highlight, trigger, upgrade) => set({ open: true, highlightAddon: highlight ?? null, trigger: trigger ?? 'manual', upgrade: upgrade ?? null }),
    handOff: () => set({ open: false }),
    // Reset the highlight on close so it is not found again on reopening through the menu.
    setOpen: open => set(open ? { open } : { open: false, highlightAddon: null, trigger: null, upgrade: null }),
}))
