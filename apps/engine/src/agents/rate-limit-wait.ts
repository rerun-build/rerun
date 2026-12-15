import { setTimeout as sleep } from 'node:timers/promises'

// A quota of tokens or requests per minute (Azure, a gateway, a free Gemini key) is shared by every
// coworker on it: the SDK's three attempts, a few seconds apart, never let it refill. The wait the
// server asks for is taken here, within about one quota window, before the SDK sees the 429 at all.
const RATE_LIMIT_PATIENCE_MS = 60_000
const RATE_LIMIT_MIN_WAIT_MS = 2_000

export type Wait = (ms: number, signal?: AbortSignal | null) => Promise<void>

export const waitOrStop: Wait = (ms, signal) => sleep(ms, undefined, signal ? { signal } : undefined)

function retryAfterMs(headers: Headers): number | null {
    const ms = Number.parseFloat(headers.get('retry-after-ms') ?? '')
    if (Number.isFinite(ms)) return ms
    const retryAfter = headers.get('retry-after')
    if (!retryAfter) return null
    const seconds = Number.parseFloat(retryAfter)
    if (Number.isFinite(seconds)) return seconds * 1_000
    const at = Date.parse(retryAfter)
    return Number.isNaN(at) ? null : at - Date.now()
}

// `waitsOut`: whether the 429's body is a quota waiting lifts, rather than a spent account.
// `delayOf`: the wait the body asks for, for a server that says it there rather than in a header.
export type RateLimitReading = { waitsOut: (body: string) => boolean; delayOf?: (body: string) => number | null }

export async function waitingOutRateLimits(send: () => Promise<Response>, signal: AbortSignal | null | undefined, wait: Wait, { waitsOut, delayOf }: RateLimitReading): Promise<Response> {
    let waitedMs = 0
    let backoffMs = RATE_LIMIT_MIN_WAIT_MS
    for (;;) {
        const response = await send()
        if (response.status !== 429) return response
        const body = await response.clone().text()
        // Azure can ask for 0 s and answer the next request with the same 429: the backoff grows anyway.
        // A wait past the patience, or a spent account, is not lifted by waiting: the 429 goes on at once.
        const delayMs = Math.max(retryAfterMs(response.headers) ?? delayOf?.(body) ?? 0, backoffMs)
        if (waitedMs + delayMs > RATE_LIMIT_PATIENCE_MS) return response
        if (!waitsOut(body)) return response
        await response.body?.cancel()
        await wait(delayMs, signal)
        waitedMs += delayMs
        backoffMs *= 2
    }
}
