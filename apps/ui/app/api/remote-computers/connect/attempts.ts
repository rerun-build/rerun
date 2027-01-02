import { createHash } from 'node:crypto'

const WINDOW_MS = 60_000

// A limit per token and per minute, held by each instance of the app: enough to keep one of them from
// hammering the database.
function attemptLimit(maxPerWindow: number): (token: string, now?: number) => boolean {
    const attempts = new Map<string, number[]>()
    return (token, now = Date.now()) => {
        const key = createHash('sha256').update(token).digest('hex')
        const recent = (attempts.get(key) ?? []).filter(at => now - at < WINDOW_MS)
        attempts.set(key, recent)
        if (recent.length >= maxPerWindow) return false
        recent.push(now)
        if (attempts.size > 10_000) for (const [stale, times] of attempts) if (times.every(at => now - at >= WINDOW_MS)) attempts.delete(stale)
        return true
    }
}

// A computer reconnects with a growing delay, so a token past this many tries a minute is a loop or
// someone guessing.
export const allowConnectAttempt = attemptLimit(20)

// Read before each command that runs sudo, so a coworker at work asks far more often.
export const allowAdminSync = attemptLimit(120)
