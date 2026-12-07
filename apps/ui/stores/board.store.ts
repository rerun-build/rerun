import { deleteAgentAction, duplicateAgentAction, moveAgentAction, renameAgentAction, setAgentLookAction } from '@/app/api/_actions/agent.actions'
import { BOX_MANAGE_ACTION_REASON, boxAccessFor, type BoxViewer, type SpaceGrant } from '@/lib/board/box-access'
import { duplicateAgentName } from '@/lib/copy-name'
import { startKickoffAction } from '@/app/api/_actions/chat.actions'
import type { KickoffResult } from '@/app/api/_services/kickoff.service'
import { createAgentWithSetupAction } from '@/app/api/_actions/services.actions'
import { findIdleSessionsAction } from '@/app/api/_actions/session.actions'
import { claimSpaceAction, deleteSpaceAction, renameSpaceAction } from '@/app/api/_actions/space.actions'
import { uploadCoworkerImageAction, wearCoworkerImageAction } from '@/app/api/_actions/coworker-image.actions'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import type { SpaceRect, SpaceSide } from '@/lib/board/space-layout'
import { installSharedAgentAction } from '@/app/api/_actions/agent-share.actions'
import { installTemplateAction } from '@/app/api/_actions/template.actions'
import { fireRerunConfetti } from '@/lib/confetti'
import { clearPendingKickoff, readPendingKickoff, readPendingKickoffs, savePendingKickoff, type PendingKickoff } from '@/lib/onboarding/pending-kickoff'
import { reportDuplicate, reportInstall, reportShareInstall } from '@/lib/templates/install-feedback'
import { track } from '@rerun/analytics/client'
import { toast } from 'sonner'
import type { ReactNode } from 'react'
import { refusalText, translated } from '@/lib/i18n/toast-text'
import { RefusalError } from '@/hooks/useErrorText'
import type { CoworkerImageRef, CoworkerLook, PinnedModel } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { createClient } from '@/supabase/client'
import { selectMany } from '@/supabase/supabase-helpers'
import { create } from 'zustand'
import type { AgentFocusTab, AgentLink, GridPosition, InteractionMode, IsoAgent, SessionEntry, SessionStatus, SpacePublic } from '../lib/board/types'
import type { SidebarOrderWrite } from '../lib/workspace-view'
import { SWITCHED_OFF_BY_HAND, agentFromRow, computeAgentStatus } from '../lib/board/types'
import { AGENT_SPAN, isPlaced } from '@/lib/board/iso'
import { fetchLiveSessions, sweepZombieSessions } from '@/lib/board/live-sessions'
import type { AgentSchedule } from '@/lib/board/next-runs'
import { sitsInABox } from '@/lib/agents/in-box'

// The Box a tile sits in is read off the board: an agent is drawn at its own col/row whatever
// Box owns it, so the geometry decides who has it.
function spaceAtPosition(spaces: SpacePublic[], pos: GridPosition) {
    return spaces.find(s => {
        const colMin = Math.min(s.col_start, s.col_end)
        const colMax = Math.max(s.col_start, s.col_end)
        const rowMin = Math.min(s.row_start, s.row_end)
        const rowMax = Math.max(s.row_start, s.row_end)
        return pos.col >= colMin && pos.col + (AGENT_SPAN - 1) <= colMax && pos.row >= rowMin && pos.row + (AGENT_SPAN - 1) <= rowMax
    })
}

// The board's own writes go straight to the database: a Box the caller only uses is refused here,
// before RLS would refuse it in silence.
function managesBoxes(state: { spaces: SpacePublic[]; spaceGrants: SpaceGrant[] }, viewer: BoxViewer, spaceIds: (string | null | undefined)[]) {
    return spaceIds.every(spaceId => boxAccessFor(viewer, spaceId ? state.spaces.find(s => s.id === spaceId) : undefined, state.spaceGrants) === 'manage')
}

export const BOX_REFUSAL_TOAST_ID = 'box-manage-refused'

export function refuseUnmanagedBox() {
    toast.error(refusalText({ error: BOX_MANAGE_ACTION_REASON, code: 'boxManagerOnly' }), { id: BOX_REFUSAL_TOAST_ID })
}

// Agent draft awaiting placement: the modal collects these fields, then placement mode starts.
// The agent is created (engine + DB) only at the drop, once the space is deduced from the tile.
export type PendingAgentDraft = { name: string; description?: string; serviceSlugs: string[]; kickoff?: string; model?: PinnedModel }

// What placement will drop: an agent from scratch, the agents captured in a template, or the
// single agent a share link carries.
type PlacementSource =
    | { kind: 'scratch'; draft: PendingAgentDraft }
    | { kind: 'template'; slug: string; title: string; again?: boolean }
    | { kind: 'share'; token: string; title: string }
    | { kind: 'duplicate'; agentId: string; title: string }

// Placement queue: one tile to drop per agent, in install order. Nothing is created before the
// last drop, so cancelling midway leaves no half-placed agent.
export type PlacementQueue = {
    source: PlacementSource
    labels: string[]
    placed: GridPosition[]
    // Locked at the first drop: a template installs into a single space. Set from the start when
    // the agent was asked from a Box.
    spaceId: string | null
    // Last tile dropped, creation in progress. The queue outlives that moment so the tiles already
    // dropped stay displayed until the real ones arrive through realtime.
    installing: boolean
}

// What can be created on the board, before it is known where: dropped on the grid in the 3D view,
// straight into a Box in the Simple view. `spaceId` is the Box a scratch coworker was asked from.
export type CreationRequest =
    | { kind: 'scratch'; draft: PendingAgentDraft; spaceId?: string | null }
    | { kind: 'template'; slug: string; title: string; agentNames: string[]; again?: boolean }
    | { kind: 'share'; token: string; agentName: string }
    | { kind: 'duplicate'; agentId: string; agentName: string; spaceId?: string | null }

