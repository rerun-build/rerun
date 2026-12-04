import { threadsByMessage, type ThreadPlacement } from './thread-placement.js'

// How far one of General's two feeds is read: the time of the oldest item it holds, and whether
// older ones are left to read above it.
export type FeedEdge = { oldest: string | null; olderLeft: boolean }

const timeOf = (iso: string) => new Date(iso).getTime()

// General reads its messages and its threads a page at a time, each from its own end. Above the
// oldest item of a feed that has more to read, the other feed would show alone, with holes the next
// page fills: General shows nothing older than the most recent of those edges. Null when both feeds
// are read to their start.
export function generalWindowStart(feeds: readonly FeedEdge[]): number | null {
    let start: number | null = null
    for (const feed of feeds) {
        if (!feed.olderLeft || !feed.oldest) continue
        const edge = timeOf(feed.oldest)
        if (start === null || edge > start) start = edge
    }
    return start
}

// The feeds the top of General reads next: those whose edge is where the window starts. Both when
// their edges meet.
export function feedsToExtend(feeds: readonly FeedEdge[]): boolean[] {
    const start = generalWindowStart(feeds)
    return feeds.map(feed => feed.olderLeft && !!feed.oldest && start !== null && timeOf(feed.oldest) >= start)
}

export type GeneralWindow<T> = {
    // The index of the first message on screen: those before it wait for the threads of their time.
    firstMessage: number
    // Where each thread on screen hangs; `after` is keyed by the index of the message in the whole list.
    placement: ThreadPlacement<T>
}

// What General draws of what it holds: the messages and threads from `start` on, each thread under
// the last message on screen that was there when it opened.
export function generalWindowOf<T extends { createdAt: string }>(messageTimes: readonly string[], threads: readonly T[], start: number | null): GeneralWindow<T> {
    if (start === null) return { firstMessage: 0, placement: threadsByMessage(messageTimes, threads) }
    let firstMessage = messageTimes.findIndex(time => timeOf(time) >= start)
    if (firstMessage < 0) firstMessage = messageTimes.length
    const shown = threadsByMessage(
        messageTimes.slice(firstMessage),
        threads.filter(thread => timeOf(thread.createdAt) >= start)
    )
    const after = new Map<number, T[]>()
    for (const [index, rows] of shown.after) after.set(index + firstMessage, rows)
    return { firstMessage, placement: { leading: shown.leading, after } }
}
