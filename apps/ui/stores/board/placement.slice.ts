import { duplicateAgentAction } from '@/app/api/_actions/agent.actions'
import { installSharedAgentAction } from '@/app/api/_actions/agent-share.actions'
import { startKickoffAction } from '@/app/api/_actions/chat.actions'
import { createAgentWithSetupAction } from '@/app/api/_actions/services.actions'
import { claimSpaceAction } from '@/app/api/_actions/space.actions'
import { installTemplateAction } from '@/app/api/_actions/template.actions'
import type { Database } from '@/app/api/database.types'
import type { KickoffResult } from '@/app/api/_services/kickoff.service'
import type { BoxViewer } from '@/lib/board/box-access'
import { AGENT_SPAN } from '@/lib/board/iso'
import type { GridPosition, IsoAgent, SpacePublic } from '@/lib/board/types'
import { fireRerunConfetti } from '@/lib/confetti'
import { duplicateAgentName } from '@/lib/copy-name'
import { refusalText, translated } from '@/lib/i18n/toast-text'
import { clearPendingKickoff, readPendingKickoff, readPendingKickoffs, savePendingKickoff, type PendingKickoff } from '@/lib/onboarding/pending-kickoff'
import { reportDuplicate, reportInstall, reportShareInstall } from '@/lib/templates/install-feedback'
import { track } from '@rerun/analytics/client'
import type { CoworkerLook, PinnedModel, TemplateKeepOff } from '@rerun/contracts'
import { toast } from 'sonner'
import { boardDb, canInBoxes, refuseGesture, type BoardSlice, type BoardState } from './shared'

// A coworker waiting to be placed: the dialog collects these fields, then the board enters placement
// mode. The coworker is only created (engine + database) on the drop, once its Box is read off the tile.
// `emailLocalPart`: the address picked in the New coworker dialog.
export type PendingAgentDraft = { name: string; description?: string; look?: CoworkerLook; serviceSlugs: string[]; kickoff?: string; model?: PinnedModel; emailLocalPart?: string }

// What the placement puts down: a coworker started from scratch, the coworkers a template captured,
// the coworkers a share link carries, or a copy of one.
type PlacementSource =
    | { kind: 'scratch'; draft: PendingAgentDraft }
    | { kind: 'template'; slug: string; title: string; again?: boolean; keepOff?: TemplateKeepOff }
    | { kind: 'share'; token: string; title: string }
    | { kind: 'duplicate'; agentId: string; title: string }

// The placement queue: one tile to put down per coworker, in install order. Nothing is created before
// the last drop, so cancelling halfway leaves no coworker half placed.
export type PlacementQueue = {
    source: PlacementSource
    labels: string[]
    placed: GridPosition[]
    // Locked on the first drop: a template installs in a single Box. Set from the start when the
    // coworker was asked for from a Box.
    spaceId: string | null
    // Last tile dropped, creation under way. The queue outlives that moment so the tiles already
    // dropped stay drawn until the real ones arrive through realtime.
    installing: boolean
}

// What can be created on the board, before it is known where: dropped on the grid in the 3D view,
// straight into a Box in the Simple view. `spaceId` is the Box a scratch coworker was asked from.
export type CreationRequest =
    | { kind: 'scratch'; draft: PendingAgentDraft; spaceId?: string | null }
    | { kind: 'template'; slug: string; title: string; agentNames: string[]; again?: boolean; keepOff?: TemplateKeepOff }
    | { kind: 'share'; token: string; agentName: string }
    | { kind: 'duplicate'; agentId: string; agentName: string; spaceId?: string | null }

// Where a creation goes: placed by hand on the 3D grid, or put by the server in a Box of the list. A
// workspace with no board at all (an organization's) has its first Box made by the server too.
type CreationFrame = 'board' | 'list' | { boxesOnly: number }

type PendingOpenSession = { agentId: string; sessionId: string; runId: string | null; title?: string; messageId?: string }

