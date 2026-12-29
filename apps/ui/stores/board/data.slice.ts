import type { AgentCallLink } from '@rerun/contracts'
import { findIdleSessionsAction } from '@/app/api/_actions/session.actions'
import { sitsInABox } from '@/lib/agents/in-box'
import type { SpaceGrant } from '@/lib/board/box-access'
import { fetchLiveSessions, sweepZombieSessions } from '@/lib/board/live-sessions'
import type { AgentSchedule } from '@/lib/board/next-runs'
import { BOARD_AGENT_COLUMNS, SWITCHED_OFF_BY_HAND, agentFromRow, computeAgentStatus, type IsoAgent, type SessionEntry, type SpacePublic } from '@/lib/board/types'
import { selectMany } from '@/supabase/supabase-helpers'
import { lookSaveIsPending } from './agent-writes.slice'
import { boardDb, type BoardSlice } from './shared'

// The rows of the board and what keeps them in step with the database: the first read, the realtime
// events and the reconciliation after a missed stretch of them.
export type BoardDataSlice = {
    agents: IsoAgent[]
    spaces: SpacePublic[]
    sessions: SessionEntry[]
    liveLinks: AgentCallLink[]
    agentOnlineMap: Record<string, boolean>
    agentEngineBusyMap: Record<string, boolean>
    agentSchedules: AgentSchedule[]
    // Bumped by whoever just changed a schedule, so the board reloads them without waiting.
    schedulesRefreshKey: number
    // The caller's own `space_members` rows (every row of the workspace for an admin, as RLS returns
    // them). Read with the board so the buttons know which Boxes the caller manages.
    spaceGrants: SpaceGrant[]
    hydrated: boolean

    hydrate: (workspaceId: number) => Promise<void>
    setLiveLinks: (links: AgentCallLink[]) => void
    setAgentOnline: (agentId: string, online: boolean) => void
    setAgentEngineBusy: (agentId: string, busy: boolean) => void
    setAgentSchedules: (schedules: AgentSchedule[]) => void
    requestSchedulesRefresh: () => void
    // The activation is already written in the database when this is called: it is an immediate
    // repaint, and realtime comes by after with the same value.
    _localActivateAgent: (id: string) => void
    _localDeactivateAgent: (id: string) => void
    _localUpdateSpace: (id: string, patch: Partial<Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end'>>) => void
    setSpaceGrants: (grants: SpaceGrant[]) => void
    // A Box the caller lost access to leaves the board with its coworkers, their sessions and any
    // panel open on one of them. Answers whether a coworker panel had to be closed.
    dropSpaces: (spaceIds: string[]) => boolean
    _realtimeInsertSpace: (space: SpacePublic) => void
    _realtimeUpdateSpace: (space: SpacePublic) => void
    _realtimeDeleteSpace: (id: string) => void
    _onAgentInsert: (agent: IsoAgent) => void
    _onAgentUpdate: (agent: IsoAgent) => void
    _onAgentDelete: (id: string) => void
    _onSessionInsert: (session: SessionEntry) => void
    _onSessionUpdate: (session: SessionEntry) => void
    _onSessionDelete: (sessionId: string) => void
    reconcileSessions: () => Promise<void>
    reconcileBoard: (workspaceId: number) => Promise<void>
    _recomputeAgentStatus: (agentId: string) => void
}

export const boardDataInitialState = {
    agents: [] as IsoAgent[],
    spaces: [] as SpacePublic[],
    sessions: [] as SessionEntry[],
    liveLinks: [] as AgentCallLink[],
    agentOnlineMap: {} as Record<string, boolean>,
    agentEngineBusyMap: {} as Record<string, boolean>,
    agentSchedules: [] as AgentSchedule[],
    schedulesRefreshKey: 0,
    spaceGrants: [] as SpaceGrant[],
    hydrated: false,
}

function readBoard(workspaceId: number) {
    return Promise.all([
        selectMany(boardDb, 'agents', BOARD_AGENT_COLUMNS, { workspace_id: workspaceId, kind: 'coworker' }),
        selectMany(boardDb, 'spaces', ['id', 'workspace_id', 'name', 'col_start', 'row_start', 'col_end', 'row_end', 'created_at', 'visibility', 'sidebar_order'] as const, { workspace_id: workspaceId }),
        selectMany(boardDb, 'space_members', ['space_id', 'user_id', 'access'] as const, { workspace_id: workspaceId }),
    ])
}

// What a row carries, the status aside: the board computes that one from the sessions.
function sameAgentRow(known: IsoAgent, read: IsoAgent) {
    return (
        known.name === read.name &&
        known.handle === read.handle &&
        known.description === read.description &&
        known.templateId === read.templateId &&
        known.position.col === read.position.col &&
        known.position.row === read.position.row &&
        known.spaceId === read.spaceId &&
        known.disabledAt === read.disabledAt &&
        known.disabledReason === read.disabledReason &&
        (known.sidebarOrder ?? null) === (read.sidebarOrder ?? null) &&
        JSON.stringify(known.look ?? null) === JSON.stringify(read.look ?? null)
    )
}

function sameSpaceRow(known: SpacePublic, read: SpacePublic) {
    return (Object.keys(read) as (keyof SpacePublic)[]).every(key => known[key] === read[key])
}

// The two channels of the board rejoin together after a drop: they share one read.
let boardReconcile: { workspaceId: number; done: Promise<void> } | null = null

// A write that changes nothing still recreates `sessions` / `agents`, and the whole right column (an
// AgentPanelChat mounted per agent visited, an AgentChat mounted per open conversation) renders again
// on that change of reference alone. So the store's mutations return {} while the value is the same.
function sameSession(a: SessionEntry, b: SessionEntry): boolean {
    return a.id === b.id && a.agentId === b.agentId && a.originAgentId === b.originAgentId && a.status === b.status && (a.limitResumesAt ?? null) === (b.limitResumesAt ?? null)
}

export const createBoardDataSlice: BoardSlice<BoardDataSlice> = (set, get) => ({
    ...boardDataInitialState,

    hydrate: async (workspaceId: number) => {
        const [agentsResult, spacesResult, grantsResult] = await readBoard(workspaceId)

        const dbAgents = (agentsResult.data ?? []).filter(sitsInABox).map(agentFromRow)
        const dbSpaces = spacesResult.data ?? []

        const agentIds = dbAgents.map(a => a.id)
        const dbSessions = (agentIds.length > 0 ? await fetchLiveSessions(boardDb, agentIds) : []) ?? []

        const onlineMap: Record<string, boolean> = {}
        for (const a of dbAgents) {
            onlineMap[a.id] = true
        }

        const agentsWithStatus = dbAgents.map(a => {
            const agentSessions = dbSessions.filter(s => s.agentId === a.id)
            return { ...a, status: computeAgentStatus(agentSessions, onlineMap[a.id] ?? true) }
        })

        set({ agents: agentsWithStatus, spaces: dbSpaces, sessions: dbSessions, spaceGrants: grantsResult.data ?? [], agentOnlineMap: onlineMap, hydrated: true })

        // The board shows first and the engine is asked after: a sweep that waits on a slow Box
        // would hold the whole board back for sessions that are, at worst, shown busy a moment
        // too long. Only a session still `working` by then is flipped, realtime may have moved it.
        void sweepZombieSessions(boardDb, dbSessions.map(session => ({ ...session })), findIdleSessionsAction).then(zombieIds => {
            if (zombieIds.length === 0) return
            const zombies = new Set(zombieIds)
            set(state => {
                const sessions = state.sessions.map(session => (zombies.has(session.id) && session.status === 'working' ? { ...session, status: 'idle' as const } : session))
                const agents = state.agents.map(a => {
                    const status = computeAgentStatus(sessions.filter(session => session.agentId === a.id), state.agentOnlineMap[a.id] ?? true, state.agentEngineBusyMap[a.id] ?? false)
                    return status === a.status ? a : { ...a, status }
                })
                return { sessions, agents }
            })
        })
    },

    setLiveLinks: links => {
        set(state => {
            // No render when nothing changed (the poll runs every 10 s).
            const prev = state.liveLinks
            if (prev.length === links.length && prev.every((p, i) => p.source === links[i].source && p.target === links[i].target)) {
                return {}
            }
            return { liveLinks: links }
        })
    },

    setAgentOnline: (agentId, online) => {
        set(state => ({
            agentOnlineMap: { ...state.agentOnlineMap, [agentId]: online },
        }))
        get()._recomputeAgentStatus(agentId)
    },

    setAgentSchedules: schedules => set({ agentSchedules: schedules }),
    requestSchedulesRefresh: () => set(state => ({ schedulesRefreshKey: state.schedulesRefreshKey + 1 })),

    setAgentEngineBusy: (agentId, busy) => {
        set(state => ({
            agentEngineBusyMap: { ...state.agentEngineBusyMap, [agentId]: busy },
        }))
        get()._recomputeAgentStatus(agentId)
    },

    _localActivateAgent: id => {
        set(state => ({
            agents: state.agents.map(a => (a.id === id ? { ...a, disabledAt: null, disabledReason: null } : a)),
        }))
    },

    _localDeactivateAgent: id => {
        set(state => ({
            agents: state.agents.map(a => (a.id === id ? { ...a, disabledAt: new Date().toISOString(), disabledReason: SWITCHED_OFF_BY_HAND } : a)),
        }))
    },

    _localUpdateSpace: (id, patch) => {
        set(state => ({
            spaces: state.spaces.map(s => (s.id === id ? { ...s, ...patch } : s)),
        }))
    },

    setSpaceGrants: grants => set({ spaceGrants: grants }),

    dropSpaces: spaceIds => {
        const dropped = new Set(spaceIds)
        const state = get()
        const goneAgents = new Set(state.agents.filter(agent => dropped.has(agent.spaceId)).map(agent => agent.id))
        if (!goneAgents.size && !state.spaces.some(space => dropped.has(space.id))) return false
        const closesPanel = !!state.selectedAgentId && goneAgents.has(state.selectedAgentId)
        set({
            spaces: state.spaces.filter(space => !dropped.has(space.id)),
            agents: state.agents.filter(agent => !goneAgents.has(agent.id)),
            sessions: state.sessions.filter(session => !goneAgents.has(session.agentId)),
            selectedSpaceId: state.selectedSpaceId && dropped.has(state.selectedSpaceId) ? null : state.selectedSpaceId,
            ...(closesPanel ? { selectedAgentId: null, agentFocusRequest: null } : {}),
        })
        return closesPanel
    },

    _realtimeInsertSpace: space => {
        // A Box born out of view does not exist for the user: the board frames what it holds now. Not
        // during a placement, where it already tells something else and the camera would move under
        // the cursor.
        const framing = !get().placingAgentId && !get().placement
        // The real Box replaces the onboarding placeholder: the first coworker's loader goes off.
        set(state => ({
            spaces: state.spaces.some(s => s.id === space.id) ? state.spaces : [...state.spaces, space],
            startingFirstAgent: false,
            ...(framing ? { recenterSignal: state.recenterSignal + 1 } : {}),
        }))
    },

    _realtimeUpdateSpace: space => {
        if (get()._resizingSpaceId === space.id || get()._movingSpaceId === space.id) return
        // A Box the board never loaded just opened to the caller (back to everyone, for instance):
        // its coworkers and grants are not in this row, the board is read again.
        if (!get().spaces.some(s => s.id === space.id)) {
            void get()
                .hydrate(space.workspace_id)
                .then(() => {
                    if (!get().placingAgentId && !get().placement) get().recenterBoard()
                })
            return
        }
        set(state => ({
            spaces: state.spaces.map(s => (s.id === space.id ? { ...s, ...space } : s)),
        }))
    },

    _realtimeDeleteSpace: id => {
        if (!get().spaces.some(s => s.id === id)) return
        set(state => ({
            spaces: state.spaces.filter(s => s.id !== id),
            selectedSpaceId: state.selectedSpaceId === id ? null : state.selectedSpaceId,
        }))
    },

    _onAgentInsert: agent => {
        const isNew = !get().agents.some(a => a.id === agent.id)
        set(state => ({
            agents: isNew ? [...state.agents, agent] : state.agents,
            agentOnlineMap: { ...state.agentOnlineMap, [agent.id]: true },
            // A coworker that appears (created, or dropped by a teammate) "lands" on the grid.
            ...(isNew ? { justPlacedAgentId: agent.id } : {}),
        }))
        get()._recomputeAgentStatus(agent.id)
        if (get().pendingSelectAgentId === agent.id) {
            set({ pendingSelectAgentId: null })
            get().openAgentChat(agent.id)
        }
        // The flag goes once the fall is over (a 1 s keyframe), so the animation does not play again
        // on the renders that follow (a status change, a selection…).
        if (isNew) {
            const id = agent.id
            setTimeout(() => {
                if (get().justPlacedAgentId === id) set({ justPlacedAgentId: null })
            }, 1200)
        }
    },

    _onAgentUpdate: agent => {
        const { sessions, agentOnlineMap } = get()
        const agentSessions = sessions.filter(s => s.agentId === agent.id)
        const status = computeAgentStatus(agentSessions, agentOnlineMap[agent.id] ?? true)
        // A status change while its Box moves would still carry the old place. The echo of a look
        // already sent would bring back the colour from before while another one waits to be sent.
        // A row whose look was left alone comes without it when the look is large (an unchanged
        // TOAST value is not sent): the board keeps the one it knows.
        set(state => ({
            agents: state.agents.map(a => {
                if (a.id !== agent.id) return a
                const updated = { ...agent, status, ...((agent.look === undefined || lookSaveIsPending(agent.id)) && { look: a.look }) }
                return state._movingSpaceId && a.spaceId === state._movingSpaceId ? { ...updated, position: a.position, spaceId: a.spaceId } : updated
            }),
        }))
    },

    _onAgentDelete: id => {
        if (!get().agents.some(a => a.id === id)) return
        set(state => ({
            agents: state.agents.filter(a => a.id !== id),
            sessions: state.sessions.filter(s => s.agentId !== id),
            selectedAgentId: state.selectedAgentId === id ? null : state.selectedAgentId,
            agentFocusRequest: state.agentFocusRequest?.agentId === id ? null : state.agentFocusRequest,
            agentFileFocus: state.agentFileFocus?.agentId === id ? null : state.agentFileFocus,
            agentDataFocus: state.agentDataFocus?.agentId === id ? null : state.agentDataFocus,
            agentSkillFocus: state.agentSkillFocus?.agentId === id ? null : state.agentSkillFocus,
            agentScheduleFocus: state.agentScheduleFocus?.agentId === id ? null : state.agentScheduleFocus,
            agentTriggerFocus: state.agentTriggerFocus?.agentId === id ? null : state.agentTriggerFocus,
            justPlacedAgentId: state.justPlacedAgentId === id ? null : state.justPlacedAgentId,
            placingAgentId: state.placingAgentId === id ? null : state.placingAgentId,
        }))
    },

    _onSessionInsert: session => {
        set(state => ({
            sessions: state.sessions.some(s => s.id === session.id) ? state.sessions : [...state.sessions, session],
        }))
        get()._recomputeAgentStatus(session.agentId)
    },

    _onSessionUpdate: session => {
        const known = get().sessions.find(s => s.id === session.id)
        if (known && sameSession(known, session)) return
        set(state => ({
            sessions: known ? state.sessions.map(s => (s.id === session.id ? session : s)) : [...state.sessions, session],
        }))
        get()._recomputeAgentStatus(session.agentId)
    },

    _onSessionDelete: sessionId => {
        const session = get().sessions.find(s => s.id === sessionId)
        if (!session) return
        set(state => ({
            sessions: state.sessions.filter(s => s.id !== sessionId),
        }))
        get()._recomputeAgentStatus(session.agentId)
    },

    // Missed realtime events cannot be replayed, so a resync takes the live set as the database has
    // it rather than patching memory: a session opened while the socket was down has to be able to
    // enter, and one that went idle has to leave. What moved while the read was in flight (the idle row
    // of a run that just ended, a local write) is newer than the read: written over, it kept a finished
    // conversation working until a reload (RER-1071).
    reconcileSessions: async () => {
        const agentIds = get().agents.map(a => a.id)
        if (agentIds.length === 0) return
        const before = new Map(get().sessions.map(s => [s.id, s]))
        const read = await fetchLiveSessions(boardDb, agentIds)
        if (!read) return
        set(state => {
            const movedDuringRead = (session: SessionEntry) => {
                const known = before.get(session.id)
                return !known || !sameSession(known, session)
            }
            const kept = state.sessions.filter(movedDuringRead)
            const keptIds = new Set(kept.map(s => s.id))
            const liveIds = new Set(state.sessions.map(s => s.id))
            const sessions = [...kept, ...read.filter(s => !keptIds.has(s.id) && (liveIds.has(s.id) || !before.has(s.id)))]
            const agents = state.agents.map(a => {
                const status = computeAgentStatus(sessions.filter(s => s.agentId === a.id), state.agentOnlineMap[a.id] ?? true, state.agentEngineBusyMap[a.id] ?? false)
                return status === a.status ? a : { ...a, status }
            })
            // The resync runs every time the tab comes back and almost always reads the same set.
            const unchangedSessions = state.sessions.length === sessions.length && state.sessions.every((s, i) => sameSession(s, sessions[i]))
            const unchangedAgents = agents.every((a, i) => a === state.agents[i])
            return { ...(unchangedSessions ? {} : { sessions }), ...(unchangedAgents ? {} : { agents }) }
        })
    },

    // Missed realtime events cannot be replayed (RER-531: a coworker created while a Mac slept with the
    // desktop app open never showed), so a rejoin reads the board again and applies the difference. What
    // moved while the read was in flight (a Realtime event, a local write) is newer than the read: a row
    // added, changed or removed meanwhile is left as it is now.
    reconcileBoard: workspaceId => {
        if (boardReconcile?.workspaceId === workspaceId) return boardReconcile.done
        const agentsBefore = new Map(get().agents.map(a => [a.id, a]))
        const spacesBefore = new Map(get().spaces.map(s => [s.id, s]))
        // A workspace switched meanwhile resets and reads its own board: this read is not for it.
        const stillOnWorkspace = () => {
            const { hydrated, agents, spaces } = get()
            return hydrated && agents.every(a => a.workspaceId === workspaceId) && spaces.every(s => s.workspace_id === workspaceId)
        }
        const done = readBoard(workspaceId)
            .then(([agentsResult, spacesResult, grantsResult]) => {
                if (agentsResult.error || spacesResult.error || grantsResult.error || !agentsResult.data || !spacesResult.data) return
                if (!stillOnWorkspace()) return
                const readAgents = agentsResult.data.filter(sitsInABox).map(agentFromRow)
                const readSpaces: SpacePublic[] = spacesResult.data
                const readAgentIds = new Set(readAgents.map(a => a.id))
                const readSpaceIds = new Set(readSpaces.map(s => s.id))

                const state = get()
                const missingSpaces = readSpaces.filter(s => !spacesBefore.has(s.id) && !state.spaces.some(known => known.id === s.id))
                if (missingSpaces.length > 0) set({ spaces: [...state.spaces, ...missingSpaces], startingFirstAgent: false })
                for (const space of readSpaces) {
                    const known = state.spaces.find(s => s.id === space.id)
                    const before = spacesBefore.get(space.id)
                    if (known && before && sameSpaceRow(before, known) && !sameSpaceRow(known, space)) state._realtimeUpdateSpace(space)
                }
                for (const id of spacesBefore.keys()) if (!readSpaceIds.has(id)) state._realtimeDeleteSpace(id)
                const readGrants = grantsResult.data ?? []
                if (JSON.stringify(readGrants) !== JSON.stringify(get().spaceGrants)) set({ spaceGrants: readGrants })

                let added = false
                for (const agent of readAgents) {
                    const known = get().agents.find(a => a.id === agent.id)
                    const before = agentsBefore.get(agent.id)
                    if (!known && !before) {
                        get()._onAgentInsert(agent)
                        added = true
                    } else if (known && before && sameAgentRow(before, known) && !sameAgentRow(known, agent)) {
                        get()._onAgentUpdate(agent)
                    }
                }
                for (const id of agentsBefore.keys()) if (!readAgentIds.has(id)) get()._onAgentDelete(id)
                if (added) void get().reconcileSessions()
            })
            .finally(() => {
                if (boardReconcile?.done === done) boardReconcile = null
            })
        boardReconcile = { workspaceId, done }
        return done
    },

    _recomputeAgentStatus: agentId => {
        const { sessions, agentOnlineMap, agentEngineBusyMap } = get()
        const agentSessions = sessions.filter(s => s.agentId === agentId)
        const newStatus = computeAgentStatus(agentSessions, agentOnlineMap[agentId] ?? true, agentEngineBusyMap[agentId] ?? false)
        set(state => {
            const known = state.agents.find(a => a.id === agentId)
            if (!known || known.status === newStatus) return {}
            return { agents: state.agents.map(a => (a.id === agentId ? { ...a, status: newStatus } : a)) }
        })
    },
})
