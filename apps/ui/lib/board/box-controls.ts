import type { Container, Tile } from '@rerun/ui/iso-grid'
import { BOX_MANAGE_ACTION_REASON, viewerPermissions, type BoxViewer } from './box-access'

// What the caller may do in one Box: arrange it (`boxes.delete`: resize, move) and create a coworker
// in it (`coworkers.create`: drops, the recruit pill).
export type BoxGestures = { arrange: boolean; create: boolean }

// A Box the caller may neither arrange nor fill is drawn like any other, but its handles, its grip and
// its drops are closed. The recruit pill follows `create`: it keeps its examples and says why on
// hover, in `refusal`.
export function boxContainerFor(container: Container, gestures: BoxGestures, refusal: string = BOX_MANAGE_ACTION_REASON): Container {
    const closed = !gestures.arrange && !gestures.create
    const pillClosed = !gestures.create && !!container.cta
    if (!closed && !pillClosed) return container
    return { ...container, ...(closed ? { readOnly: true } : {}), ...(pillClosed ? { cta: refusal, ctaDisabled: true } : {}) }
}

// A coworker moves only out of a Box where the caller may change it.
export function boxTileFor(tile: Tile, movable: boolean): Tile {
    return movable ? tile : { ...tile, draggable: false }
}

export const MEMBER_EMPTY_BOARD_LABEL = 'Click to create a Box'

function holdsEveryBox(viewer: Pick<BoxViewer, 'role' | 'permissions'>): boolean {
    return viewerPermissions(viewer).has('boxes.manageAll')
}

// A member's board is empty when no Box is open to them, not because the workspace is new: they are
// offered a Box of their own (they manage what they create), never the workspace onboarding.
export function emptyBoardOffersBox(viewer: Pick<BoxViewer, 'role' | 'permissions'>, visibleSpaceCount: number): boolean {
    return !!viewer.role && !holdsEveryBox(viewer) && visibleSpaceCount === 0
}

// A coworker always lands in a Box where the caller may create one. A member who has none names one
// first, then the placement goes on. A role with every Box in hand never needs to.
export function placementNeedsBoxFirst({ placing, viewer, creatableSpaceCount }: { placing: boolean; viewer: Pick<BoxViewer, 'role' | 'permissions'>; creatableSpaceCount: number }): boolean {
    return placing && !!viewer.role && !holdsEveryBox(viewer) && creatableSpaceCount === 0
}