export type PlacementSlice = {
    placingAgentId: string | null
    placement: PlacementQueue | null
    creationFrame: CreationFrame
    // A creation asked from the Simple view in a workspace with several Boxes: it waits for one.
    boxChoice: CreationRequest | null
    startingFirstAgent: boolean
    pendingOpenSession: PendingOpenSession | null
    // The coworker whose chat is asked to show General, read and cleared by its panel.
    pendingGeneralFor: string | null

    beginAgentPlacement: (draft: PendingAgentDraft, spaceId?: string | null) => void
    beginTemplatePlacement: (template: { slug: string; title: string; agentNames: string[]; again?: boolean; keepOff?: TemplateKeepOff }) => void
    beginAgentSharePlacement: (share: { token: string; agentName: string }) => void
    beginAgentDuplicatePlacement: (agent: { agentId: string; agentName: string }) => void
    setCreationFrame: (frame: CreationFrame) => void
    requestCreation: (request: CreationRequest, viewer: BoxViewer) => void
    chooseBox: (spaceId: string | null, viewer: BoxViewer) => void
    placeInBox: (request: CreationRequest, spaceId: string, viewer: BoxViewer) => Promise<void>
    setStartingFirstAgent: (v: boolean) => void
    finalizeAgentCreation: (agentId: string, description?: string, kickoff?: string, introName?: string) => void
    sendPendingKickoff: (agentId?: string) => Promise<{ agentId: string; sessionId: string } | null>
    setPendingOpenSession: (open: PendingOpenSession) => void
    clearPendingOpenSession: () => void
    showAgentGeneral: (agentId: string) => void
    clearPendingGeneral: () => void
    pushPlacement: (pos: GridPosition, spaceId: string | null) => { positions: GridPosition[]; done: boolean } | null
    confirmPlacement: (pos: GridPosition, viewer: BoxViewer) => void
    cancelPlacement: () => void
}

export const placementInitialState = {
    placingAgentId: null,
    placement: null as PlacementQueue | null,
    boxChoice: null as CreationRequest | null,
    startingFirstAgent: false,
    pendingOpenSession: null as PendingOpenSession | null,
    pendingGeneralFor: null as string | null,
}

export function placementLabel(queue: PlacementQueue): string {
    return queue.labels[queue.placed.length] ?? queue.labels[queue.labels.length - 1] ?? ''
}

// The Box a tile is dropped in is read off the plan: a coworker is drawn at its own col/row whatever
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

// Single flight on sending the kickoff, per coworker: closing the wizard and the replay at boot can
// overlap, and the localStorage entry is only cleared after the answer. One send shared between
// coworkers made a coworker created right after another open the first one's conversation, and its own
// kickoff never left.
const kickoffsInFlight = new Map<string, Promise<KickoffResult>>()

function deliverKickoff(pending: PendingKickoff): Promise<KickoffResult> {
    const inFlight = kickoffsInFlight.get(pending.agentId)
    if (inFlight) return inFlight
    track('agent_run_started', { agent_id: pending.agentId })
    // A dropped connection rejects the action instead of answering: the same transient failure
    // as an unreachable engine, so the entry stays for the replay at boot.
    const delivery = startKickoffAction(pending.agentId, { kickoff: pending.kickoff, description: pending.description, introName: pending.introName })
        .catch((err: unknown): KickoffResult => ({ ok: false, error: err instanceof Error ? err.message : 'Kickoff failed', agentGone: false }))
        .finally(() => kickoffsInFlight.delete(pending.agentId))
    kickoffsInFlight.set(pending.agentId, delivery)
    return delivery
}

type Creator = Pick<BoardState, 'finalizeAgentCreation' | 'selectAgentWhenReady' | '_onAgentInsert'>

// What the action created lands on the board from its answer. Its Realtime insert can be lost (RER-1091):
// when it does arrive, the coworker is already there and nothing happens twice.
function landCreated(store: Creator, agents: IsoAgent[]) {
    for (const agent of agents) store._onAgentInsert(agent)
}

