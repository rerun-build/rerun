'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent as ReactPointerEvent, type SetStateAction } from 'react'
import { CONTAINER_SIDES, containerCellRange, isPlaced, resizedContainerRect } from '../iso'
import { DRAG_THRESHOLD_PX, containerContainsCell, handleAtCell, movable, rangesOverlap, shiftedRect, spanOf, tileRange, type Cell } from '../board-geometry'
import type { Container, ContainerHandle, ContainerSide, InteractionMode, IsoGridProps, Tile } from '../types'

// The "+" add handles sit on the floor *outside* the container: without this margin, going for
// them would leave the container and make them vanish under the pointer before they are reached.
const ADD_HALO = 2

// The time the container and its tiles take to finish gliding after a drop, refused or not.
const SETTLE_MS = 200

type ContainerManipulationOptions = {
    tiles: Tile[]
    containers: Container[]
    selectedContainerId: string | null
    locked: boolean
    mode: InteractionMode
    placementActive: boolean
    onTileSelect: IsoGridProps['onTileSelect']
    onContainerSelect: IsoGridProps['onContainerSelect']
    onContainerMove: IsoGridProps['onContainerMove']
    onContainerAdd: IsoGridProps['onContainerAdd']
    containerAddPreview: IsoGridProps['containerAddPreview']
    onResizeContainerLocal: IsoGridProps['onResizeContainerLocal']
    onResizeContainerCommit: IsoGridProps['onResizeContainerCommit']
    onResizingContainerChange: IsoGridProps['onResizingContainerChange']
    getTileFromClient: (clientX: number, clientY: number, candidates: Tile[]) => Tile | undefined
    getGridCoordsFromClient: (clientX: number, clientY: number) => Cell | null
    getWorldCoords: (clientX: number, clientY: number) => { x: number; y: number } | null
    setHoverCell: Dispatch<SetStateAction<Cell | null>>
}