// Where a creation goes: placed by hand on the 3D grid, or put by the server in a Box of the list. A
// workspace with no board at all (an organization's) has its first Box made by the server too.
export type CreationFrame = 'board' | 'list' | { boxesOnly: number }

export function placementLabel(queue: PlacementQueue): string {
    return queue.labels[queue.placed.length] ?? queue.labels[queue.labels.length - 1] ?? ''
}

type BoardState = {
    agents: IsoAgent[]
    spaces: SpacePublic[]
    sessions: SessionEntry[]
    liveLinks: AgentLink[]
    agentOnlineMap: Record<string, boolean>
    agentEngineBusyMap: Record<string, boolean>
    agentSchedules: AgentSchedule[]
    // Bumped by whoever just changed a schedule, so the board reloads them without waiting.
    schedulesRefreshKey: number
    mode: InteractionMode
    selectedAgentId: string | null
    agentFocusRequest: { agentId: string; tab: AgentFocusTab } | null
    agentFileFocus: { agentId: string; path: string } | null
    agentDataFocus: { agentId: string; table: string; view?: string } | null
    agentSkillFocus: { agentId: string; slug: string } | null
    agentScheduleFocus: { agentId: string; slug: string } | null
    justPlacedAgentId: string | null
    // Which rectangle is lit on the board. A Box has no panel of its own: what it holds, the whole
    // workspace holds, and that lives in the dialogs of the workspace menu.
    selectedSpaceId: string | null
    placingAgentId: string | null
    placement: PlacementQueue | null
    creationFrame: CreationFrame
    // A creation asked from the Simple view in a workspace with several Boxes: it waits for one.
    boxChoice: CreationRequest | null
    startingFirstAgent: boolean
    pendingSelectAgentId: string | null
    pendingOpenSession: { agentId: string; sessionId: string; runId: string | null; title?: string; messageId?: string } | null
    _resizingSpaceId: string | null
    // The Box whose move is still being written: realtime must not bring it back, nor its agents.
    _movingSpaceId: string | null
    hydrated: boolean
    recenterSignal: number
    cameraFocus: { agentId: string; nonce: number } | null

    hydrate: (workspaceId: number) => Promise<void>
    reset: () => void
    beginAgentPlacement: (draft: PendingAgentDraft, spaceId?: string | null) => void
    beginTemplatePlacement: (template: { slug: string; title: string; agentNames: string[]; again?: boolean }) => void
    beginAgentSharePlacement: (share: { token: string; agentName: string }) => void
    beginAgentDuplicatePlacement: (agent: { agentId: string; agentName: string }) => void
    setCreationFrame: (frame: CreationFrame) => void
    requestCreation: (request: CreationRequest, viewer: BoxViewer) => void
    chooseBox: (spaceId: string | null, viewer: BoxViewer) => void
    placeInBox: (request: CreationRequest, spaceId: string, viewer: BoxViewer) => Promise<void>
    setStartingFirstAgent: (v: boolean) => void
    finalizeAgentCreation: (agentId: string, description?: string, kickoff?: string) => void
    sendPendingKickoff: (agentId?: string) => Promise<{ agentId: string; sessionId: string } | null>
    setPendingOpenSession: (open: { agentId: string; sessionId: string; runId: string | null; title?: string; messageId?: string }) => void
    clearPendingOpenSession: () => void
    pushPlacement: (pos: GridPosition, spaceId: string | null) => { positions: GridPosition[]; done: boolean } | null
    confirmPlacement: (pos: GridPosition, viewer: BoxViewer) => void
    cancelPlacement: () => void
    moveAgent: (id: string, pos: GridPosition, spaceId: string | undefined, viewer: BoxViewer) => void
    // `sidebarOrder`: where it lands in its new Box in the Simple view's list, at its end without it.
    moveAgentToBox: (id: string, spaceId: string, viewer: BoxViewer, sidebarOrder?: number) => void
    // The Simple view's list: the writes `sidebarOrderWrites` gives, for Boxes or for coworkers.
    orderSpaces: (writes: SidebarOrderWrite[], viewer: BoxViewer) => void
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
    setLiveLinks: (links: AgentLink[]) => void
    setAgentOnline: (agentId: string, online: boolean) => void
    setAgentEngineBusy: (agentId: string, busy: boolean) => void
    setAgentSchedules: (schedules: AgentSchedule[]) => void
    requestSchedulesRefresh: () => void
    selectAgent: (id: string | null) => void
    openAgentChat: (id: string) => void
    openAgentFile: (agentId: string, path: string) => void
    clearAgentFileFocus: () => void
    openAgentData: (agentId: string, table: string, view?: string) => void
    clearAgentDataFocus: () => void
    openAgentSkill: (agentId: string, slug: string) => void
    clearAgentSkillFocus: () => void
    openAgentSchedule: (agentId: string, slug: string) => void
    clearAgentScheduleFocus: () => void
    openAgentSettings: (id: string) => void
    openAgentTab: (id: string, tab: AgentFocusTab) => void
    selectAgentWhenReady: (id: string) => void
    clearAgentFocus: () => void
    selectSpace: (id: string | null) => void
    recenterBoard: () => void
    // Selects the agent (on a given tab if asked) and centres the camera on its tile.
    focusAgentOnBoard: (id: string, tab?: AgentFocusTab) => void
    setMode: (mode: InteractionMode) => void
    // `from`: the created Box lands on that face of the source Box, instead of being stacked at the bottom.
    // A member manages the Box they create: their grant is written here before realtime brings it,
    // so the new Box opens its controls the moment it lands.
    claimSpace: (workspaceId: number, name: string, from?: { spaceId: string; side: SpaceSide }, viewer?: BoxViewer) => Promise<void>
    updateSpace: (id: string, patch: Partial<Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end' | 'name'>>, viewer: BoxViewer) => void
    moveSpace: (id: string, rect: SpaceRect, viewer: BoxViewer) => void
    // The activation is already written to the database when this is called: this is an immediate
    // repaint, realtime will come back with the same value.
    _localActivateAgent: (id: string) => void
    _localDeactivateAgent: (id: string) => void
    _localUpdateSpace: (id: string, patch: Partial<Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end'>>) => void
    _setResizingSpaceId: (id: string | null) => void
    renameSpace: (id: string, name: string, viewer: BoxViewer) => void
    deleteSpace: (id: string, viewer: BoxViewer) => void
    // The caller's own `space_members` rows (every row of the workspace for an admin, as RLS returns
    // them). Read with the board so the buttons know which Boxes the caller manages.
    spaceGrants: SpaceGrant[]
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

const supabase = createClient()

function readBoard(workspaceId: number) {
    return Promise.all([
        selectMany(supabase, 'agents', ['id', 'name', 'handle', 'description', 'template_id', 'status', 'col', 'row', 'workspace_id', 'space_id', 'created_at', 'disabled_at', 'disabled_reason', 'sidebar_order', 'look'] as const, { workspace_id: workspaceId, kind: 'coworker' }),
        selectMany(supabase, 'spaces', ['id', 'workspace_id', 'name', 'col_start', 'row_start', 'col_end', 'row_end', 'created_at', 'visibility', 'sidebar_order'] as const, { workspace_id: workspaceId }),
        selectMany(supabase, 'space_members', ['space_id', 'user_id', 'access'] as const, { workspace_id: workspaceId }),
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

// Single-flight on the kickoff send, per agent: closing the wizard and the catch-up at boot can
// overlap, and the localStorage entry is only cleared after the response. A single send shared
// between agents made an agent created right after another open the first one's conversation,
// and its own kickoff never left.
const kickoffsInFlight = new Map<string, Promise<KickoffResult>>()

// A colour dragged across the picker changes a look many times a second: the board wears each one at
// once, the server gets the last one when the hand rests. A failure puts back the look from before.
const LOOK_SAVE_DELAY_MS = 400
const pendingLookSaves = new Map<string, { timer: ReturnType<typeof setTimeout>; previous: CoworkerLook | null }>()

// A Box resized on the board is drawn at its new size while the hand moves: the size it had when the
// drag started is the one a failed save puts back.
type BoxRect = Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end'>
const resizeOrigins = new Map<string, BoxRect>()

function deliverKickoff(pending: PendingKickoff): Promise<KickoffResult> {
    const inFlight = kickoffsInFlight.get(pending.agentId)
    if (inFlight) return inFlight
    track('agent_run_started', { agent_id: pending.agentId })
    // A dropped connection rejects the action instead of answering: the same transient failure
    // as an unreachable engine, so the entry stays for the replay at boot.
    const delivery = startKickoffAction(pending.agentId, { kickoff: pending.kickoff, description: pending.description })
        .catch((err: unknown): KickoffResult => ({ ok: false, error: err instanceof Error ? err.message : 'Kickoff failed', agentGone: false }))
        .finally(() => kickoffsInFlight.delete(pending.agentId))
    kickoffsInFlight.set(pending.agentId, delivery)
    return delivery
}

// A write that changes nothing still recreates `sessions` / `agents`, and the whole right column
// (an AgentPanelChat mounted per visited agent, an AgentChat per open conversation) re-renders on
// that reference change alone. Store mutations therefore return {} while the value is identical.
function sameSession(a: SessionEntry, b: SessionEntry): boolean {
    return a.id === b.id && a.agentId === b.agentId && a.originAgentId === b.originAgentId && a.status === b.status && (a.limitResumesAt ?? null) === (b.limitResumesAt ?? null)
}

const initialState = {
    agents: [] as IsoAgent[],
    spaces: [] as SpacePublic[],
    sessions: [] as SessionEntry[],
    liveLinks: [] as AgentLink[],
    agentOnlineMap: {} as Record<string, boolean>,
    agentEngineBusyMap: {} as Record<string, boolean>,
    agentSchedules: [] as AgentSchedule[],
    schedulesRefreshKey: 0,
    mode: 'select' as InteractionMode,
    selectedAgentId: null,
    agentFocusRequest: null,
    agentFileFocus: null as { agentId: string; path: string } | null,
    agentDataFocus: null as { agentId: string; table: string; view?: string } | null,
    agentSkillFocus: null as { agentId: string; slug: string } | null,
    agentScheduleFocus: null as { agentId: string; slug: string } | null,
    justPlacedAgentId: null,
    selectedSpaceId: null,
    placingAgentId: null,
    placement: null as PlacementQueue | null,
    boxChoice: null as CreationRequest | null,
    startingFirstAgent: false,
    pendingSelectAgentId: null as string | null,
    pendingOpenSession: null as { agentId: string; sessionId: string; runId: string | null; title?: string; messageId?: string } | null,
    _resizingSpaceId: null,
    _movingSpaceId: null,
    spaceGrants: [] as SpaceGrant[],
    hydrated: false,
}

type Creator = Pick<BoardState, 'finalizeAgentCreation' | 'selectAgentWhenReady'>

// Creates what a placement or a Box picked in the list holds, in `space`. `positions` are the cells
// dropped on the grid; without them the server finds free ones, and a full Box leaves the coworker
// unplaced, listed, for the 3D view to offer a spot.
async function createFromSource(store: Creator, source: PlacementSource, space: Pick<SpacePublic, 'id' | 'workspace_id'>, positions: GridPosition[] | null): Promise<void> {
    const position = positions?.[0]
    try {
        if (source.kind === 'scratch') {
            const draft = source.draft
            const res = await createAgentWithSetupAction({ serviceSlugs: draft.serviceSlugs, name: draft.name, description: draft.description, workspaceId: space.workspace_id as number, spaceId: space.id, col: position?.col, row: position?.row, model: draft.model })
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.addFailed'), { description: refusalText(res) })
                return
            }
            // The plan caps active agents, not created ones: this one is complete but will not run until a
            // slot frees up.
            if (!res.active) toast.warning(translated('builder.boardToasts.createdInactive', { name: draft.name }), { description: translated('builder.boardToasts.createdInactiveHint') })
            store.finalizeAgentCreation(res.agentId, draft.description, draft.kickoff)
            return
        }

        if (source.kind === 'share') {
            const res = await installSharedAgentAction({ token: source.token, spaceId: space.id, position })
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.addFailed'), { description: refusalText(res) })
                return
            }
            track('agent_share_installed', { inactive: res.inactive })
            reportShareInstall(res)
            store.selectAgentWhenReady(res.agentId)
            return
        }

        if (source.kind === 'duplicate') {
            const res = await duplicateAgentAction({ agentId: source.agentId, spaceId: space.id, position })
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.duplicateFailed'), { description: refusalText(res) })
                return
            }
            track('agent_duplicated', { schedules: res.schedules.length, triggers: res.triggers.length })
            reportDuplicate(res)
            store.selectAgentWhenReady(res.agentId)
            return
        }

        const res = await installTemplateAction({ slug: source.slug, spaceId: space.id, positions: positions ?? undefined, again: source.again })
        if (!res.ok) {
            toast.error(translated('builder.boardToasts.importFailed'), { description: refusalText(res) })
            return
        }
        track('template_import_completed', { slug: source.slug, imported: res.imported, failed: res.failed.length })
        reportInstall(res, source.title)
        if (res.agentIds[0]) store.selectAgentWhenReady(res.agentIds[0])
    } catch (err) {
        // An agent created from scratch takes a single call: we say the add failed. An import is longer
        // and can die in flight (timeout, deploy) after placing part of the batch, so we say so rather
        // than invite re-importing on top.
        if (source.kind === 'scratch') toast.error(translated('builder.boardToasts.addFailed'), { description: translated('builder.boardToasts.checkConnection') })
        else toast.error(translated('builder.boardToasts.importInterrupted'), { description: err instanceof Error ? err.message : translated('builder.boardToasts.importInterruptedHint') })
    }
}

// Two creations asked together in a workspace without a Box share the one the first of them claims.
let firstBoxClaim: ReturnType<typeof claimSpaceAction> | null = null

async function createInFirstBox(store: Creator, request: CreationRequest, workspaceId: number): Promise<void> {
    firstBoxClaim ??= claimSpaceAction({ workspaceId }).finally(() => {
        firstBoxClaim = null
    })
    const claim = await firstBoxClaim.catch(() => null)
    if (!claim?.ok) {
        toast.error(translated('builder.boardToasts.addFailed'), claim ? { description: refusalText(claim) } : undefined)
        return
    }
    await createFromSource(store, sourceOf(request), { id: claim.spaceId, workspace_id: workspaceId }, null)
}

function sourceOf(request: CreationRequest): PlacementSource {
    if (request.kind === 'scratch') return { kind: 'scratch', draft: request.draft }
    if (request.kind === 'template') return { kind: 'template', slug: request.slug, title: request.title, again: request.again }
    if (request.kind === 'share') return { kind: 'share', token: request.token, title: request.agentName }
    return { kind: 'duplicate', agentId: request.agentId, title: request.agentName }
}

export const useBoardStore = create<BoardState>((set, get) => ({
    ...initialState,
    // Outside initialState on purpose: a counter that reset() brought back to 0 would read as a new
    // order on the grid side, which only compares values.
    recenterSignal: 0,
    cameraFocus: null,
    // Outside initialState too: HomeContent sets it from the frame on screen and the workspace, and a
    // reset on a workspace switch must not drop it before that effect runs again.
    creationFrame: 'board',

    reset: () => set({ ...initialState }),

    hydrate: async (workspaceId: number) => {
        const [agentsResult, spacesResult, grantsResult] = await readBoard(workspaceId)

        const dbAgents = (agentsResult.data ?? []).filter(sitsInABox).map(agentFromRow)
        const dbSpaces = spacesResult.data ?? []

        const agentIds = dbAgents.map(a => a.id)
        const dbSessions = (agentIds.length > 0 ? await fetchLiveSessions(supabase, agentIds) : []) ?? []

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
        void sweepZombieSessions(supabase, dbSessions.map(session => ({ ...session })), findIdleSessionsAction).then(zombieIds => {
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

    beginAgentPlacement: (draft, spaceId = null) => {
        set({ placement: { source: { kind: 'scratch', draft }, labels: [draft.name], placed: [], spaceId, installing: false }, selectedAgentId: null, selectedSpaceId: null })
    },

    beginTemplatePlacement: template => {
        set({ placement: { source: { kind: 'template', slug: template.slug, title: template.title, again: template.again }, labels: template.agentNames, placed: [], spaceId: null, installing: false }, selectedAgentId: null, selectedSpaceId: null })
    },

    // A share link carries one agent, so a single tile: the queue closes at the first drop.
    beginAgentSharePlacement: share => {
        set({ placement: { source: { kind: 'share', token: share.token, title: share.agentName }, labels: [share.agentName], placed: [], spaceId: null, installing: false }, selectedAgentId: null, selectedSpaceId: null })
    },

    // A copy is a single tile, like a share. The name shown on the ghost is the one the server will
    // really give the copy: it is the only place the user reads it before it exists.
    beginAgentDuplicatePlacement: agent => {
        set({
            placement: { source: { kind: 'duplicate', agentId: agent.agentId, title: agent.agentName }, labels: [duplicateAgentName(agent.agentName)], placed: [], spaceId: null, installing: false },
            selectedAgentId: null,
            selectedSpaceId: null,
        })
    },

    setCreationFrame: creationFrame => set({ creationFrame }),

    // The one way in for anything created: the grid's placement queue in the 3D view, a Box in the
    // Simple view. There, a coworker asked from a Box goes to it (a copy to its original's), a
    // workspace with a single Box the caller manages uses it, and with several the caller picks one
    // (BoxPickerDialog). A workspace without any Box yet draws its first one on the grid, as the board
    // does: the placement takes the screen, and the list comes back once the Box has landed.
    requestCreation: (request, viewer) => {
        const frame = get().creationFrame
        if (typeof frame === 'object' && get().spaces.length === 0) {
            void createInFirstBox(get(), request, frame.boxesOnly)
            return
        }
        if (frame === 'board' || get().spaces.length === 0) {
            if (request.kind === 'scratch') get().beginAgentPlacement(request.draft, request.spaceId ?? null)
            else if (request.kind === 'template') get().beginTemplatePlacement(request)
            else if (request.kind === 'share') get().beginAgentSharePlacement(request)
            else get().beginAgentDuplicatePlacement(request)
            return
        }
        const asked = request.kind === 'scratch' || request.kind === 'duplicate' ? request.spaceId : null
        if (asked) {
            void get().placeInBox(request, asked, viewer)
            return
        }
        const manageable = get().spaces.filter(space => managesBoxes(get(), viewer, [space.id]))
        if (manageable.length === 0) {
            refuseUnmanagedBox()
            return
        }
        if (manageable.length === 1) {
            void get().placeInBox(request, manageable[0].id, viewer)
            return
        }
        set({ boxChoice: request })
    },

    chooseBox: (spaceId, viewer) => {
        const request = get().boxChoice
        set({ boxChoice: null })
        if (request && spaceId) void get().placeInBox(request, spaceId, viewer)
    },

    placeInBox: async (request, spaceId, viewer) => {
        const space = get().spaces.find(s => s.id === spaceId)
        if (!space) return
        if (!managesBoxes(get(), viewer, [space.id])) {
            refuseUnmanagedBox()
            return
        }
        await createFromSource(get(), sourceOf(request), space, null)
    },

    setStartingFirstAgent: v => {
        set({ startingFirstAgent: v })
    },

    finalizeAgentCreation: (agentId, description, kickoff) => {
        // The first message (kickoff) is sent server-side through sendPendingKickoff: parked in
        // localStorage until a send succeeds, to survive a reload (replayed at boot by HomeContent). We
        // send right away and open the agent's panel. Services that need secrets are configured
        // afterwards in the panel's Services tab (reminder dot on the tab).
        if (kickoff || description) savePendingKickoff({ agentId, kickoff, description })
        // The logo rain greets the agent that really lands, not the drop on the ghost block: in
        // onboarding, that one is followed by account creation and payment.
        void fireRerunConfetti()
        get().openAgentChat(agentId)
        void get().sendPendingKickoff(agentId)
    },

    sendPendingKickoff: async agentId => {
        const pending = agentId ? [readPendingKickoff(agentId)].filter(entry => entry !== null) : readPendingKickoffs()
        const sent = await Promise.all(
            pending.map(async entry => {
                const res = await deliverKickoff(entry)
                if (!res.ok) {
                    track('agent_run_failed', { error_type: res.agentGone ? 'agent_gone' : 'kickoff_error' })
                    // Target gone (agent deleted, orphan draft): no point replaying at boot.
                    // On a transient error (engine unreachable), keep the entry for the catch-up.
                    if (res.agentGone) clearPendingKickoff(entry.agentId)
                    return null
                }
                clearPendingKickoff(entry.agentId)
                return { agentId: entry.agentId, sessionId: res.sessionId, runId: res.runId }
            })
        )
        // Set once, on the returned kickoff: boot selects that agent, whatever order the sends answered in.
        const opened = sent.filter(result => result !== null).at(-1)
        if (!opened) return null
        set({ pendingOpenSession: opened })
        return { agentId: opened.agentId, sessionId: opened.sessionId }
    },

    setPendingOpenSession: open => {
        set({ pendingOpenSession: open })
    },

    clearPendingOpenSession: () => {
        set({ pendingOpenSession: null })
    },

    // Pushes a drop onto the queue and says whether it is complete. Creates nothing: the caller knows
    // whether the board has a real space (creation) or only onboarding's ghost block (draft parked
    // until the return from payment).
    pushPlacement: (pos, spaceId) => {
        const { placement } = get()
        if (!placement || placement.installing) return null
        // A template installs into a single space: later drops are bounded to the first.
        if (placement.spaceId && spaceId && placement.spaceId !== spaceId) return null

        const placed = [...placement.placed, pos]
        const done = placed.length >= placement.labels.length
        set({ placement: { ...placement, placed, spaceId: spaceId ?? placement.spaceId, installing: done } })
        return { positions: placed, done }
    },

    confirmPlacement: (pos, viewer) => {
        const { placingAgentId, placement, spaces } = get()

        // Queue in progress: the space is deduced from the tile, and creation only happens at the last drop.
        if (placement) {
            const space = spaceAtPosition(spaces, pos)
            if (!space) return // tile outside any space (the ghost was red)
            if (!managesBoxes(get(), viewer, [space.id])) {
                refuseUnmanagedBox()
                return
            }

            const step = get().pushPlacement(pos, space.id)
            if (!step?.done) return

            const source = placement.source
            ;(async () => {
                try {
                    await createFromSource(get(), source, space, step.positions)
                } finally {
                    set({ placement: null })
                }
            })()
            return
        }

        // Legacy: reposition an agent already created but not placed.
        if (!placingAgentId) return

        // Nothing bounds this drop to the origin Box: without re-setting membership with the anchor, an
        // agent dropped elsewhere would stay owned by the Box it just left.
        const target = spaceAtPosition(get().spaces, pos)
        if (!target) return
        if (!managesBoxes(get(), viewer, [target.id])) {
            refuseUnmanagedBox()
            return
        }

        set(state => ({
            agents: state.agents.map(a => (a.id === placingAgentId ? { ...a, position: pos, spaceId: target.id } : a)),
            placingAgentId: null,
        }))
        supabase.from('agents').update<Database['public']['Tables']['agents']['Update']>({ col: pos.col, row: pos.row, space_id: target.id }).eq('id', placingAgentId).then()
    },

    cancelPlacement: () => {
        const { placingAgentId, placement } = get()

        // Queue: nothing was created before the last drop, so the whole batch is simply dropped.
        if (placement) {
            set({ placement: null })
            return
        }

        if (!placingAgentId) return

        supabase.from('agents').delete().eq('id', placingAgentId).then()

        set({ placingAgentId: null })
    },

    // Dropping an agent in another Box moves it there: same workspace, same machine, same folder
    // on the engine, only the rectangle it is drawn in changes. The composite foreign key on
    // (space_id, workspace_id) is what stops a crafted call from parking it in someone else's Box.
    moveAgent: (id, pos, spaceId, viewer) => {
        const previous = get().agents.find(a => a.id === id)
        // The board also carries containers that are not Boxes, like onboarding's ghost block: their id
        // has no business in space_id.
        const target = spaceId && get().spaces.some(s => s.id === spaceId) ? spaceId : undefined
        if (!managesBoxes(get(), viewer, [previous?.spaceId, target ?? previous?.spaceId])) {
            refuseUnmanagedBox()
            return
        }

        // In another Box its rank in the Simple view's list means nothing: it joins the end of the new one.
        const changesBox = !!target && target !== previous?.spaceId
        set(state => ({
            agents: state.agents.map(a => (a.id === id ? { ...a, position: pos, spaceId: target ?? a.spaceId, ...(changesBox && { sidebarOrder: null }) } : a)),
        }))

        const patch: Database['public']['Tables']['agents']['Update'] = target ? { col: pos.col, row: pos.row, space_id: target, ...(changesBox && { sidebar_order: null }) } : { col: pos.col, row: pos.row }
        supabase
            .from('agents')
            .update<Database['public']['Tables']['agents']['Update']>(patch)
            .eq('id', id)
            .then(({ error }) => {
                if (!error || !previous) return
                // A refusal by the foreign key or the policy emits no realtime: without this rollback the tile
                // would stay parked in a Box it never arrived in. We only roll back if nothing moved since.
                set(state => ({
                    agents: state.agents.map(a => (a.id === id && a.position.col === pos.col && a.position.row === pos.row ? { ...a, position: previous.position, spaceId: previous.spaceId, sidebarOrder: previous.sidebarOrder } : a)),
                }))
                toast.error(translated('builder.boardToasts.moveAgentFailed'))
            })
    },

    moveAgentToBox: (id, spaceId, viewer, sidebarOrder) => {
        if (!managesBoxes(get(), viewer, [get().agents.find(a => a.id === id)?.spaceId, spaceId])) {
            refuseUnmanagedBox()
            return
        }
        // No optimism: the server picks the free cell, and announcing it before knowing it would make
        // the tile jump twice.
        moveAgentAction({ agentId: id, spaceId, sidebarOrder }).then(res => {
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.moveAgentFailed'), { description: refusalText(res) })
                return
            }
            set(state => ({ agents: state.agents.map(a => (a.id === id ? { ...a, spaceId, position: res.position, sidebarOrder: sidebarOrder ?? null } : a)) }))
        })
    },

    orderSpaces: (writes, viewer) => {
        if (writes.length === 0) return
        if (!managesBoxes(get(), viewer, writes.map(write => write.id))) {
            refuseUnmanagedBox()
            return
        }
        const previous = new Map(get().spaces.map(space => [space.id, space.sidebar_order ?? null]))
        const next = new Map(writes.map(write => [write.id, write.order]))
        set(state => ({ spaces: state.spaces.map(space => (next.has(space.id) ? { ...space, sidebar_order: next.get(space.id) } : space)) }))
        Promise.all(writes.map(write => supabase.from('spaces').update<Database['public']['Tables']['spaces']['Update']>({ sidebar_order: write.order }).eq('id', write.id))).then(results => {
            if (!results.some(result => result.error)) return
            set(state => ({ spaces: state.spaces.map(space => (next.has(space.id) && space.sidebar_order === next.get(space.id) ? { ...space, sidebar_order: previous.get(space.id) ?? null } : space)) }))
            toast.error(translated('builder.boardToasts.moveBoxFailed'))
        })
    },

    orderAgents: (writes, viewer) => {
        if (writes.length === 0) return
        const agents = get().agents
        if (!managesBoxes(get(), viewer, writes.map(write => agents.find(agent => agent.id === write.id)?.spaceId))) {
            refuseUnmanagedBox()
            return
        }
        const previous = new Map(agents.map(agent => [agent.id, agent.sidebarOrder ?? null]))
        const next = new Map(writes.map(write => [write.id, write.order]))
        set(state => ({ agents: state.agents.map(agent => (next.has(agent.id) ? { ...agent, sidebarOrder: next.get(agent.id) } : agent)) }))
        Promise.all(writes.map(write => supabase.from('agents').update<Database['public']['Tables']['agents']['Update']>({ sidebar_order: write.order }).eq('id', write.id))).then(results => {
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
        supabase.from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ status }).eq('id', sessionId).then()
        const session = get().sessions.find(s => s.id === sessionId)
        if (session) {
            set(state => ({
                sessions: state.sessions.map(s => (s.id === sessionId ? { ...s, status } : s)),
            }))
            get()._recomputeAgentStatus(session.agentId)
        }
    },

    // The status guard mirrors clearSessionAlert's: a session that went back to `working` between the
    // list render and the confirmation belongs to its run, not to the read receipt.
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

        supabase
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

    setLiveLinks: links => {
        set(state => {
            // Avoids a re-render if nothing changed (the poll runs every 10 s).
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

    selectAgent: id => {
        set(state => ({
            selectedAgentId: id,
            agentFileFocus: state.agentFileFocus?.agentId === id ? state.agentFileFocus : null,
            agentDataFocus: state.agentDataFocus?.agentId === id ? state.agentDataFocus : null,
            agentSkillFocus: state.agentSkillFocus?.agentId === id ? state.agentSkillFocus : null,
            agentScheduleFocus: state.agentScheduleFocus?.agentId === id ? state.agentScheduleFocus : null,
        }))
    },

    // Selects an agent and sets a transient signal so the panel opens on the requested tab whatever
    // the active tab (consumed and cleared by AgentPanel).
    openAgentChat: id => {
        get().openAgentTab(id, 'chat')
    },

    openAgentSettings: id => {
        get().openAgentTab(id, 'settings')
    },

    openAgentTab: (id, tab) => {
        set({ selectedAgentId: id, selectedSpaceId: null, agentFocusRequest: { agentId: id, tab }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null })
    },

    // File links in chat address the engine's absolute filesystem. The renderer strips that
    // prefix and sends the app-level agent id here, so the Files tab can use its authenticated
    // server actions rather than exposing an engine path to the browser.
    openAgentFile: (agentId, path) => {
        set({ selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentFileFocus: { agentId, path } })
    },

    // Where a table card in chat leads. Same contract as openAgentFile: the panel owns its tabs, so
    // this is the transient signal asking it to land on the Database tab, on that table.
    openAgentData: (agentId, table, view) => {
        set({ selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: null, agentFileFocus: null, agentSkillFocus: null, agentScheduleFocus: null, agentDataFocus: { agentId, table, view } })
    },

    // Where the View of an applied skill proposal leads. The tab still travels through
    // agentFocusRequest, so this only carries which skill the list must drill into.
    openAgentSkill: (agentId, slug) => {
        set({ selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: { agentId, tab: 'skills' }, agentFileFocus: null, agentDataFocus: null, agentScheduleFocus: null, agentSkillFocus: { agentId, slug } })
    },

    // Same contract as openAgentSkill, for the editor of one routine in the Scheduled tab.
    openAgentSchedule: (agentId, slug) => {
        set({ selectedAgentId: agentId, selectedSpaceId: null, agentFocusRequest: { agentId, tab: 'scheduled' }, agentFileFocus: null, agentDataFocus: null, agentSkillFocus: null, agentScheduleFocus: { agentId, slug } })
    },

    // A template import returns the created ids server-side, but the tiles only arrive through
    // realtime: selecting right away would open the panel on an agent the store does not know yet.
    // The id is parked and the realtime insert consumes it.
    selectAgentWhenReady: id => {
        if (get().agents.some(a => a.id === id)) {
            get().openAgentChat(id)
            return
        }
        set({ pendingSelectAgentId: id })
    },

    clearAgentFocus: () => {
        set({ agentFocusRequest: null })
    },

    clearAgentFileFocus: () => {
        set({ agentFileFocus: null })
    },

    clearAgentDataFocus: () => {
        set({ agentDataFocus: null })
    },

    clearAgentSkillFocus: () => {
        set({ agentSkillFocus: null })
    },

    clearAgentScheduleFocus: () => {
        set({ agentScheduleFocus: null })
    },

    selectSpace: id => {
        set({ selectedSpaceId: id })
    },

    setMode: mode => {
        set({ mode, selectedSpaceId: null })
    },

    recenterBoard: () => {
        set(state => ({ recenterSignal: state.recenterSignal + 1 }))
    },

    focusAgentOnBoard: (id, tab) => {
        if (tab) get().openAgentTab(id, tab)
        else get().selectAgent(id)
        set(state => ({ cameraFocus: { agentId: id, nonce: (state.cameraFocus?.nonce ?? 0) + 1 } }))
    },

    claimSpace: async (workspaceId, name, from, viewer) => {
        const result = await claimSpaceAction({ workspaceId, name: name.trim() || null, from })
        if (!result.ok) throw new RefusalError(result)
        const userId = viewer?.userId
        if (!userId || viewer.role !== 'member') return
        set(state => ({
            spaceGrants: [...state.spaceGrants.filter(row => row.space_id !== result.spaceId || row.user_id !== userId), { space_id: result.spaceId, user_id: userId, access: 'manage' }],
        }))
    },

    updateSpace: (id, patch, viewer) => {
        if (!managesBoxes(get(), viewer, [id])) {
            refuseUnmanagedBox()
            return
        }
        const current = get().spaces.find(s => s.id === id)
        const origin = current && { ...current, ...resizeOrigins.get(id) }
        resizeOrigins.delete(id)
        set(state => ({
            spaces: state.spaces.map(s => (s.id === id ? { ...s, ...patch } : s)),
        }))
        supabase
            .from('spaces')
            .update<Database['public']['Tables']['spaces']['Update']>(patch)
            .eq('id', id)
            .then(({ error }) => {
                if (!error) return
                const keys = Object.keys(patch) as (keyof typeof patch)[]
                // A Box changed again in the meantime keeps what it was changed to.
                if (origin) set(state => ({ spaces: state.spaces.map(s => (s.id === id && keys.every(key => s[key] === patch[key]) ? { ...s, ...Object.fromEntries(keys.map(key => [key, origin[key]])) } : s)) }))
                toast.error(translated('builder.boardToasts.resizeBoxFailed'), { description: translated('builder.boardToasts.checkConnection') })
            })
    },

    // An agent is drawn at its own col/row, not relative to its Box: moving the Box means translating
    // each of its placed agents by the same step. The browser has no transaction, so a failure midway
    // rewrites everyone's old place instead of leaving agents outside their Box.
    moveSpace: (id, rect, viewer) => {
        const before = get().spaces.find(s => s.id === id)
        if (!before) return
        if (!managesBoxes(get(), viewer, [id])) {
            refuseUnmanagedBox()
            return
        }
        const from: SpaceRect = { col_start: before.col_start, row_start: before.row_start, col_end: before.col_end, row_end: before.row_end }
        const delta = { col: rect.col_start - from.col_start, row: rect.row_start - from.row_start }
        const carried = get()
            .agents.filter(a => a.spaceId === id && isPlaced(a.position))
            .map(a => ({ id: a.id, from: a.position, to: { col: a.position.col + delta.col, row: a.position.row + delta.row } }))

        const write = (spaceRect: SpaceRect, end: 'from' | 'to') =>
            Promise.all([
                supabase.from('spaces').update<Database['public']['Tables']['spaces']['Update']>(spaceRect).eq('id', id),
                ...carried.map(moved => supabase.from('agents').update<Database['public']['Tables']['agents']['Update']>({ col: moved[end].col, row: moved[end].row }).eq('id', moved.id)),
            ]).then(results => results.some(r => r.error))

        set(state => ({
            _movingSpaceId: id,
            spaces: state.spaces.map(s => (s.id === id ? { ...s, ...rect } : s)),
            agents: state.agents.map(a => {
                const moved = carried.find(m => m.id === a.id)
                return moved ? { ...a, position: moved.to } : a
            }),
        }))
        write(rect, 'to')
            .catch(() => true)
            .then(failed => {
                if (!failed) return
                write(from, 'from').catch(() => {})
                // An agent moved again in the meantime keeps its new place.
                set(state => ({
                    spaces: state.spaces.map(s => (s.id === id ? { ...s, ...from } : s)),
                    agents: state.agents.map(a => {
                        const moved = carried.find(m => m.id === a.id)
                        return moved && a.position.col === moved.to.col && a.position.row === moved.to.row ? { ...a, position: moved.from } : a
                    }),
                }))
                toast.error(translated('builder.boardToasts.moveBoxFailed'), { description: translated('builder.boardToasts.checkConnection') })
            })
            .finally(() => set(state => (state._movingSpaceId === id ? { _movingSpaceId: null } : {})))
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

    _setResizingSpaceId: id => {
        const space = id ? get().spaces.find(s => s.id === id) : undefined
        if (space) resizeOrigins.set(space.id, { col_start: space.col_start, row_start: space.row_start, col_end: space.col_end, row_end: space.row_end })
        set({ _resizingSpaceId: id })
    },

    renameSpace: (id, name, viewer) => {
        if (!managesBoxes(get(), viewer, [id])) {
            refuseUnmanagedBox()
            return
        }
        // The name on the board only changes once the row does, through realtime: a refusal leaves it as it was.
        renameSpaceAction(id, name).catch(() => toast.error(translated('builder.boardToasts.renameBoxFailed'), { description: translated('builder.boardToasts.checkConnection') }))
    },

    deleteSpace: (id, viewer) => {
        if (!managesBoxes(get(), viewer, [id])) {
            refuseUnmanagedBox()
            return
        }
        const removed = get().spaces.find(s => s.id === id)
        set(state => ({
            spaces: state.spaces.filter(s => s.id !== id),
            selectedSpaceId: state.selectedSpaceId === id ? null : state.selectedSpaceId,
        }))
        const restore = (error: ReactNode) => {
            if (removed) set(state => (state.spaces.some(s => s.id === id) ? {} : { spaces: [...state.spaces, removed] }))
            toast.error(translated('builder.boardToasts.deleteBoxFailed'), { description: error })
        }
        deleteSpaceAction(id)
            .then(res => {
                if (!res.ok) restore(refusalText(res))
            })
            .catch(err => restore(err instanceof Error ? err.message : translated('builder.boardToasts.checkConnection')))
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
        // A Box born off screen does not exist for the user: the board reframes on what it now holds.
        // Not during a placement, where it is already telling another story and the camera would move
        // under the cursor.
        const framing = !get().placingAgentId && !get().placement
        // The real space replaces onboarding's placeholder: turn off the first agent's loader.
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
            // An agent that appears (creation, or a teammate's drop) "lands" on the grid.
            ...(isNew ? { justPlacedAgentId: agent.id } : {}),
        }))
        get()._recomputeAgentStatus(agent.id)
        if (get().pendingSelectAgentId === agent.id) {
            set({ pendingSelectAgentId: null })
            get().openAgentChat(agent.id)
        }
        // Flag removed after the fall (1s keyframe) so the animation does not replay on later re-renders
        // (status change, selection...).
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
        // A status change during its Box's move would still carry the old place.
        // The echo of a look already sent would bring back the previous colour while another waits to be
        // sent.
        set(state => ({
            agents: state.agents.map(a => {
                if (a.id !== agent.id) return a
                const updated = { ...agent, status, ...(pendingLookSaves.has(agent.id) && { look: a.look }) }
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
    // enter, and one that went idle has to leave.
    reconcileSessions: async () => {
        const agentIds = get().agents.map(a => a.id)
        if (agentIds.length === 0) return
        const sessions = await fetchLiveSessions(supabase, agentIds)
        if (!sessions) return
        set(state => {
            const agents = state.agents.map(a => {
                const status = computeAgentStatus(sessions.filter(s => s.agentId === a.id), state.agentOnlineMap[a.id] ?? true, state.agentEngineBusyMap[a.id] ?? false)
                return status === a.status ? a : { ...a, status }
            })
            // The resync runs on every tab return and almost always yields the same set.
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
}))
