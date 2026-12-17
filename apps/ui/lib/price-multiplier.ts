// A margin read from the environment, so it moves without a deploy. Anything that is not a positive
// number falls back, never to a price of zero or below.
export function priceMultiplierFromEnv(name: string, fallback: number): number {
    const value = Number(process.env[name])
    return Number.isFinite(value) && value > 0 ? value : fallback
}
