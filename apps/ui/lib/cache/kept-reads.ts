import 'server-only'

export type KeptRead = { failed: boolean }

// Reads of a slow source (a machine adding up its months) kept in the server's memory for a while, one
// read shared by the callers that arrive while it runs. A failed read is kept for less time, so the
// next caller does not wait as long to try again.
export function keptReads<T extends KeptRead>({ ttlMs, failedTtlMs, max }: { ttlMs: number; failedTtlMs: number; max: number }) {
    const reads = new Map<string, { until: number; read: Promise<T> }>()

    // `retryFailed`: a failed read kept from earlier is read again instead of answered as it is.
    return async function read(key: string, load: () => Promise<T>, { retryFailed = false } = {}): Promise<T> {
        const kept = reads.get(key)
        if (kept && Date.now() < kept.until) {
            const value = await kept.read
            if (!(retryFailed && value.failed)) return value
        }
        reads.delete(key)
        if (reads.size >= max) reads.delete(reads.keys().next().value!)
        const entry = { until: Number.POSITIVE_INFINITY } as { until: number; read: Promise<T> }
        entry.read = load().then(value => {
            entry.until = Date.now() + (value.failed ? failedTtlMs : ttlMs)
            return value
        })
        reads.set(key, entry)
        return entry.read
    }
}
