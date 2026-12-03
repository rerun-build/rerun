import { create } from 'zustand'

import { markChangelogSeenAction, type ChangelogEntryView, type ChangelogFeed } from '@/app/api/_actions/changelog.actions'

// Au-delà, ce n'est plus une nouvelle, c'est un rattrapage. Le reste attend dans le menu.
const MAX_SHOWN = 3
const DAY_MS = 24 * 60 * 60 * 1000
// Passé ce délai, une annonce non lue ne s'affiche plus en vignette : elle reste dans le menu.
const CORNER_WINDOW_MS = 30 * DAY_MS

type ChangelogState = {
    entries: ChangelogEntryView[]
    seenAt: string | null
    // Figé à l'ouverture : une entrée publiée pendant la lecture ne doit pas réordonner le pas à pas.
    shown: ChangelogEntryView[]
    open: boolean
    setFeed: (feed: ChangelogFeed) => void
    openUnread: () => void
    openAll: () => void
    close: () => void
    dismiss: () => void
}

export const useChangelogStore = create<ChangelogState>((set, get) => {
    // Tout ce qui a été montré compte comme lu, pas seulement l'étape atteinte : revenir à la session
    // suivante pour qui ferme à la première se ressent comme du harcèlement, et l'historique reste à un
    // clic dans le menu.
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
        // La plus récente d'abord : c'est celle que montrait la vignette sur laquelle on a cliqué.
        openUnread: () => {
            const unread = get().entries.filter(entry => entry.unread).slice(0, MAX_SHOWN)
            if (unread.length) set({ shown: unread, open: true })
        },
        openAll: () => {
            const all = get().entries
            if (all.length) set({ shown: all, open: true })
        },
        close: () => {
            // La fermeture est immédiate, jamais suspendue à un aller-retour réseau.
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
