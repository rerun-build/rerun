import { BOX_MANAGE_ACTION_REASON, boxAccessFor, type BoxViewer, type SpaceGrant } from '@/lib/board/box-access'
import type { SpacePublic } from '@/lib/board/types'
import { refusalText } from '@/lib/i18n/toast-text'
import { createClient } from '@/supabase/client'
import { toast } from 'sonner'
import type { StateCreator } from 'zustand'
import type { AgentWritesSlice } from './agent-writes.slice'
import type { BoxWritesSlice } from './box-writes.slice'
import type { BoardDataSlice } from './data.slice'
import type { AgentFocusSlice } from './focus.slice'
import type { PlacementSlice } from './placement.slice'

export type BoardState = BoardDataSlice & AgentFocusSlice & PlacementSlice & BoxWritesSlice & AgentWritesSlice & { reset: () => void }

// Each slice holds part of the board, and reads and writes the whole of it.
export type BoardSlice<Slice> = StateCreator<BoardState, [], [], Slice>

export const boardDb = createClient()

// The board's own writes go straight to the database: a Box the caller only uses is refused here,
// before RLS would refuse it in silence.
export function managesBoxes(state: { spaces: SpacePublic[]; spaceGrants: SpaceGrant[] }, viewer: BoxViewer, spaceIds: (string | null | undefined)[]) {
    return spaceIds.every(spaceId => boxAccessFor(viewer, spaceId ? state.spaces.find(s => s.id === spaceId) : undefined, state.spaceGrants) === 'manage')
}

export const BOX_REFUSAL_TOAST_ID = 'box-manage-refused'

export function refuseUnmanagedBox() {
    toast.error(refusalText({ error: BOX_MANAGE_ACTION_REASON, code: 'boxManagerOnly' }), { id: BOX_REFUSAL_TOAST_ID })
}
