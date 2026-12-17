import type { PermissionKey } from '@rerun/contracts'

import { BOX_MANAGE_ACTION_REASON, viewerCanInSpaces, viewerPermissions, type BoxViewer, type SpaceGrant } from '@/lib/board/box-access'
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

// The board's own writes go straight to the database: a gesture the caller's role or Box does not
// allow is refused here, before RLS would refuse it in silence.
export function canInBoxes(state: { spaces: SpacePublic[]; spaceGrants: SpaceGrant[] }, viewer: BoxViewer, key: PermissionKey, spaceIds: (string | null | undefined)[]) {
    return viewerCanInSpaces(viewer, key, state.spaces, state.spaceGrants, spaceIds)
}

export const BOX_REFUSAL_TOAST_ID = 'box-manage-refused'

export function refuseUnmanagedBox() {
    toast.error(refusalText({ error: BOX_MANAGE_ACTION_REASON, code: 'boxManagerOnly' }), { id: BOX_REFUSAL_TOAST_ID })
}

// The same refusal, told by what is missing: the role's permission, or the Box.
export function refuseGesture(viewer: BoxViewer, key: PermissionKey) {
    if (viewer.role && !viewerPermissions(viewer).has(key)) toast.error(refusalText({ error: "Your role doesn't allow this", code: 'missingPermission' }), { id: BOX_REFUSAL_TOAST_ID })
    else refuseUnmanagedBox()
}
