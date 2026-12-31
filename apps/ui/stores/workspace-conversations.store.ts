import { withConversationPin } from '@rerun/contracts'
import { create } from 'zustand'

import { setConversationPinAction } from '@/app/api/_actions/session.actions'
import type { Refusal } from '@/hooks/useErrorText'
import { readConversationsById, readWorkspaceConversations, WORKSPACE_CONVERSATIONS_PAGE, type ConversationListScope, type WorkspaceConversationRow } from '@/lib/chat/workspace-conversations'
import { createClient } from '@/supabase/client'

// PostgREST caps a response at 1000 rows.
const WINDOW_MAX = 1000

export type WorkspaceConversationsScope = ConversationListScope & { workspaceId: number; userId: string; routines: boolean }

type WorkspaceConversationsState = {
    scope: WorkspaceConversationsScope | null
    // Null until the first read of the workspace answers.
    rows: ReadonlyMap<string, WorkspaceConversationRow> | null
    // What the person pinned, in order; null until the first read.
    pins: readonly string[] | null
    // Being archived: out of the list at once, held until the server answers.
    leaving: ReadonlySet<string>
    before: string | null
    failed: boolean
    loadingOlder: boolean
    olderFailed: boolean
    open: (scope: WorkspaceConversationsScope) => void
    close: () => void
    reload: () => Promise<void>
    loadOlder: () => Promise<void>
    readMissing: (ids: readonly string[]) => Promise<void>
    applySession: (row: WorkspaceConversationRow) => void
    forget: (id: string) => void
    setPinned: (pin: string, pinned: boolean) => Promise<Refusal | null>
    setLeaving: (id: string, leaving: boolean) => void
}

const CLOSED = { scope: null, rows: null, pins: null, leaving: new Set<string>(), before: null, failed: false, loadingOlder: false, olderFailed: false }

const isOlder = (row: WorkspaceConversationRow, held: WorkspaceConversationRow | undefined) => !!held && Date.parse(row.updated_at) < Date.parse(held.updated_at)

const agentIdsOf = (scope: ConversationListScope) => new Set([...scope.coworkerIds, ...(scope.foreman ? [scope.foreman.rowId] : [])])

// What the sessions channel said while a read was on its way is newer than its answer; null for a row that left.
const heard = new Map<string, WorkspaceConversationRow | null>()
let inFlight = 0
// The ids read one by one, past the pages: read again along with them, and never asked for twice.
let asked = new Set<string>()
// Moves on when the list is read from its start: an older answer still on its way is dropped.
let generation = 0
// Moves on when a pin changes here and when the server took it: a read that crossed either holds older pins.
let pinChange = 0

// `read` merges its answer with what was heard before it returns: nothing is kept once no read is left.
async function whileHearing(read: () => Promise<void>): Promise<void> {
    inFlight += 1
    try {
        await read()
    } finally {
        inFlight -= 1
        if (inFlight === 0) heard.clear()
    }
}

const hear = (id: string, row: WorkspaceConversationRow | null) => {
    if (inFlight > 0) heard.set(id, row)
}

function withHeard(read: readonly WorkspaceConversationRow[], held: Iterable<readonly [string, WorkspaceConversationRow]> = []) {
    const rows = new Map(held)
    for (const row of read) if (!isOlder(row, rows.get(row.id))) rows.set(row.id, row)
    for (const [id, row] of heard) {
        if (!row) rows.delete(id)
        else if (!isOlder(row, rows.get(id))) rows.set(id, row)
    }
    return rows
}

