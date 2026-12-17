import { deleteAgentAction, moveAgentAction, renameAgentAction, setAgentLookAction } from '@/app/api/_actions/agent.actions'
import { uploadCoworkerImageAction, wearCoworkerImageAction } from '@/app/api/_actions/coworker-image.actions'
import type { Database } from '@/app/api/database.types'
import { ATTENTION_STATUSES, ERROR_STATUS } from '@/lib/board/attention'
import type { BoxViewer } from '@/lib/board/box-access'
import type { GridPosition, SessionStatus } from '@/lib/board/types'
import { refusalText, translated } from '@/lib/i18n/toast-text'
import type { SidebarOrderWrite } from '@/lib/workspace-view'
import type { CoworkerImageRef, CoworkerLook } from '@rerun/contracts'
import { toast } from 'sonner'
import { boardDb, canInBoxes, refuseGesture, type BoardSlice } from './shared'

type AgentUpdate = Database['public']['Tables']['agents']['Update']

// The writes on coworkers and their conversations. Each one repaints the board at once and puts it
// back, with a toast, when the write is refused.
export type AgentWritesSlice = {
    moveAgent: (id: string, pos: GridPosition, spaceId: string | undefined, viewer: BoxViewer) => void
    // `sidebarOrder`: where it lands in its new Box in the Simple view's list, at its end without it.
    moveAgentToBox: (id: string, spaceId: string, viewer: BoxViewer, sidebarOrder?: number) => void
    // The Simple view's list: the writes `sidebarOrderWrites` gives, for coworkers.
    orderAgents: (writes: SidebarOrderWrite[], viewer: BoxViewer) => void
    renameAgent: (id: string, name: string) => void
    // Null gives the buddy back the look hashed from its id.
    setAgentLook: (id: string, look: CoworkerLook | null) => void
    // In a white label workspace: an image of the library or the one uploaded for it, null for its initials.
    wearAgentImage: (id: string, image: CoworkerImageRef | null) => void
    uploadAgentImage: (id: string, file: File) => Promise<void>
    removeAgent: (id: string) => void
    setSessionStatus: (sessionId: string, status: SessionStatus) => void
    markSessionsHandled: (sessionIds: string[], statuses?: ReadonlySet<SessionStatus>) => void
    clearAgentErrors: (agentId: string) => void
}

// A colour dragged across the picker changes a look many times a second: the board wears each one at
// once, the server gets the last one when the hand rests. A failure puts back the look from before.
const LOOK_SAVE_DELAY_MS = 400
const pendingLookSaves = new Map<string, { timer: ReturnType<typeof setTimeout>; previous: CoworkerLook | null }>()

export function lookSaveIsPending(agentId: string): boolean {
    return pendingLookSaves.has(agentId)
}

