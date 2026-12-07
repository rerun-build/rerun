'use client'

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { clampAnchorToRange, containerCellRange, containerContainsTile, isPlaced, tilesOverlap } from '../iso'
import { DRAG_THRESHOLD_PX, containerContainsCell, spanOf, type Cell } from '../board-geometry'
import type { Container, IsoGridProps, Tile } from '../types'

type TileDragOptions = {
    tiles: Tile[]
    containers: Container[]
    onTileSelect: IsoGridProps['onTileSelect']
    onContainerSelect: IsoGridProps['onContainerSelect']
    onTileMove: IsoGridProps['onTileMove']
    onTileMoveRefused: IsoGridProps['onTileMoveRefused']
    getTileAnchorFromClient: (clientX: number, clientY: number, span?: number) => Cell | null
}

type DragState = { tileId: string; startPos: Cell; span: number; containerId: string | null }

// Pressing a tile, then either a click that selects it or a drag past the threshold that moves it,
// into its own container or another one.
export function useTileDrag({ tiles, containers, onTileSelect, onContainerSelect, onTileMove, onTileMoveRefused, getTileAnchorFromClient }: TileDragOptions) {
    const [dragState, setDragState] = useState<DragState | null>(null)
    const [dragGhostCell, setDragGhostCell] = useState<Cell | null>(null)

    // A press on a movable tile, not yet decided between a click and a drag. Selection waits for the
    // release: selecting on press would open the sheet of the coworker one only wants to move.
    const pendingDragRef = useRef<(DragState & { origin: { x: number; y: number }; select: boolean; refused?: boolean }) | null>(null)

    // Bounds the anchor so the whole span×span footprint fits in the target container. It is no
    // longer the one the tile comes from: while the reference was the origin container, the ghost
    // stayed trapped in it and a move to another could not even be expressed.
    const clampAnchorToContainer = (containerId: string | null, span: number, anchor: Cell) => {
        const c = containerId ? containers.find(ct => ct.id === containerId) : null
        if (!c) return anchor
        return clampAnchorToRange(containerCellRange(c), span, anchor)
    }

    // The target container announces itself during the drag, and only when it is not the one the
    // tile comes from: a move inside it has nothing to signal.
    const dragOriginContainerId = dragState ? tiles.find(t => t.id === dragState.tileId)?.containerId ?? null : null
    const dragTargetContainerId = dragState && dragState.containerId !== dragOriginContainerId ? dragState.containerId : null

    // Returns true when the press belongs to the tile.
    const pressTile = (e: ReactPointerEvent, tile: Tile) => {
        const canSelect = tile.selectable ?? !!onTileSelect
        const canDrag = (tile.draggable ?? !!onTileMove) && !!onTileMove
        // A tile held in place still waits for the threshold: a click selects it, only a pull
        // is refused.
        const refusable = !canDrag && tile.draggable === false && !!onTileMove && !!onTileMoveRefused
        if (canDrag || refusable) {
            // The capture makes sure a release outside the board still ends in the pointerup handler.
            e.currentTarget.setPointerCapture(e.pointerId)
            pendingDragRef.current = {
                tileId: tile.id,
                startPos: tile.position,
                span: spanOf(tile),
                containerId: tile.containerId ?? null,
                origin: { x: e.clientX, y: e.clientY },
                select: canSelect,
                refused: refusable,
            }
            return true
        }
        if (canSelect) {
            onTileSelect?.(tile.id)
            onContainerSelect?.(null)
            return true
        }
        return false
    }

    // A press not yet promoted to a drag: no hover nor pan until the threshold is crossed. Returns
    // true while a press is pending, and on the move that promotes it.
    const promotePendingTile = (e: ReactPointerEvent) => {
        const pending = pendingDragRef.current
        if (!pending) return false
        if (Math.hypot(e.clientX - pending.origin.x, e.clientY - pending.origin.y) < DRAG_THRESHOLD_PX) return true
        pendingDragRef.current = null
        const { tileId, startPos, span, containerId } = pending
        if (pending.refused) {
            onTileMoveRefused?.(tileId)
            return true
        }
        const anchor = getTileAnchorFromClient(e.clientX, e.clientY, span)
        setDragState({ tileId, startPos, span, containerId })
        setDragGhostCell(anchor ? clampAnchorToContainer(containerId, span, anchor) : startPos)
        return true
    }

    const dragTileTo = (drag: DragState, clientX: number, clientY: number, cell: Cell | null) => {
        const dragAnchor = getTileAnchorFromClient(clientX, clientY, drag.span)
        if (!dragAnchor) return
        // The cell under the pointer designates a container, as everywhere else here, and not the
        // footprint, which straddles two containers as soon as it nears an edge. Failing that, the
        // last one hovered is kept: crossing the gap between two Boxes would otherwise send the
        // ghost back to the one it comes from, for the time of a cell.
        const hovered = drag.containerId && cell ? containers.find(c => containerContainsCell(c, cell)) : undefined
        const containerId = hovered?.id ?? drag.containerId
        if (containerId !== drag.containerId) setDragState({ ...drag, containerId })
        setDragGhostCell(clampAnchorToContainer(containerId, drag.span, dragAnchor))
    }

    // Released without crossing the threshold: it was a click. A pointercancel selects nothing.
    const releasePendingTile = (e: ReactPointerEvent) => {
        const pending = pendingDragRef.current
        if (!pending) return false
        pendingDragRef.current = null
        if (pending.select && e.type !== 'pointercancel') {
            onTileSelect?.(pending.tileId)
            onContainerSelect?.(null)
        }
        return true
    }

    const dropTile = () => {
        if (!dragState || !dragGhostCell) return
        const didMove = dragGhostCell.col !== dragState.startPos.col || dragGhostCell.row !== dragState.startPos.row
        if (didMove && onTileMove) {
            const tile = tiles.find(t => t.id === dragState.tileId)
            // A tile can be dropped in any container, not only the one it came from: the host
            // is told which one it landed in and decides what that means.
            const target = tile?.containerId ? containers.find(ct => containerContainsTile(ct, dragGhostCell, dragState.span)) : undefined
            const landed = tile?.containerId ? !!target : true
            const occupied = tiles.some(t => t.id !== dragState.tileId && isPlaced(t.position) && tilesOverlap(dragGhostCell, t.position, dragState.span, spanOf(t)))
            if (!occupied && landed && target?.readOnly) onTileMoveRefused?.(dragState.tileId)
            else if (!occupied && landed) onTileMove(dragState.tileId, dragGhostCell, target?.id)
        }
        setDragState(null)
        setDragGhostCell(null)
    }

    return { dragState, dragGhostCell, dragTargetContainerId, pressTile, promotePendingTile, dragTileTo, releasePendingTile, dropTile }
}
