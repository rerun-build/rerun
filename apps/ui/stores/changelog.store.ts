import { create } from 'zustand'

import { markChangelogSeenAction } from '@/app/api/_actions/changelog.actions'
import type { ChangelogEntryView, ChangelogFeed, ChangelogFeedSide } from '@/lib/changelog/feed.server'
import { bestEffort, DAY_MS } from '@rerun/contracts'

// Beyond this it is no longer news, it is catching up. The rest waits in the menu.
const MAX_SHOWN = 3
// Past this delay, an unread announcement no longer shows as a thumbnail: it stays in the menu.
const CORNER_WINDOW_MS = 30 * DAY_MS

type ChangelogState = {
    entries: ChangelogEntryView[]
    seenAt: string | null
    side: ChangelogFeedSide | null
    // Frozen on open: an entry published while reading must not reorder the step-by-step.
    shown: ChangelogEntryView[]
    open: boolean
    setFeed: (feed: ChangelogFeed) => void
    clear: () => void
    openUnread: () => void
    openAll: () => void
    close: () => void
    dismiss: () => void
}

export const useChangelogStore = create<ChangelogState>((set, get) => {
    // Everything shown counts as read, not only the step reached: coming back to the next session for
    // someone who closes at the first one feels like harassment, and the history is one click away in
    // the menu.
    const markSeen = (seen: ChangelogEntryView[]) => {
        const { seenAt, side } = get()
        if (!side) return
        const newest = seen.reduce<ChangelogEntryView | undefined>(
            (latest, entry) => (!latest || Date.parse(entry.publishedAt) > Date.parse(latest.publishedAt) ? entry : latest),
            undefined,
        )
        if (!newest) return
        if (seenAt && Date.parse(newest.publishedAt) <= Date.parse(seenAt)) return

        set(state => ({
            seenAt: newest.publishedAt,
            entries: state.entries.map(entry => (Date.parse(entry.publishedAt) <= Date.parse(newest.publishedAt) ? { ...entry, unread: false } : entry)),
        }))
        bestEffort(markChangelogSeenAction(newest.publishedAt, side), 'changelog not marked as seen')
    }

    const empty: Pick<ChangelogState, 'entries' | 'seenAt' | 'side' | 'shown' | 'open'> = { entries: [], seenAt: null, side: null, shown: [], open: false }

    return {
        ...empty,
        setFeed: feed => set({ entries: feed.entries, seenAt: feed.seenAt, side: feed.side }),
        // The app and the console share this store: the feed of the one left behind must not show in the other.
        clear: () => set(empty),
        // Most recent first: it is the one the clicked thumbnail showed.
        openUnread: () => {
            const unread = get().entries.filter(entry => entry.unread).slice(0, MAX_SHOWN)
            if (unread.length) set({ shown: unread, open: true })
        },
        openAll: () => {
            const all = get().entries
            if (all.length) set({ shown: all, open: true })
        },
        close: () => {
            // Closing is immediate, never held up by a network round trip.
            set({ open: false })
            markSeen(get().shown)
        },
        dismiss: () => markSeen(get().entries.filter(entry => entry.unread)),
    }
})

export const selectUnreadCount = (state: ChangelogState) => state.entries.filter(entry => entry.unread).length
export const selectHasEntries = (state: ChangelogState) => state.entries.length > 0

// Newest first, as the feed comes. The card stays out of the way of the dialog it opens. A new array
// each call: memoise it over `entries` and `open`, never hand it to the store as a selector.
export function cornerEntries(state: Pick<ChangelogState, 'entries' | 'open'>, now = Date.now()): ChangelogEntryView[] {
    if (state.open) return []
    return state.entries.filter(entry => entry.unread && now - Date.parse(entry.publishedAt) < CORNER_WINDOW_MS).slice(0, MAX_SHOWN)
}
