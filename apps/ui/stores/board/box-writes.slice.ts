import { claimSpaceAction, deleteSpaceAction, renameSpaceAction } from '@/app/api/_actions/space.actions'
import type { Database } from '@/app/api/database.types'
import { RefusalError } from '@/hooks/useErrorText'
import { viewerPermissions, type BoxViewer } from '@/lib/board/box-access'
import { isPlaced } from '@/lib/board/iso'
import type { SpaceRect, SpaceSide } from '@/lib/board/space-layout'
import type { SpacePublic } from '@/lib/board/types'
import { refusalText, translated } from '@/lib/i18n/toast-text'
import type { SidebarOrderWrite } from '@/lib/workspace-view'
import { bestEffort } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { boardDb, canInBoxes, refuseGesture, type BoardSlice } from './shared'

type SpaceUpdate = Database['public']['Tables']['spaces']['Update']

// The writes on Boxes: made, resized, moved, renamed, ordered, deleted. Each one repaints the board at
// once and puts it back, with a toast, when the write is refused.
export type BoxWritesSlice = {
    _resizingSpaceId: string | null
    // The Box whose move is still being written: realtime must not bring it back, nor its coworkers.
    _movingSpaceId: string | null

    // `from`: the new Box lands on that side of the source Box, instead of being stacked at the bottom.
    // A member manages the Box they create: their grant is written here before realtime brings it,
    // so the new Box opens its controls the moment it lands.
    claimSpace: (workspaceId: number, name: string, from?: { spaceId: string; side: SpaceSide }, viewer?: BoxViewer) => Promise<void>
    updateSpace: (id: string, patch: Partial<Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end' | 'name'>>, viewer: BoxViewer) => void
    moveSpace: (id: string, rect: SpaceRect, viewer: BoxViewer) => void
    _setResizingSpaceId: (id: string | null) => void
    renameSpace: (id: string, name: string, viewer: BoxViewer) => void
    deleteSpace: (id: string, viewer: BoxViewer) => void
    // The Simple view's list: the writes `sidebarOrderWrites` gives, for Boxes.
    orderSpaces: (writes: SidebarOrderWrite[], viewer: BoxViewer) => void
}

export const boxWritesInitialState = {
    _resizingSpaceId: null,
    _movingSpaceId: null,
}

// A Box resized on the board is drawn at its new size while the hand moves: the size it had when the
// drag started is the one a failed save puts back.
type BoxRect = Pick<SpacePublic, 'col_start' | 'row_start' | 'col_end' | 'row_end'>
const resizeOrigins = new Map<string, BoxRect>()

export const createBoxWritesSlice: BoardSlice<BoxWritesSlice> = (set, get) => ({
    ...boxWritesInitialState,

    claimSpace: async (workspaceId, name, from, viewer) => {
        const result = await claimSpaceAction({ workspaceId, name: name.trim() || null, from })
        if (!result.ok) throw new RefusalError(result)
        const userId = viewer?.userId
        // A role that manages every Box needs no row naming it on the new one.
        if (!userId || !viewer.role || viewerPermissions(viewer).has('boxes.manageAll')) return
        set(state => ({
            spaceGrants: [...state.spaceGrants.filter(row => row.space_id !== result.spaceId || row.user_id !== userId), { space_id: result.spaceId, user_id: userId, access: 'manage' }],
        }))
    },

    updateSpace: (id, patch, viewer) => {
        if (!canInBoxes(get(), viewer, 'boxes.delete', [id])) {
            refuseGesture(viewer, 'boxes.delete')
            return
        }
        const current = get().spaces.find(s => s.id === id)
        const origin = current && { ...current, ...resizeOrigins.get(id) }
        resizeOrigins.delete(id)
        set(state => ({
            spaces: state.spaces.map(s => (s.id === id ? { ...s, ...patch } : s)),
        }))
        boardDb
            .from('spaces')
            .update<SpaceUpdate>(patch)
            .eq('id', id)
            .then(({ error }) => {
                if (!error) return
                const keys = Object.keys(patch) as (keyof typeof patch)[]
                // A Box changed again in the meantime keeps what it was changed to.
                if (origin) set(state => ({ spaces: state.spaces.map(s => (s.id === id && keys.every(key => s[key] === patch[key]) ? { ...s, ...Object.fromEntries(keys.map(key => [key, origin[key]])) } : s)) }))
                toast.error(translated('builder.boardToasts.resizeBoxFailed'), { description: translated('builder.boardToasts.checkConnection') })
            })
    },

    // A coworker is drawn at its own col/row, not relative to its Box: moving the Box moves each of
    // its placed coworkers by the same step. The browser has no transaction, so a failure on the way
    // writes everyone's old place back rather than leaving coworkers outside their Box.
    moveSpace: (id, rect, viewer) => {
        const before = get().spaces.find(s => s.id === id)
        if (!before) return
        if (!canInBoxes(get(), viewer, 'boxes.delete', [id])) {
            refuseGesture(viewer, 'boxes.delete')
            return
        }
        const from: SpaceRect = { col_start: before.col_start, row_start: before.row_start, col_end: before.col_end, row_end: before.row_end }
        const delta = { col: rect.col_start - from.col_start, row: rect.row_start - from.row_start }
        const carried = get()
            .agents.filter(a => a.spaceId === id && isPlaced(a.position))
            .map(a => ({ id: a.id, from: a.position, to: { col: a.position.col + delta.col, row: a.position.row + delta.row } }))
        // Its coworkers move with it, which is configuring them.
        if (carried.length && !canInBoxes(get(), viewer, 'coworkers.edit', [id])) {
            refuseGesture(viewer, 'coworkers.edit')
            return
        }

        const write = (spaceRect: SpaceRect, end: 'from' | 'to') =>
            Promise.all([
                boardDb.from('spaces').update<SpaceUpdate>(spaceRect).eq('id', id),
                ...carried.map(moved => boardDb.from('agents').update<Database['public']['Tables']['agents']['Update']>({ col: moved[end].col, row: moved[end].row }).eq('id', moved.id)),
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
                bestEffort(write(from, 'from'), 'board: write a Box back to its place after a failed move', { spaceId: id })
                // A coworker moved again in the meantime keeps its new place.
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

    _setResizingSpaceId: id => {
        const space = id ? get().spaces.find(s => s.id === id) : undefined
        if (space) resizeOrigins.set(space.id, { col_start: space.col_start, row_start: space.row_start, col_end: space.col_end, row_end: space.row_end })
        set({ _resizingSpaceId: id })
    },

    renameSpace: (id, name, viewer) => {
        if (!canInBoxes(get(), viewer, 'boxes.delete', [id])) {
            refuseGesture(viewer, 'boxes.delete')
            return
        }
        // The name on the board only changes once the row does, through realtime: a refusal leaves it as it was.
        renameSpaceAction(id, name).catch(() => toast.error(translated('builder.boardToasts.renameBoxFailed'), { description: translated('builder.boardToasts.checkConnection') }))
    },

    deleteSpace: (id, viewer) => {
        if (!canInBoxes(get(), viewer, 'boxes.delete', [id])) {
            refuseGesture(viewer, 'boxes.delete')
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

    orderSpaces: (writes, viewer) => {
        if (writes.length === 0) return
        if (!canInBoxes(get(), viewer, 'boxes.delete', writes.map(write => write.id))) {
            refuseGesture(viewer, 'boxes.delete')
            return
        }
        const previous = new Map(get().spaces.map(space => [space.id, space.sidebar_order ?? null]))
        const next = new Map(writes.map(write => [write.id, write.order]))
        set(state => ({ spaces: state.spaces.map(space => (next.has(space.id) ? { ...space, sidebar_order: next.get(space.id) } : space)) }))
        Promise.all(writes.map(write => boardDb.from('spaces').update<SpaceUpdate>({ sidebar_order: write.order }).eq('id', write.id))).then(results => {
            if (!results.some(result => result.error)) return
            set(state => ({ spaces: state.spaces.map(space => (next.has(space.id) && space.sidebar_order === next.get(space.id) ? { ...space, sidebar_order: previous.get(space.id) ?? null } : space)) }))
            toast.error(translated('builder.boardToasts.moveBoxFailed'))
        })
    },
})