/** The conversations the Classic view lists, read a page at a time, then kept in step by the sessions channel (`useSessionsRealtime`). */
export const useWorkspaceConversationsStore = create<WorkspaceConversationsState>((set, get) => ({
    ...CLOSED,

    open: scope => {
        const sameWorkspace = get().scope?.workspaceId === scope.workspaceId
        if (!sameWorkspace) asked = new Set()
        set(sameWorkspace ? { scope } : { ...CLOSED, scope })
        void get().reload()
    },

    close: () => {
        generation += 1
        asked = new Set()
        set(CLOSED)
    },

    // The whole stretch already scrolled through is read again, so the list keeps its length.
    reload: async () => {
        const { scope, rows } = get()
        if (!scope) return
        const read = ++generation
        set({ loadingOlder: false, olderFailed: false })
        const pinsRead = pinChange
        const limit = Math.min(WINDOW_MAX, Math.max(WORKSPACE_CONVERSATIONS_PAGE, rows?.size ?? 0))
        await whileHearing(async () => {
            try {
                const supabase = createClient()
                const [page, byId] = await Promise.all([readWorkspaceConversations(supabase, scope, { routines: scope.routines, limit, pinOwner: scope }), readConversationsById(supabase, scope, [...asked])])
                if (read !== generation) return
                set({ rows: withHeard([...page.rows, ...byId]), before: page.before, failed: false, ...(pinsRead === pinChange ? { pins: page.pins } : {}) })
            } catch {
                if (read === generation) set({ failed: true })
            }
        })
    },

    loadOlder: async () => {
        const { scope, before, loadingOlder } = get()
        if (!scope || !before || loadingOlder) return
        const read = generation
        set({ loadingOlder: true, olderFailed: false })
        await whileHearing(async () => {
            try {
                const page = await readWorkspaceConversations(createClient(), scope, { routines: scope.routines, before })
                if (read !== generation) return
                // A page that does not move back (rows updated at the very same instant fill it) ends the list.
                set(state => ({ rows: withHeard(page.rows, state.rows ?? []), before: page.before === before ? null : page.before, loadingOlder: false }))
            } catch {
                if (read === generation) set({ loadingOlder: false, olderFailed: true })
            }
        })
    },

    readMissing: async ids => {
        const { scope, rows } = get()
        const missing = ids.filter(id => !rows?.has(id) && !asked.has(id))
        if (!scope || !rows || missing.length === 0) return
        missing.forEach(id => asked.add(id))
        const read = generation
        await whileHearing(async () => {
            try {
                const found = await readConversationsById(createClient(), scope, missing)
                if (read === generation) set(state => ({ rows: withHeard(found, state.rows ?? []) }))
            } catch (error) {
                missing.forEach(id => asked.delete(id))
                console.error('[workspace-conversations] failed to read the conversations past the pages', error)
            }
        })
    },

    applySession: row => {
        const { scope, rows } = get()
        if (!scope || !agentIdsOf(scope).has(row.agent_id)) return
        if (row.archived_at) return get().forget(row.id)
        if (isOlder(row, rows?.get(row.id))) return
        hear(row.id, row)
        if (rows) set({ rows: new Map(rows).set(row.id, row) })
    },

    // A DELETE reaches every tab of every workspace: one of a row not held changes nothing drawn (RER-796).
    forget: id => {
        hear(id, null)
        const { rows } = get()
        if (!rows?.has(id)) return
        const left = new Map(rows)
        left.delete(id)
        set({ rows: left })
    },

    // The list moves at once; a refusal puts the pins back as they were.
    setPinned: async (pin, pinned) => {
        const { scope, pins } = get()
        if (!scope || !pins) return null
        const change = ++pinChange
        set({ pins: withConversationPin(pins, { pin, pinned }) })
        const result = await setConversationPinAction({ pin, pinned }).catch(() => ({ ok: false, code: 'setConversationPinFailed' }) as const)
        if (change === pinChange && get().scope?.workspaceId === scope.workspaceId) {
            pinChange += 1
            set({ pins: result.ok ? result.pins : pins })
        }
        return result.ok ? null : result
    },

    setLeaving: (id, leaving) => {
        const next = new Set(get().leaving)
        if (leaving) next.add(id)
        else next.delete(id)
        set({ leaving: next })
    },
}))
