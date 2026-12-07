import { create } from 'zustand'

import { markChangelogSeenAction, type ChangelogEntryView, type ChangelogFeed } from '@/app/api/_actions/changelog.actions'

// Beyond this it is no longer news, it is catching up. The rest waits in the menu.
const MAX_SHOWN = 3
const DAY_MS = 24 * 60 * 60 * 1000
// Past this delay, an unread announcement no longer shows as a thumbnail: it stays in the menu.
const CORNER_WINDOW_MS = 30 * DAY_MS

type ChangelogState = {
    entries: ChangelogEntryView[]
    seenAt: string | null
    // Frozen on open: an entry published while reading must not reorder the step-by-step.
    shown: ChangelogEntryView[]
    open: boolean
    setFeed: (feed: ChangelogFeed) => void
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
        const { seenAt } = get()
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
        void markChangelogSeenAction(newest.publishedAt).catch(() => undefined)
    }

    return {
        entries: [],
        seenAt: null,
        shown: [],
        open: false,
        setFeed: feed => set({ entries: feed.entries, seenAt: feed.seenAt }),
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
