import { priceMultiplierFromEnv } from '@/lib/price-multiplier'

// What a call on a Rerun model takes off the workspace's credit, as a multiple of what OpenRouter
// charged us. At cost unless the env says otherwise: a self-hosted install sells no credit.
export function rerunCreditPriceMultiplier(): number {
    return priceMultiplierFromEnv('RERUN_CREDIT_PRICE_MULTIPLIER', 1)
}

export function rerunCreditBilledMicros(costMicros: number): number {
    return Math.round(costMicros * rerunCreditPriceMultiplier())
}
