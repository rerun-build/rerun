import { foldText, threadOriginOf, type Conversation } from '@rerun/contracts'

import { generalThreadsOf, withOlderThreads, type ThreadItem } from './general-threads'

// The three views of the Conversations panel: everything, what the person started, what started alone.
export type PanelFilter = 'all' | 'chats' | 'automatic'

export type DateSection = 'today' | 'yesterday' | 'week' | 'older'

const DAY = 24 * 60 * 60 * 1000

export const byLastUse = (a: ThreadItem, b: ThreadItem) => b.updatedAt.localeCompare(a.updatedAt)

function dateSectionOf(lastUsedAt: string, now: Date): DateSection {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const at = new Date(lastUsedAt).getTime()
    if (at >= startOfToday) return 'today'
    if (at >= startOfToday - DAY) return 'yesterday'
    if (at >= startOfToday - 7 * DAY) return 'week'
    return 'older'
}

// The conversations a view shows by the last time they were used, newest first, each section only when it
// holds one.
export function byDate(threads: readonly ThreadItem[], now: Date): { section: DateSection; threads: ThreadItem[] }[] {
    const sections = new Map<DateSection, ThreadItem[]>()
    for (const thread of [...threads].sort(byLastUse)) {
        const section = dateSectionOf(thread.updatedAt, now)
        sections.set(section, [...(sections.get(section) ?? []), thread])
    }
    return (['today', 'yesterday', 'week', 'older'] as const).flatMap(section => (sections.has(section) ? [{ section, threads: sections.get(section) ?? [] }] : []))
}

// The threads of the panel: the feed of General goes back by the time they were opened, so an old thread
// used again sits past the pages read; the latest updated ones the screen follows always come. By the
// last time they were used, as each row tells it.
export function panelThreads(conversations: readonly Conversation[], feed: readonly ThreadItem[]): ThreadItem[] {
    return withOlderThreads(feed, generalThreadsOf(conversations)).sort(byLastUse)
}

export const startedByPerson = (thread: ThreadItem) => threadOriginOf(thread.source) === 'chat'
export const handedByCoworker = (thread: ThreadItem) => threadOriginOf(thread.source) === 'coworker'

export function matching(threads: readonly ThreadItem[], query: string): ThreadItem[] {
    const wanted = foldText(query.trim())
    if (!wanted) return [...threads]
    return threads.filter(thread => foldText(thread.title).includes(wanted))
}
