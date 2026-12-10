import { FOREMAN_AGENT_ID, THREAD_PAGE_SIZE, type Conversation } from '@rerun/contracts'
import { create } from 'zustand'

import { listForemanConversationsAction } from '@/app/api/_actions/foreman-conversation.actions'
import { listArchivedAgentSessionsAction } from '@/app/api/_actions/session.actions'
import type { SessionHistoryEntry } from '@/app/api/_services/conversation.service'

// A run that ends writes its status, then its title: one read covers both.
const REFRESH_DEBOUNCE_MS = 500

type ForemanThreadsState = {
    // Whose list this is: another account or workspace starts from an empty one.
    owner: string | null
    // General and the threads in use, the latest updated first: the newest page, then the older ones
    // read as the list scrolls.
    conversations: Conversation[]
    archived: SessionHistoryEntry[]
    archivedTotal: number
    // Deleted since they were read: a page read before the deletion may still hold them.
    gone: ReadonlySet<string>
    // The thread on screen, read with every newest page however far back it sits.
    onScreen: string | null
    // The `updatedAt` the next page reads from; null once the list is read to its oldest thread.
    olderBefore: string | null
    // An older page was read: reading the newest one again leaves the cursor where scrolling took it.
    readBack: boolean
    loadingOlder: boolean
    olderFailed: boolean
    // Counts the reads of the newest page: what follows the same conversations (General's branches)
    // reads again when it moves.
    revision: number
    // The parts of the screen that show the list right now. It is read and followed while there is
    // one, once for all of them.
    watchers: number
    watch: () => () => void
    open: (owner: string) => void
    show: (sessionId: string | null) => void
    forget: (sessionId: string) => void
    load: () => Promise<void>
    refresh: () => void
    loadOlder: () => Promise<void>
    retryOlder: () => void
    holds: (sessionId: string) => boolean
}

export type Thread = Conversation & { id: string }

export const isThread = (conversation: Conversation): conversation is Thread => conversation.kind === 'thread' && !!conversation.id

// The `updatedAt` of the oldest thread of a full page, which the next page reads from; null when the
// page was not full, so nothing is older. The first page also brings older threads (the one on screen,
// those waiting on the person): the cursor is the last of the page itself.
function nextCursorOf(rows: readonly Conversation[]): string | null {
    const threads = rows.filter(isThread)
    if (threads.length < THREAD_PAGE_SIZE) return null
    return threads.map(thread => thread.updatedAt).sort((a, b) => Date.parse(b) - Date.parse(a))[THREAD_PAGE_SIZE - 1]
}

// The newest page read again, over what the list holds: the page stands for its own stretch of time,
// the older pages read by scrolling stay below it.
function withNewestConversations(held: readonly Conversation[], page: readonly Conversation[]): Conversation[] {
    const edge = nextCursorOf(page)
    if (!edge) return [...page]
    const fresh = new Set(page.map(conversation => conversation.id))
    return [...page, ...held.filter(conversation => isThread(conversation) && !fresh.has(conversation.id) && Date.parse(conversation.updatedAt) < Date.parse(edge))]
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null

const EMPTY_LIST = { conversations: [], archived: [], archivedTotal: 0, gone: new Set<string>(), olderBefore: null, readBack: false, loadingOlder: false, olderFailed: false, revision: 0 }

export const useForemanThreadsStore = create<ForemanThreadsState>()((set, get) => ({
    owner: null,
    onScreen: null,
    ...EMPTY_LIST,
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
        if (get().owner !== owner) set({ owner, ...EMPTY_LIST })
        void get().load()
    },
    show: sessionId => {
        if (get().onScreen === sessionId) return
        set({ onScreen: sessionId })
        if (sessionId && get().watchers > 0 && !get().holds(sessionId)) get().refresh()
    },
    // A DELETE reaches every tab unfiltered: the list is read again only when it holds the id. The id
    // is kept either way, for a branch of General read further back than the list.
    forget: sessionId => {
        const held = get().holds(sessionId)
        set(state => ({ gone: new Set(state.gone).add(sessionId) }))
        if (held) get().refresh()
    },
    // A read the network drops is taken again at the next realtime event or resync; the rows in
    // hand stay until then.
    load: async () => {
        const { owner, onScreen } = get()
        const [rows, archived] = await Promise.all([listForemanConversationsAction(undefined, onScreen ?? undefined).catch(() => null), listArchivedAgentSessionsAction(FOREMAN_AGENT_ID).catch(() => null)])
        if (get().owner !== owner) return
        if (rows) {
            const cursor = nextCursorOf(rows)
            const readBack = get().readBack && cursor !== null
            set(state => ({ conversations: withNewestConversations(state.conversations, rows), readBack, ...(readBack ? {} : { olderBefore: cursor }), revision: state.revision + 1 }))
        }
        if (archived) set({ archived: archived.entries, archivedTotal: archived.total })
    },
    refresh: () => {
        if (refreshTimer) clearTimeout(refreshTimer)
        refreshTimer = setTimeout(() => {
            refreshTimer = null
            void get().load()
        }, REFRESH_DEBOUNCE_MS)
    },
    loadOlder: async () => {
        const { owner, olderBefore, loadingOlder } = get()
        if (!olderBefore || loadingOlder) return
        set({ loadingOlder: true, olderFailed: false })
        const rows = await listForemanConversationsAction(olderBefore).catch(() => null)
        if (get().owner !== owner) return
        if (!rows) return set({ loadingOlder: false, olderFailed: true })
        const known = new Set(get().conversations.map(conversation => conversation.id))
        // The thread on the edge of two pages comes back on both; a page with nothing new (threads
        // updated at the very same instant fill it) ends the read.
        const older = rows.filter(conversation => isThread(conversation) && !known.has(conversation.id))
        set(state => ({ conversations: [...state.conversations, ...older], readBack: true, olderBefore: older.length > 0 ? nextCursorOf(rows) : null, loadingOlder: false }))
    },
    retryOlder: () => set({ olderFailed: false }),
    holds: sessionId => get().conversations.some(conversation => conversation.id === sessionId) || get().archived.some(entry => entry.id === sessionId),
}))
