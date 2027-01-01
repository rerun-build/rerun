export type BillingPending = 'portal' | 'keep' | 'renew' | 'keepSeats'

export type PortalFrom = 'card_tile' | 'notice' | 'history'

export type BillingActions = {
    // The change under way: its button is busy until the page says otherwise, or is left.
    pending: BillingPending | null
    onPortal: () => void
    onKeep: () => void
    onRenew: (seats: number) => void
    onKeepSeats: () => void
}
