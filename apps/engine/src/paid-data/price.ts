import type { PaidDataPriceMultiplier } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubLinked, hubRead } from '../runtime/hub-fetch.js'

const TIMEOUT_MS = 10_000
// The hub reads both from its env: a change reaches the engine within this long.
const CACHE_MS = 5 * 60_000

type HubPaidData = { enabled: boolean; multiplier: PaidDataPriceMultiplier }

let cached: { answer: HubPaidData; at: number } | null = null
let inFlight: Promise<HubPaidData> | null = null

// What the hub says of its paid data: whether it sells any (a self-hosted hub does not), and the
// multiple of the provider's price it bills. A hub that does not answer, or one older than the
// question, keeps the tools on and gives no price, rather than a price the workspace is not billed.
async function askHub(): Promise<HubPaidData> {
    try {
        const read = await hubRead(HUB_ROUTES.paidData, {}, { timeoutMs: TIMEOUT_MS }, async res => ({
            ok: res.ok,
            status: res.status,
            body: (await res.json().catch(() => null)) as { priceMultiplier?: unknown; enabled?: unknown } | null,
        }))
        if (!read) return { enabled: false, multiplier: null }
        const { ok, status, body } = read.value
        const multiplier = body?.priceMultiplier
        if (!ok || typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier <= 0) {
            logger.warn({ status }, 'the hub gave no paid data price multiplier')
            return cached?.answer ?? { enabled: true, multiplier: null }
        }
        const answer = { enabled: body?.enabled !== false, multiplier }
        cached = { answer, at: Date.now() }
        return answer
    } catch (err) {
        logger.warn({ err: String(err) }, 'could not read the paid data terms from the hub')
        return cached?.answer ?? { enabled: true, multiplier: null }
    }
}

async function hubPaidData(): Promise<HubPaidData> {
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.answer
    inFlight ??= askHub().finally(() => {
        inFlight = null
    })
    return inFlight
}

export async function hubPriceMultiplier(): Promise<PaidDataPriceMultiplier> {
    return (await hubPaidData()).multiplier
}

export async function paidDataOffered(): Promise<boolean> {
    return hubLinked() && (await hubPaidData()).enabled
}

// For the tool settings, which read it without waiting: the last answer, and until there is one,
// whether the engine has a hub to buy from at all.
export function paidDataOfferedSoFar(): boolean {
    return hubLinked() && (cached?.answer.enabled ?? true)
}

export function forgetPriceMultiplier(): void {
    cached = null
    inFlight = null
}
