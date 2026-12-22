import { setTimeout as sleep } from 'node:timers/promises'
import type { CustomRetryPolicy } from '@rerun/contracts'
import { isConnectionLost } from '../runtime/provider-errors.js'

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

// What a server that is only gone for a minute answers, as the AI SDK reads it: a quota, a timeout, a
// conflict, any server error, a gateway in front of one that is restarting (Cloudflare's 52x included).
const isPassingStatus = (status: number) => status === 408 || status === 409 || status === 429 || status >= 500
const RETRY_WAIT_MAX_MS = 60_000
// A server that asks for longer is not coming back within the run: its answer goes on at once.
const RETRY_AFTER_MAX_MS = 5 * 60_000

// The attempts and the wait its owner set on a connection (RER-1514), for every passing failure
// rather than the 429 alone: the last answer, or the last cut, is what the SDK gets. Each attempt
// first waits out a 429 as an endpoint without the setting does, so raising the attempts never
// waits a quota out for less than before.
export async function retryingPassingFailures(send: () => Promise<Response>, signal: AbortSignal | null | undefined, wait: Wait, reading: RateLimitReading, { attempts, delayMs }: CustomRetryPolicy): Promise<Response> {
    const { waitsOut, delayOf } = reading
    let backoffMs = delayMs
    for (let attempt = 1; ; attempt++) {
        const last = attempt >= attempts
        let response: Response
        try {
            response = await waitingOutRateLimits(send, signal, wait, reading)
        } catch (err) {
            if (last || signal?.aborted || !isConnectionLost(err)) throw err
            await wait(backoffMs, signal)
            backoffMs = Math.min(backoffMs * 2, RETRY_WAIT_MAX_MS)
            continue
        }
        if (last || !isPassingStatus(response.status)) return response
        const body = await response.clone().text()
        if (response.status === 429 && !waitsOut(body)) return response
        const askedMs = retryAfterMs(response.headers) ?? (response.status === 429 ? delayOf?.(body) : null) ?? 0
        if (askedMs > RETRY_AFTER_MAX_MS) return response
        await response.body?.cancel()
        await wait(Math.max(askedMs, backoffMs), signal)
        backoffMs = Math.min(backoffMs * 2, RETRY_WAIT_MAX_MS)
    }
}