// Creates what a placement or a Box picked in the list holds, in `space`. `positions` are the cells
// dropped on the grid; without them the server finds free ones, growing a full Box by a strip. Only a
// Box boxed in by its neighbours leaves the coworker unplaced, listed, for the 3D view to offer a spot.
async function createFromSource(store: Creator, source: PlacementSource, space: Pick<SpacePublic, 'id' | 'workspace_id'>, positions: GridPosition[] | null): Promise<void> {
    const position = positions?.[0]
    try {
        if (source.kind === 'scratch') {
            const draft = source.draft
            const res = await createAgentWithSetupAction({ serviceSlugs: draft.serviceSlugs, name: draft.name, description: draft.description, look: draft.look, workspaceId: space.workspace_id as number, spaceId: space.id, col: position?.col, row: position?.row, model: draft.model, emailLocalPart: draft.emailLocalPart })
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.addFailed'), { description: refusalText(res) })
                return
            }
            landCreated(store, res.agents)
            if (res.active) {
                store.finalizeAgentCreation(res.agentId, draft.description, draft.kickoff, draft.name)
                return
            }
            // The plan caps active coworkers, not created ones: this one is complete but will not run
            // until a slot frees up, so it is sent no first message the hub would refuse (RER-1536).
            toast.warning(translated('builder.boardToasts.createdInactive', { name: draft.name }), { description: translated('builder.boardToasts.createdInactiveHint') })
            store.finalizeAgentCreation(res.agentId)
            return
        }

        if (source.kind === 'share') {
            const res = await installSharedAgentAction({ token: source.token, spaceId: space.id, position })
            if (!res.ok) {
                toast.error(translated('builder.boardToasts.addFailed'), { description: refusalText(res) })
                return
            }
            track('agent_share_installed', { inactive: res.inactive > 0, coworkers: res.names.length, failed: res.failed.length })
            reportShareInstall(res)
            landCreated(store, res.agents)
            store.selectAgentWhenReady(res.agentIds[0])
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
            landCreated(store, res.agents)
            store.selectAgentWhenReady(res.agentId)
            return
        }

        const res = await installTemplateAction({ slug: source.slug, spaceId: space.id, positions: positions ?? undefined, again: source.again, ...source.keepOff })
        if (!res.ok) {
            toast.error(translated('builder.boardToasts.importFailed'), { description: refusalText(res) })
            return
        }
        track('template_import_completed', { slug: source.slug, imported: res.imported, failed: res.failed.length })
        reportInstall(res, source.title)
        landCreated(store, res.agents)
        if (res.agentIds[0]) store.selectAgentWhenReady(res.agentIds[0])
    } catch (err) {
        // A coworker made from scratch is one call: the add failed, and that is what is said. An
        // import is longer and can die in flight (a timeout, a deploy) after placing part of the
        // batch, so that is said instead of inviting a second import on top of it.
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
    if (request.kind === 'template') return { kind: 'template', slug: request.slug, title: request.title, again: request.again, keepOff: request.keepOff }
    if (request.kind === 'share') return { kind: 'share', token: request.token, title: request.agentName }
    return { kind: 'duplicate', agentId: request.agentId, title: request.agentName }
}

