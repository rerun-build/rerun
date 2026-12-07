import type { Conversation } from '@rerun/contracts'
import { create } from 'zustand'

import { listForemanConversationsAction } from '@/app/api/_actions/foreman-conversation.actions'

// A run that ends writes its status, then its title: one read covers both.
const REFRESH_DEBOUNCE_MS = 500

type ForemanThreadsState = {
    // Whose list this is: another account or workspace starts from an empty one.
    owner: string | null
    conversations: Conversation[]
    // The parts of the screen that show the list right now. It is read and followed while there is
    // one, once for all of them.
    watchers: number
    watch: () => () => void
    open: (owner: string) => void
    load: () => Promise<void>
    refresh: () => void
    holds: (sessionId: string) => boolean
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null

export const useForemanThreadsStore = create<ForemanThreadsState>()((set, get) => ({
    owner: null,
    conversations: [],
    watchers: 0,
    watch: () => {
        set(state => ({ watchers: state.watchers + 1 }))
        let released = false
        return () => {
            if (released) return
            released = true
            set(state => ({ watchers: state.watchers - 1 }))
        }
    },
    open: owner => {
        if (get().owner !== owner) set({ owner, conversations: [] })
        void get().load()
    },
    // A read the network drops is taken again at the next realtime event or resync; the rows in
    // hand stay until then.
    load: async () => {
        const { owner } = get()
        const rows = await listForemanConversationsAction().catch(() => null)
        if (rows && get().owner === owner) set({ conversations: rows })
    },
    refresh: () => {
        if (refreshTimer) clearTimeout(refreshTimer)
        refreshTimer = setTimeout(() => {
            refreshTimer = null
            void get().load()
        }, REFRESH_DEBOUNCE_MS)
    },
    holds: sessionId => get().conversations.some(conversation => conversation.id === sessionId),
}))
