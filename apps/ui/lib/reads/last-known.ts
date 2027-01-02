'use client'

type LastKnown<T> = {
    get: (key: string) => T | undefined
    keep: (key: string, value: T) => void
    drop: (key: string) => void
    change: (next: (value: T) => T) => void
}

const memories = new Set<Map<string, unknown>>()

// What a screen last read, kept in this tab for it to open on while it reads again. Bounded to the `max`
// keys written last. Everything kept belongs to the signed-in account: `forgetLastKnown` drops it all with it.
export function lastKnown<T>(max: number): LastKnown<T> {
    const held = new Map<string, T>()
    memories.add(held)
    return {
        get: key => held.get(key),
        keep: (key, value) => {
            held.delete(key)
            held.set(key, value)
            const oldest = held.keys().next()
            if (held.size > max && !oldest.done) held.delete(oldest.value)
        },
        drop: key => void held.delete(key),
        change: next => held.forEach((value, key) => held.set(key, next(value))),
    }
}

export function forgetLastKnown(): void {
    for (const held of memories) held.clear()
}
