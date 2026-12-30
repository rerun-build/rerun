import { create } from 'zustand'

import type { Database } from '@/app/api/database.types'
import { markedRunOf, withoutSeenLocally, type UnseenRun } from '@/lib/notifications/unseen-runs'
import { createClient } from '@/supabase/client'
import { selectManyWithJoins } from '@/supabase/supabase-helpers'

type SessionReadInsert = Database['public']['Tables']['session_reads']['Insert']

type UnseenRunsState = {
    workspaceId: number | null
    userId: string | null
    runs: UnseenRun[]
    // The conversations marked unread by hand, a run finished in them or not. Null until read once.
    marked: UnseenRun[] | null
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
    // False when it could not be recorded. The mark of a conversation on screen stays until it is opened again.
    markUnread: (sessionId: string) => Promise<boolean>
    view: (sessionId: string) => () => void
}

const SESSION_OF_MARK = { session: { table: 'sessions', foreignKey: 'sessions', columns: ['agent_id', 'title', 'archived_at'] } } as const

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
    marked: null,
    seenLocally: {},
    viewing: {},
    hydrate: (workspaceId, userId) => {
        if (get().workspaceId === workspaceId && get().userId === userId) return
        set({ workspaceId, userId, runs: [], marked: null, seenLocally: {} })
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
                const { workspaceId, userId } = get()
                if (workspaceId === null || userId === null) return
                const supabase = createClient()
                const [{ data, error }, marks] = await Promise.all([
                    supabase.rpc('unseen_runs', { p_workspace_id: workspaceId }),
                    selectManyWithJoins(supabase, 'session_reads', ['session_id', 'marked_unread_at'] as const, SESSION_OF_MARK, { user_id: userId, marked_unread_at: { notNull: true } }),
                ])
                if (marks.error) console.error('[unseen-runs] failed to read the conversations marked unread', marks.error)
                if (error || !data || get().workspaceId !== workspaceId) continue
                loadedAt = Date.now()
                const runs = withoutSeenLocally(data, get().seenLocally)
                // The page just opened on a conversation reads it, marked or not. From then on, one marked
                // while it is on screen keeps its mark, whatever finishes in it.
                const opening = get().marked === null
                const marked = marks.error ? get().marked : withoutSeenLocally((marks.data ?? []).flatMap(row => markedRunOf(row) ?? []), get().seenLocally)
                set({ runs, marked })
                const kept = new Set(opening ? [] : marked?.map(mark => mark.session_id))
                const news = opening ? [...runs, ...(marked ?? [])] : runs
                const onScreen = news.filter(run => get().viewing[run.session_id] && !kept.has(run.session_id) && isTabVisible()).map(run => run.session_id)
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
        const { userId, runs, marked } = get()
        const unread = new Set([...runs, ...(marked ?? [])].map(run => run.session_id))
        const ids = sessionIds.filter(id => unread.has(id))
        if (!userId || !ids.length) return
        // Hidden outright until the server says when it stamped the read: its clock, not the
        // browser's, is what `unseen_runs` compares the runs to.
        set(state => ({
            runs: state.runs.filter(run => !ids.includes(run.session_id)),
            marked: state.marked?.filter(mark => !ids.includes(mark.session_id)) ?? null,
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
    markUnread: async sessionId => {
        const { userId } = get()
        if (!userId) return false
        const { data, error } = await createClient()
            .from('session_reads')
            .upsert<SessionReadInsert>({ session_id: sessionId, user_id: userId, marked_unread_at: new Date().toISOString() }, { onConflict: 'session_id,user_id' })
            .select('session_id, marked_unread_at, session:sessions(agent_id, title, archived_at)')
        const mark = data?.[0] && markedRunOf(data[0])
        if (error || !mark) {
            console.error('[unseen-runs] failed to mark the conversation unread', error)
            return false
        }
        // A read of the list under way started before the mark: the one after it holds it.
        refreshAgain = true
        set(state => ({ marked: [mark, ...(state.marked ?? []).filter(({ session_id }) => session_id !== sessionId)] }))
        return true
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
