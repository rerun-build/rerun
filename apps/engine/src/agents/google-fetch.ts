import { googleQuotaOf } from '@rerun/contracts'
import { refusalMessageOf } from '../lib/refusal-body.js'
import { waitingOutRateLimits, waitOrStop, type RateLimitReading, type Wait } from './rate-limit-wait.js'

// Google sends no Retry-After: the wait is in the body, as a `RetryInfo` detail ("16s") and in the
// sentence ("Please retry in 16.049627195s.").
const RETRY_INFO_DELAY = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/
const RETRY_SENTENCE_DELAY = /retry in (\d+(?:\.\d+)?)s\b/i

function googleRetryDelayMs(body: string): number | null {
    const seconds = Number.parseFloat(RETRY_INFO_DELAY.exec(body)?.[1] ?? RETRY_SENTENCE_DELAY.exec(body)?.[1] ?? '')
    return Number.isFinite(seconds) ? seconds * 1_000 : null
}

// A free AI Studio key runs out of its per-minute quota on a single long turn (RER-1158). Only that
// quota is waited for: a per-day one or a model outside the key's tier goes on to the SDK at once.
const GOOGLE_RATE_LIMITS: RateLimitReading = {
    waitsOut: body => googleQuotaOf(refusalMessageOf(body))?.kind === 'per_minute',
    delayOf: googleRetryDelayMs,
}

export function googleFetch(inner: typeof fetch = fetch, wait: Wait = waitOrStop): typeof fetch {
    return (input, init) => waitingOutRateLimits(() => inner(input, init), init?.signal, wait, GOOGLE_RATE_LIMITS)
}
