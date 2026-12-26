export type LatestSave<R> = { superseded: true } | { superseded: false; value: R }

// Saves sent one after the other, in the order they were asked, so the last one asked is the one that
// stays. Each tells its caller whether a newer save was asked since: only the newest decides what shows.
// A superseded save that fails is let go, the newer one carries the whole value; the newest one throws.
export function latestSaves(): <R>(send: () => Promise<R>) => Promise<LatestSave<R>> {
    let queue: Promise<unknown> = Promise.resolve()
    let asked = 0
    return async <R>(send: () => Promise<R>): Promise<LatestSave<R>> => {
        const ticket = ++asked
        const sent = queue.then(send)
        queue = sent.catch(() => undefined)
        try {
            const value = await sent
            return ticket === asked ? { superseded: false, value } : { superseded: true }
        } catch (err) {
            if (ticket !== asked) return { superseded: true }
            throw err
        }
    }
}
