import { create } from 'zustand'

import type { Database } from '@/app/api/database.types'
import { withoutSeenLocally, type UnseenRun } from '@/lib/notifications/unseen-runs'
import { createClient } from '@/supabase/client'

type SessionReadInsert = Database['public']['Tables']['session_reads']['Insert']

type UnseenRunsState = {
    workspaceId: number | null
    userId: string | null
    runs: UnseenRun[]
    seenLocally: Record<string, number>
    // Conversations on screen right now: a run finishing in one of them is seen as it lands.
    viewing: Record<string, number>
    hydrate: (workspaceId: number, userId: string) => void
    refresh: () => Promise<void>
    // For what several signals ask at the same moment (the window focused, its channel joined again): one read.
    refreshSoon: () => void
    // A window focused again with its channel up all along already has what Realtime brought: read
    // again only when the last read is not recent.
    refreshOnFocus: () => void
    // The echo of a read this tab recorded itself: the list already left it out.
    recordedHere: (read: { session_id: string; seen_at: string }) => boolean
    markSeen: (sessionIds: string[]) => Promise<void>
    view: (sessionId: string) => () => void
}

const SOON_MS = 300
const FOCUS_MAX_AGE_MS = 10_000

let refreshing: Promise<void> | null = null
let refreshAgain = false
let soonTimer: ReturnType<typeof setTimeout> | null = null
let loadedAt = 0

export const useUnseenRunsStore = create<UnseenRunsState>()((set, get) => ({
    workspaceId: null,
    userId: null,
    runs: [],
    seenLocally: {},
    viewing: {},
    hydrate: (workspaceId, userId) => {
        if (get().workspaceId === workspaceId && get().userId === userId) return
        set({ workspaceId, userId, runs: [], seenLocally: {} })
        void get().refresh()
    },
    refresh: async () => {
        if (refreshing) {
            refreshAgain = true
            return refreshing
        }
        refreshing = (async () => {
            do {
                refreshAgain = false
                const { workspaceId } = get()
                if (workspaceId === null) return
                const { data, error } = await createClient().rpc('unseen_runs', { p_workspace_id: workspaceId })
                if (error || !data || get().workspaceId !== workspaceId) continue
                loadedAt = Date.now()
                const runs = withoutSeenLocally(data, get().seenLocally)
                set({ runs })
                const onScreen = runs.filter(run => get().viewing[run.session_id] && isTabVisible()).map(run => run.session_id)
                if (onScreen.length) void get().markSeen(onScreen)
            } while (refreshAgain)
        })().finally(() => {
            refreshing = null
        })
        return refreshing
    },
    refreshSoon: () => {
        if (soonTimer) clearTimeout(soonTimer)
        soonTimer = setTimeout(() => {
            soonTimer = null
            void get().refresh()
        }, SOON_MS)
    },
    refreshOnFocus: () => {
        if (Date.now() - loadedAt > FOCUS_MAX_AGE_MS) get().refreshSoon()
    },
    recordedHere: read => {
        const seenAt = get().seenLocally[read.session_id]
        return seenAt === Number.POSITIVE_INFINITY || seenAt === new Date(read.seen_at).getTime()
    },
    markSeen: async sessionIds => {
        const { userId, runs } = get()
        const ids = sessionIds.filter(id => runs.some(run => run.session_id === id))
        if (!userId || !ids.length) return
        // Hidden outright until the server says when it stamped the read: its clock, not the
        // browser's, is what `unseen_runs` compares the runs to.
        set(state => ({
            runs: state.runs.filter(run => !ids.includes(run.session_id)),
            seenLocally: { ...state.seenLocally, ...Object.fromEntries(ids.map(id => [id, Number.POSITIVE_INFINITY])) },
        }))
        const { data, error } = await createClient()
            .from('session_reads')
            .upsert<SessionReadInsert>(
                ids.map(id => ({ session_id: id, user_id: userId })),
                { onConflict: 'session_id,user_id' }
            )
            .select('session_id, seen_at')
        if (error || !data) {
            console.error('[unseen-runs] failed to record the read', error)
            set(state => ({ seenLocally: Object.fromEntries(Object.entries(state.seenLocally).filter(([id]) => !ids.includes(id))) }))
            return
        }
        set(state => ({ seenLocally: { ...state.seenLocally, ...Object.fromEntries(data.map(row => [row.session_id, new Date(row.seen_at).getTime()])) } }))
    },
    view: sessionId => {
        set(state => ({ viewing: { ...state.viewing, [sessionId]: (state.viewing[sessionId] ?? 0) + 1 } }))
        void get().markSeen([sessionId])
        return () =>
            set(state => {
                const viewing = { ...state.viewing }
                if ((viewing[sessionId] ?? 0) <= 1) delete viewing[sessionId]
                else viewing[sessionId] -= 1
                return { viewing }
            })
    },
}))

const isTabVisible = () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus()
