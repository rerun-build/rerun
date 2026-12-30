// How long a screen waits on a read before it says so and offers to try again.
export const READ_LIMIT_MS = 15_000

// Runs a read that gives up after the limit: `signal` aborts its request, so the next attempt never
// waits behind this one. `stop` aborts it sooner, for a screen that no longer waits on the answer.
export async function withinReadLimit<T>(read: (signal: AbortSignal) => Promise<T>, limitMs = READ_LIMIT_MS, stop?: AbortSignal): Promise<T> {
    const controller = new AbortController()
    // Not AbortSignal.any, which Safari only has since 17.4.
    const abandon = () => controller.abort(stop?.reason)
    if (stop?.aborted) abandon()
    stop?.addEventListener('abort', abandon)
    const timer = setTimeout(() => controller.abort(new Error(`no answer after ${limitMs / 1000} s`)), limitMs)
    try {
        return await read(controller.signal)
    } finally {
        clearTimeout(timer)
        stop?.removeEventListener('abort', abandon)
    }
}