export const createPlacementSlice: BoardSlice<PlacementSlice> = (set, get) => ({
    ...placementInitialState,
    // Outside the initial state too: HomeContent sets it from the frame on screen and the workspace,
    // and a reset on a workspace switch must not drop it before that effect runs again.
    creationFrame: 'board',

    beginAgentPlacement: (draft, spaceId = null) => {
        set({ placement: { source: { kind: 'scratch', draft }, labels: [draft.name], placed: [], spaceId, installing: false }, selectedAgentId: null, selectedSpaceId: null })
    },

    beginTemplatePlacement: template => {
        set({ placement: { source: { kind: 'template', slug: template.slug, title: template.title, again: template.again, keepOff: template.keepOff }, labels: template.agentNames, placed: [], spaceId: null, installing: false }, selectedAgentId: null, selectedSpaceId: null })
    },

    // One gesture for the whole link: the queue closes on the first drop, and the server finds the other
    // coworkers a cell beside the first.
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
        const creatable = get().spaces.filter(space => canInBoxes(get(), viewer, 'coworkers.create', [space.id]))
        if (creatable.length === 0) {
            refuseGesture(viewer, 'coworkers.create')
            return
        }
        if (creatable.length === 1) {
            void get().placeInBox(request, creatable[0].id, viewer)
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
        if (!canInBoxes(get(), viewer, 'coworkers.create', [space.id])) {
            refuseGesture(viewer, 'coworkers.create')
            return
        }
        await createFromSource(get(), sourceOf(request), space, null)
    },

    setStartingFirstAgent: v => {
        set({ startingFirstAgent: v })
    },

    finalizeAgentCreation: (agentId, description, kickoff, introName) => {
        // The first message (kickoff) is sent from the server by sendPendingKickoff: parked in
        // localStorage until a send succeeds, to survive a reload (replayed at boot by HomeContent).
        // It is sent at once and the coworker's panel opens. The services that need secrets are set
        // up afterwards from the panel's Services tab (a reminder dot on the tab). A coworker with no
        // job is sent nothing to do: it speaks first, under its name, to ask what it should do.
        if (kickoff || description) savePendingKickoff({ agentId, kickoff, description })
        else if (introName) savePendingKickoff({ agentId, introName })
        // The rain of logos greets the coworker that really lands, not the drop on the ghost block:
        // in onboarding, that one is followed by the account creation and the payment.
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
                    // Target gone (coworker deleted, orphan draft): no use replaying it at boot. On a
                    // transient error (engine unreachable), the entry stays for the replay.
                    if (res.agentGone) clearPendingKickoff(entry.agentId)
                    return null
                }
                clearPendingKickoff(entry.agentId)
                return { agentId: entry.agentId, sessionId: res.sessionId, runId: res.runId }
            })
        )
        // Set once, on the kickoff sent last: the boot selects that coworker, whatever order the sends
        // answered in.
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

    showAgentGeneral: agentId => {
        set({ pendingGeneralFor: agentId })
    },

    clearPendingGeneral: () => {
        set({ pendingGeneralFor: null })
    },

    // Queues a drop and says whether the queue is complete. Creates nothing: the caller knows whether
    // the board has a real Box (creation) or only the onboarding's ghost block (a draft parked until
    // the payment comes back).
    pushPlacement: (pos, spaceId) => {
        const { placement } = get()
        if (!placement || placement.installing) return null
        // A template installs in a single Box: the drops after the first are bound to it.
        if (placement.spaceId && spaceId && placement.spaceId !== spaceId) return null

        const placed = [...placement.placed, pos]
        const done = placed.length >= placement.labels.length
        set({ placement: { ...placement, placed, spaceId: spaceId ?? placement.spaceId, installing: done } })
        return { positions: placed, done }
    },

    confirmPlacement: (pos, viewer) => {
        const { placingAgentId, placement, spaces } = get()

        // A queue under way: the Box is read off the tile, and the creation only happens on the last drop.
        if (placement) {
            const space = spaceAtPosition(spaces, pos)
            if (!space) return // A tile outside every Box: the ghost was red, the drop is ignored.
            if (!canInBoxes(get(), viewer, 'coworkers.create', [space.id])) {
                refuseGesture(viewer, 'coworkers.create')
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

        // Legacy: placing a coworker already created but not placed yet.
        if (!placingAgentId) return

        // Nothing binds this drop to the Box it came from: without writing the owner back along with
        // the anchor, a coworker dropped elsewhere would stay owned by the Box it just left.
        const target = spaceAtPosition(get().spaces, pos)
        if (!target) return
        if (!canInBoxes(get(), viewer, 'coworkers.create', [target.id])) {
            refuseGesture(viewer, 'coworkers.create')
            return
        }

        set(state => ({
            agents: state.agents.map(a => (a.id === placingAgentId ? { ...a, position: pos, spaceId: target.id } : a)),
            placingAgentId: null,
        }))
        boardDb.from('agents').update<Database['public']['Tables']['agents']['Update']>({ col: pos.col, row: pos.row, space_id: target.id }).eq('id', placingAgentId).then()
    },

    cancelPlacement: () => {
        // A queue: nothing was created before the last drop, the whole batch is simply dropped.
        if (get().placement) {
            set({ placement: null })
            return
        }

        // An unplaced coworker already exists, on the engine too: cancelling only leaves it waiting.
        set({ placingAgentId: null })
    },
})
