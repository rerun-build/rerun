import 'server-only'

// Calls a key may make per minute, counted in this process: enough for a script that provisions its
// clients one after the other, not for a loop gone wrong. Another process of the hub counts its own,
// which only ever lets a few more through.
export const CALLS_PER_MINUTE = 120

const WINDOW_MS = 60_000
const MAX_KEYS = 10_000

const windows = new Map<string, { startedAt: number; count: number }>()

// Null while the key may call, else the seconds until it may again.
export function retryAfterSeconds(keyId: string, now = Date.now()): number | null {
    const current = windows.get(keyId)
    if (!current || now - current.startedAt >= WINDOW_MS) {
        if (windows.size >= MAX_KEYS) windows.clear()
        windows.set(keyId, { startedAt: now, count: 1 })
        return null
    }
    if (current.count >= CALLS_PER_MINUTE) return Math.max(1, Math.ceil((current.startedAt + WINDOW_MS - now) / 1000))
    current.count += 1
    return null
}

export function forgetRateWindows(): void {
    windows.clear()
}
