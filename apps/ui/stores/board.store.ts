import { create } from 'zustand'
import { createAgentWritesSlice } from './board/agent-writes.slice'
import { boxWritesInitialState, createBoxWritesSlice } from './board/box-writes.slice'
import { boardDataInitialState, createBoardDataSlice } from './board/data.slice'
import { agentFocusInitialState, createAgentFocusSlice } from './board/focus.slice'
import { createPlacementSlice, placementInitialState } from './board/placement.slice'
import type { BoardState } from './board/shared'

export { BOX_REFUSAL_TOAST_ID, refuseGesture, refuseUnmanagedBox } from './board/shared'
export { placementLabel, type CreationFrame, type CreationRequest, type PendingAgentDraft, type PlacementQueue } from './board/placement.slice'

// What reset() puts back on a workspace switch. The camera's counters and the creation frame stay
// out of it, each slice says why.
const initialState = {
    ...boardDataInitialState,
    ...agentFocusInitialState,
    ...placementInitialState,
    ...boxWritesInitialState,
}

// One store, in slices: the rows and their sync (data), what the board points at (focus), creation
// and placement (placement), and the writes on Boxes and on coworkers.
export const useBoardStore = create<BoardState>((...store) => ({
    ...createBoardDataSlice(...store),
    ...createAgentFocusSlice(...store),
    ...createPlacementSlice(...store),
    ...createBoxWritesSlice(...store),
    ...createAgentWritesSlice(...store),
    reset: () => store[0]({ ...initialState }),
}))
