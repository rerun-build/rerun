import { PAID_DATA_DEFAULT_PRICE_MULTIPLIER } from '@rerun/contracts'
import { priceMultiplierFromEnv } from '@/lib/price-multiplier'

// Read by a coworker still holding the tool in a workspace whose organization closed the credit: the
// tool leaves its list within minutes, and nothing here tells the client of a price or a balance.
export const PAID_DATA_CLOSED_MESSAGE = 'this source is not available in this workspace, do not ask for it again; carry on with the other tools you have'

// What a workspace pays for a paid data call, as a multiple of what Treg charged us.
export function paidDataPriceMultiplier(): number {
    return priceMultiplierFromEnv('PAID_DATA_PRICE_MULTIPLIER', PAID_DATA_DEFAULT_PRICE_MULTIPLIER)
}

export function billedMicros(providerCostMicros: number): number {
    return Math.round(providerCostMicros * paidDataPriceMultiplier())
}