// Moving a container by its floor (mouse drag, or touch hold then drag), resizing it by its corner
// handles, and the "+" handles that add a neighbour on one of its sides.
export function useContainerManipulation({
    tiles,
    containers,
    selectedContainerId,
    locked,
    mode,
    placementActive,
    onTileSelect,
    onContainerSelect,
    onContainerMove,
    onContainerAdd,
    containerAddPreview,
    onResizeContainerLocal,
    onResizeContainerCommit,
    onResizingContainerChange,
    getTileFromClient,
    getGridCoordsFromClient,
    getWorldCoords,
    setHoverCell,
}: ContainerManipulationOptions) {
    // The container under the pointer: it carries the "+" add handles (with the selected container,
    // the touch equivalent of hovering).
    const [hoverContainerId, setHoverContainerId] = useState<string | null>(null)
    const [addSide, setAddSide] = useState<{ containerId: string; side: ContainerSide } | null>(null)
    // The pointer is on a "+": the root hit test sees the cell under the button, which can fall just
    // outside the container, and would remove the button under the finger.
    const overAddHandleRef = useRef(false)

    // The container in hand. `grab` is the cell taken under the pointer, so the container does not
    // jump under the hand.
    const [boxDrag, setBoxDrag] = useState<{ containerId: string; grab: Cell; delta: Cell } | null>(null)
    // Same wait as a pending tile drag: a click on the floor selects, only a gesture moves.
    const pendingBoxDragRef = useRef<{ containerId: string; grab: Cell; origin: { x: number; y: number } } | null>(null)
    const touchGrabRef = useRef<{ containerId: string; grab: Cell } | null>(null)
    const [hoverGripId, setHoverGripId] = useState<string | null>(null)
    const [settlingContainerId, setSettlingContainerId] = useState<string | null>(null)
    const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // A held touch press on a floor, in world-layer coordinates: the ring that fills up.
    const [holdPoint, setHoldPoint] = useState<{ x: number; y: number } | null>(null)

    const handleAddSideHover = useCallback((containerId: string, side: ContainerSide | null) => {
        overAddHandleRef.current = side !== null
        setAddSide(side ? { containerId, side } : null)
    }, [])

    // A side accepts a neighbour only if the host knows where to put it: `containerAddPreview` is
    // both the rect of the ghost and the go-ahead of the side. Without it, the 4 sides are open.
    // Computed for the containers that carry handles only, and outside the render: the array keeps
    // its identity during a pan, so the handles do not re-render on every frame.
    const addSidesByContainer = useMemo(() => {
        const map = new Map<string, readonly ContainerSide[]>()
        for (const id of new Set([hoverContainerId, selectedContainerId])) {
            if (!id) continue
            map.set(id, containerAddPreview ? CONTAINER_SIDES.filter(side => containerAddPreview(id, side)) : CONTAINER_SIDES)
        }
        return map
    }, [hoverContainerId, selectedContainerId, containerAddPreview])

    const handleContainerAdd = useCallback(
        (containerId: string, side: ContainerSide) => {
            overAddHandleRef.current = false
            setAddSide(null)
            setHoverContainerId(null)
            onContainerAdd?.(containerId, side)
        },
        [onContainerAdd]
    )

    const [resizeState, setResizeState] = useState<{ containerId: string; handle: ContainerHandle } | null>(null)
    const [hoverHandle, setHoverHandle] = useState<ContainerHandle | null>(null)

    const dropFor = useCallback(
        (containerId: string, delta: Cell) => {
            const source = containers.find(c => c.id === containerId)
            if (!source) return null
            const rect = shiftedRect(source, delta)
            const range = containerCellRange(rect)
            const clear = !containers.some(c => c.id !== containerId && movable(c) && rangesOverlap(range, containerCellRange(c))) && !tiles.some(t => t.containerId !== containerId && isPlaced(t.position) && rangesOverlap(range, tileRange(t)))
            return { source, rect, valid: clear, moved: delta.col !== 0 || delta.row !== 0 }
        },
        [containers, tiles]
    )
    const boxDrop = useMemo(() => (boxDrag ? dropFor(boxDrag.containerId, boxDrag.delta) : null), [boxDrag, dropFor])
    const boxDragRef = useRef(boxDrag)
    boxDragRef.current = boxDrag
    const boxDropRef = useRef(boxDrop)
    boxDropRef.current = boxDrop

    const settle = (containerId: string) => {
        setSettlingContainerId(containerId)
        clearTimeout(settleTimerRef.current)
        settleTimerRef.current = setTimeout(() => setSettlingContainerId(null), SETTLE_MS)
    }
    useEffect(() => () => clearTimeout(settleTimerRef.current), [])

    // The end of a move by hand. Refused or cancelled, the container glides back.
    const finishBoxDrag = (commit: boolean) => {
        const drop = boxDropRef.current
        setBoxDrag(null)
        if (!drop) return
        settle(drop.source.id)
        if (commit && drop.valid && drop.moved) onContainerMove?.(drop.source.id, drop.rect)
    }
    const finishBoxDragRef = useRef(finishBoxDrag)
    finishBoxDragRef.current = finishBoxDrag

    // The container whose floor is under this point. A tile standing on it keeps it.
    const containerGripAt = (clientX: number, clientY: number, cell: Cell | null) => {
        if (!onContainerMove || locked || mode === 'draw' || !cell) return null
        const c = containers.find(c => movable(c) && containerContainsCell(c, cell))
        if (!c || c.readOnly) return null
        return getTileFromClient(clientX, clientY, tiles) ? null : c.id
    }
    const containerGripAtRef = useRef(containerGripAt)
    containerGripAtRef.current = containerGripAt

    // Escape puts the container back in its place.
    const draggingBox = !!boxDrag
    useEffect(() => {
        if (!draggingBox) return
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') finishBoxDragRef.current(false)
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [draggingBox])

    // Each press handler returns true when the press is its own.
    const pressResizeHandle = (e: ReactPointerEvent, cell: Cell) => {
        if (!selectedContainerId || !onResizeContainerLocal) return false
        const c = containers.find(c => c.id === selectedContainerId)
        const handle = c && !c.readOnly ? handleAtCell(c, cell) : null
        if (!c || !handle) return false
        // Without the capture, a resize that goes under the side panel loses its pointermove and
        // pointerup events: the container is never committed.
        e.currentTarget.setPointerCapture(e.pointerId)
        setResizeState({ containerId: c.id, handle })
        onResizingContainerChange?.(c.id)
        return true
    }

    const pressGrip = (e: ReactPointerEvent, cell: Cell) => {
        const gripped = containerGripAt(e.clientX, e.clientY, cell)
        if (!gripped) return false
        e.currentTarget.setPointerCapture(e.pointerId)
        pendingBoxDragRef.current = { containerId: gripped, grab: cell, origin: { x: e.clientX, y: e.clientY } }
        return true
    }

    // Returns true while a press on a floor is pending, and on the move that lifts the container.
    const promotePendingBox = (e: ReactPointerEvent) => {
        const pendingBox = pendingBoxDragRef.current
        if (!pendingBox) return false
        if (Math.hypot(e.clientX - pendingBox.origin.x, e.clientY - pendingBox.origin.y) < DRAG_THRESHOLD_PX) return true
        pendingBoxDragRef.current = null
        setHoverCell(null)
        setHoverHandle(null)
        setHoverContainerId(null)
        setBoxDrag({ containerId: pendingBox.containerId, grab: pendingBox.grab, delta: { col: 0, row: 0 } })
        return true
    }

    const dragBoxTo = (at: Cell | null) => {
        if (!boxDrag || !at) return
        const delta = { col: at.col - boxDrag.grab.col, row: at.row - boxDrag.grab.row }
        if (delta.col !== boxDrag.delta.col || delta.row !== boxDrag.delta.row) setBoxDrag({ ...boxDrag, delta })
    }

    const hoverGripAt = (clientX: number, clientY: number, cell: Cell | null) => setHoverGripId(containerGripAt(clientX, clientY, cell))

    // `idle`: no pan, drag, drawing nor placement under way on an interactive board.
    const hoverHandleAt = (cell: Cell | null, idle: boolean) => {
        const resizable = idle && selectedContainerId && onResizeContainerLocal
        const selectedContainer = resizable ? containers.find(c => c.id === selectedContainerId) : undefined
        setHoverHandle(selectedContainer && !selectedContainer.readOnly && cell ? handleAtCell(selectedContainer, cell) : null)
    }

    const hoverContainerAt = (cell: Cell | null, idle: boolean) => {
        if ((!onContainerAdd && !onContainerMove) || overAddHandleRef.current) return
        const idleHere = idle && mode !== 'draw'
        const exact = idleHere && cell ? containers.find(c => containerContainsCell(c, cell)) : undefined
        const halo = !exact && idleHere && cell ? containers.find(c => c.id === hoverContainerId && containerContainsCell(c, cell, ADD_HALO)) : undefined
        setHoverContainerId(exact?.id ?? halo?.id ?? null)
    }

    const resizeTo = (cell: Cell | null) => {
        if (!resizeState || !cell || !onResizeContainerLocal) return
        const c = containers.find(ct => ct.id === resizeState.containerId)
        if (!c) return
        const inside = tiles.filter(t => t.containerId === resizeState.containerId && isPlaced(t.position)).map(t => ({ col: t.position.col, row: t.position.row, span: spanOf(t) }))
        onResizeContainerLocal(resizeState.containerId, resizedContainerRect(c, resizeState.handle, cell, inside))
    }

    // Each release handler returns true when the release was its own.
    const releasePendingBox = (e: ReactPointerEvent) => {
        const pendingBox = pendingBoxDragRef.current
        if (!pendingBox) return false
        pendingBoxDragRef.current = null
        if (e.type !== 'pointercancel') {
            onContainerSelect?.(pendingBox.containerId)
            onTileSelect?.(null)
        }
        return true
    }

    const releaseBoxDrag = (e: ReactPointerEvent) => {
        if (!boxDrag) return false
        finishBoxDrag(e.type !== 'pointercancel')
        return true
    }

    const releaseResize = () => {
        if (!resizeState) return false
        onResizeContainerCommit?.(resizeState.containerId)
        onResizingContainerChange?.(null)
        setResizeState(null)
        return true
    }

    const clearHover = () => {
        setHoverHandle(null)
        setHoverContainerId(null)
        setHoverGripId(null)
        // Safety net: if a "+" vanished under the pointer (its container deleted), leaving the
        // canvas resets the flag rather than freezing the hover for good.
        overAddHandleRef.current = false
        setAddSide(null)
    }

    // With a finger, a floor is taken by a held press, so it does not steal the pan.
    const touchGrab = useMemo(
        () => ({
            grabAt(clientX: number, clientY: number) {
                if (placementActive || boxDragRef.current) return false
                const cell = getGridCoordsFromClient(clientX, clientY)
                const containerId = containerGripAtRef.current(clientX, clientY, cell)
                if (!containerId || !cell) return false
                touchGrabRef.current = { containerId, grab: cell }
                return true
            },
            onGrabHold(clientX: number, clientY: number) {
                setHoldPoint(getWorldCoords(clientX, clientY))
            },
            onGrabStart() {
                setHoldPoint(null)
                const grabbed = touchGrabRef.current
                if (grabbed) setBoxDrag({ ...grabbed, delta: { col: 0, row: 0 } })
            },
            onGrabMove(clientX: number, clientY: number) {
                const held = boxDragRef.current
                const cell = getGridCoordsFromClient(clientX, clientY)
                if (held && cell) setBoxDrag({ ...held, delta: { col: cell.col - held.grab.col, row: cell.row - held.grab.row } })
            },
            onGrabEnd(committed: boolean) {
                setHoldPoint(null)
                touchGrabRef.current = null
                if (boxDragRef.current) finishBoxDragRef.current(committed)
            },
        }),
        [placementActive, getGridCoordsFromClient, getWorldCoords]
    )

    return {
        hoverContainerId,
        addSide,
        addSidesByContainer,
        handleAddSideHover,
        handleContainerAdd,
        boxDrag,
        boxDrop,
        settlingContainerId,
        holdPoint,
        hoverGripId,
        resizeState,
        hoverHandle,
        pressResizeHandle,
        pressGrip,
        promotePendingBox,
        dragBoxTo,
        hoverGripAt,
        hoverHandleAt,
        hoverContainerAt,
        resizeTo,
        releasePendingBox,
        releaseBoxDrag,
        releaseResize,
        clearHover,
        touchGrab,
    }
}