export const createAgentWritesSlice: BoardSlice<AgentWritesSlice> = (set, get) => ({
    // Dropping an agent in another Box moves it there: same workspace, same machine, same folder
    // on the engine, only the rectangle it is drawn in changes. The composite foreign key on
    // (space_id, workspace_id) is what stops a crafted call from parking it in someone else's Box.
    moveAgent: (id, pos, spaceId, viewer) => {
        const previous = get().agents.find(a => a.id === id)
        // The board also carries containers that are not Boxes, like the onboarding's ghost block:
        // their id has no business in space_id.
        const target = spaceId && get().spaces.some(s => s.id === spaceId) ? spaceId : undefined
        const into = target && target !== previous?.spaceId ? target : null
        if (!canInBoxes(get(), viewer, 'coworkers.edit', [previous?.spaceId])) {
            refuseGesture(viewer, 'coworkers.edit')
            return
        }
        if (into && !canInBoxes(get(), viewer, 'coworkers.create', [into])) {
            refuseGesture(viewer, 'coworkers.create')
            return
        }

        // In another Box its rank in the Simple view's list means nothing: it joins the end of the new one.
        const changesBox = !!target && target !== previous?.spaceId
        set(state => ({
            agents: state.agents.map(a => (a.id === id ? { ...a, position: pos, spaceId: target ?? a.spaceId, ...(changesBox && { sidebarOrder: null }) } : a)),
        }))

        const patch: AgentUpdate = target ? { col: pos.col, row: pos.row, space_id: target, ...(changesBox && { sidebar_order: null }) } : { col: pos.col, row: pos.row }
        boardDb
            .from('agents')
            .update<AgentUpdate>(patch)
            .eq('id', id)
            .then(({ error }) => {
                if (!error || !previous) return
                // A refusal of the foreign key or of the policy sends no realtime event: without this
                // way back the tile would stay parked in a Box it never reached. It only goes back if
                // nothing moved since.
                set(state => ({
                    agents: state.agents.map(a => (a.id === id && a.position.col === pos.col && a.position.row === pos.row ? { ...a, position: previous.position, spaceId: previous.spaceId, sidebarOrder: previous.sidebarOrder } : a)),
                }))
                toast.error(translated('builder.boardToasts.moveAgentFailed'))
            })
    },

    moveAgentToBox: (id, spaceId, viewer, sidebarOrder) => {
        if (!canInBoxes(get(), viewer, 'coworkers.edit', [get().agents.find(a => a.id === id)?.spaceId])) {
            refuseGesture(viewer, 'coworkers.edit')
            return
        }
        if (!canInBoxes(get(), viewer, 'coworkers.create', [spaceId])) {
            refuseGesture(viewer, 'coworkers.create')
            return
        }
        // No optimism: the server picks the free cell, and announcing one before knowing it would
        // make the tile jump twice.
        moveAgentAction({ agentId: id, spaceId, sidebarOrder }).then(res => {
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.moveAgentFailed'), { description: refusalText(res) })
                return
            }
            set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, spaceId, position: res.position, sidebarOrder: sidebarOrder ?? null } : a)) }))
        })
    },

    orderAgents: (writes, viewer) => {
        if (writes.length === 0) return
        const agents = get().agents
        if (!canInBoxes(get(), viewer, 'coworkers.edit', writes.map(write => agents.find(agent => agent.id === write.id)?.spaceId))) {
            refuseGesture(viewer, 'coworkers.edit')
            return
        }
        const previous = new Map(agents.map(agent => [agent.id, agent.sidebarOrder ?? null]))
        const next = new Map(writes.map(write => [write.id, write.order]))
        set(state => ({ agents: state.agents.map(agent => (next.has(agent.id) ? { ...agent, sidebarOrder: next.get(agent.id) } : agent)) }))
        Promise.all(writes.map(write => boardDb.from('agents').update<AgentUpdate>({ sidebar_order: write.order }).eq('id', write.id))).then(results => {
            if (!results.some(result => result.error)) return
            set(state => ({ agents: state.agents.map(agent => (next.has(agent.id) && agent.sidebarOrder === next.get(agent.id) ? { ...agent, sidebarOrder: previous.get(agent.id) ?? null } : agent)) }))
            toast.error(translated('builder.boardToasts.moveAgentFailed'))
        })
    },

    renameAgent: (id, name) => {
        const previous = get().agents.find(a => a.id === id)?.name
        set(state => ({
            agents: state.agents.map(a => (a.id === id ? { ...a, name } : a)),
        }))
        renameAgentAction(id, name)
            .then(res => set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, handle: res.handle } : a)) })))
            .catch(() => {
                // A name typed again in the meantime is the one to keep.
                if (previous !== undefined) set(state => ({ agents: state.agents.map(a => (a.id === id && a.name === name ? { ...a, name: previous } : a)) }))
                toast.error(translated('builder.boardToasts.renameAgentFailed'), { description: translated('builder.boardToasts.checkConnection') })
            })
    },

    setAgentLook: (id, look) => {
        const pending = pendingLookSaves.get(id)
        if (pending) clearTimeout(pending.timer)
        const previous = pending ? pending.previous : (get().agents.find(a => a.id === id)?.look ?? null)
        const wear = (worn: CoworkerLook | null) => set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, look: worn } : a)) }))
        wear(look)
        const timer = setTimeout(() => {
            pendingLookSaves.delete(id)
            setAgentLookAction(id, look).catch(() => {
                wear(previous)
                toast.error(translated('builder.boardToasts.lookFailed'))
            })
        }, LOOK_SAVE_DELAY_MS)
        pendingLookSaves.set(id, { timer, previous })
    },

    wearAgentImage: (id, image) => {
        const previous = get().agents.find(a => a.id === id)?.look ?? null
        const wear = (look: CoworkerLook | null) => set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, look } : a)) }))
        if (previous) wear({ ...previous, image: image ?? undefined })
        void wearCoworkerImageAction(id, image?.id ?? null)
            .then(result => {
                if (result.ok) return wear(result.look)
                wear(previous)
                toast.error(refusalText(result))
            })
            .catch(() => {
                wear(previous)
                toast.error(translated('builder.boardToasts.lookFailed'))
            })
    },

    uploadAgentImage: async (id, file) => {
        const form = new FormData()
        form.set('image', file)
        const result = await uploadCoworkerImageAction(id, form).catch(() => null)
        if (!result) return void toast.error(translated('builder.boardToasts.lookFailed'))
        if (!result.ok) return void toast.error(refusalText(result))
        set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, look: result.look } : a)) }))
    },

    // The engine stops the coworker's runs before it lets it go, which takes a few seconds: the board
    // drops it at once, and takes it back if the deletion fails.
    removeAgent: id => {
        const agent = get().agents.find(a => a.id === id)
        const sessions = get().sessions.filter(s => s.agentId === id)
        get()._onAgentDelete(id)
        deleteAgentAction(id).catch(() => {
            if (!agent || get().agents.some(a => a.id === id)) return
            set(state => ({ agents: [...state.agents, agent], sessions: [...state.sessions, ...sessions] }))
        })
    },

    // The chat moving its own conversation along: unconditional, unlike a « Mark as read », which goes
    // through markSessionsHandled and never overwrites a conversation that started working again.
    setSessionStatus: (sessionId, status) => {
        boardDb.from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ status }).eq('id', sessionId).then()
        const session = get().sessions.find(s => s.id === sessionId)
        if (session) {
            set(state => ({
                sessions: state.sessions.map(s => (s.id === sessionId ? { ...s, status } : s)),
            }))
            get()._recomputeAgentStatus(session.agentId)
        }
    },

    // The guard on the status is clearSessionAlert's: a session that went back to `working` between the
    // list being drawn and the confirmation belongs to its run, not to the read receipt.
    markSessionsHandled: (sessionIds, statuses = ATTENTION_STATUSES) => {
        const requested = new Set(sessionIds)
        const onBoard = get().sessions.filter(s => requested.has(s.id))
        const targets = onBoard.filter(s => statuses.has(s.status))
        const kept = new Set(onBoard.filter(s => !statuses.has(s.status)).map(s => s.id))
        // The Chief of Staff's conversations are not among the board's: the guard in the query is the one that reads their status.
        const ids = sessionIds.filter(id => !kept.has(id))
        if (ids.length === 0) return

        const cleared = new Set(ids)
        const before = new Map(targets.map(s => [s.id, s.status]))
        const agentIds = new Set(targets.map(s => s.agentId))
        const recompute = () => {
            for (const agentId of agentIds) get()._recomputeAgentStatus(agentId)
        }

        boardDb
            .from('sessions')
            .update<Database['public']['Tables']['sessions']['Update']>({ status: 'idle' })
            .in('id', ids)
            .in('status', [...statuses])
            .then(({ error }) => {
                if (!error) return
                // Only what this call cleared goes back: a conversation that moved on since keeps its state.
                set(state => ({ sessions: state.sessions.map(s => (before.has(s.id) && s.status === 'idle' ? { ...s, status: before.get(s.id)! } : s)) }))
                recompute()
                toast.error(translated('builder.boardToasts.markReadFailed'), { description: translated('builder.boardToasts.checkConnection') })
            })

        set(state => ({
            sessions: state.sessions.map(s => (cleared.has(s.id) ? { ...s, status: 'idle' as SessionStatus } : s)),
        }))
        recompute()
    },

    // « Clear the error » of a coworker: only its conversations in error, the rest still waits on someone.
    clearAgentErrors: agentId => {
        const failed = get().sessions.filter(s => s.agentId === agentId && s.status === 'error')
        if (failed.length > 0) get().markSessionsHandled(failed.map(s => s.id), ERROR_STATUS)
    },
})
