import { PAID_DATA_DEFAULT_PRICE_MULTIPLIER } from '@rerun/contracts'
import { priceMultiplierFromEnv } from '@/lib/price-multiplier'

// What a workspace pays for a paid data call, as a multiple of what Treg charged us.
export function paidDataPriceMultiplier(): number {
    return priceMultiplierFromEnv('PAID_DATA_PRICE_MULTIPLIER', PAID_DATA_DEFAULT_PRICE_MULTIPLIER)
}

export function billedMicros(providerCostMicros: number): number {
    return Math.round(providerCostMicros * paidDataPriceMultiplier())
}
