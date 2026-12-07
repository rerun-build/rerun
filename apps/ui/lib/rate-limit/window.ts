import 'server-only'

const WINDOW_MS = 60_000
const MAX_KEYS = 10_000

type Window = { startedAt: number; count: number; refused: boolean }

/**
 * Calls counted per key over a minute, in this process: enough to stop a loop gone wrong, not to
 * meter usage. Another process of the hub counts its own, which only ever lets a few more through.
 * `onFirstRefusal` is told once per key and per minute, so a loop does not fill the logs.
 */
export function minuteWindow(callsPerMinute: number, onFirstRefusal?: (key: string) => void) {
    const windows = new Map<string, Window>()
    return {
        // Null while the key may call, else the seconds until it may again.
        retryAfterSeconds(key: string, now = Date.now()): number | null {
            const current = windows.get(key)
            if (!current || now - current.startedAt >= WINDOW_MS) {
                if (windows.size >= MAX_KEYS) windows.clear()
                windows.set(key, { startedAt: now, count: 1, refused: false })
                return null
            }
            if (current.count >= callsPerMinute) {
                if (!current.refused) {
                    current.refused = true
                    onFirstRefusal?.(key)
                }
                return Math.max(1, Math.ceil((current.startedAt + WINDOW_MS - now) / 1000))
            }
            current.count += 1
            return null
        },
        forget(): void {
            windows.clear()
        },
    }
}

// What a coworker or a script reads when it is held back: how long, and the usual reason.
export function tooManyCalls(retryAfterSeconds: number): string {
    return `Too many calls in a minute. Wait ${retryAfterSeconds} seconds before the next one: the same call repeated in a loop is the usual cause.`
}
