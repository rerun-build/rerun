import { z } from 'zod'

// How a `custom` endpoint that drops out for a minute (a shared free pool, a server restarting) is
// tried again (RER-1514). Unset, the SDK's three attempts a few seconds apart stand, and only a 429 is
// waited out. Each wait doubles from `delaySeconds` and never passes a minute.
export const CUSTOM_RETRY = {
    attempts: { min: 3, max: 15, default: 3 },
    delaySeconds: { min: 2, max: 60, default: 2 },
    // `retryLater`: how long a routine waits before it runs again, and for how long it keeps trying.
    later: { everyMinutes: 10, forMinutes: 60 },
} as const

export const CUSTOM_RETRY_FIELDS = {
    retryAttempts: z.number().int().min(CUSTOM_RETRY.attempts.min).max(CUSTOM_RETRY.attempts.max).nullable().optional(),
    retryDelaySeconds: z.number().int().min(CUSTOM_RETRY.delaySeconds.min).max(CUSTOM_RETRY.delaySeconds.max).nullable().optional(),
    // A routine or a webhook run the endpoint still fails after every attempt waits and runs again
    // later instead of ending in an error.
    retryLater: z.boolean().optional(),
}

// What the app shows of it: absent on every other provider, and from a hub older than it. Null fields
// are the defaults of `CUSTOM_RETRY`.
export const customRetryViewSchema = z.object({ attempts: z.number().int().nullable(), delaySeconds: z.number().int().nullable(), later: z.boolean() })

export type CustomRetryPolicy = { attempts: number; delayMs: number }

// Null leaves the endpoint as it was before the setting existed.
export function customRetryPolicy(config: { retryAttempts?: number | null; retryDelaySeconds?: number | null }): CustomRetryPolicy | null {
    if (config.retryAttempts == null && config.retryDelaySeconds == null) return null
    return { attempts: config.retryAttempts ?? CUSTOM_RETRY.attempts.default, delayMs: (config.retryDelaySeconds ?? CUSTOM_RETRY.delaySeconds.default) * 1_000 }
}

// A field of the setting as typed: empty is the default (null), a number out of its bounds is still
// being typed (undefined, nothing to send).
export function parseRetryField(value: string, { min, max }: { min: number; max: number }): number | null | undefined {
    const trimmed = value.trim().replace(/[\s_,]/g, '')
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : undefined
}
