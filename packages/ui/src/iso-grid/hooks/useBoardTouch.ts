'use client'

import { useMemo, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { containerContainsCell, type Cell } from '../board-geometry'
import type { PlacementRefusal } from '../iso'
import type { Container, IsoGridProps, Tile } from '../types'
import { useTouchGestures } from './useTouchGestures'

type TouchGrab = {
    grabAt: (clientX: number, clientY: number) => boolean
    onGrabHold: (clientX: number, clientY: number) => void
    onGrabStart: () => void
    onGrabMove: (clientX: number, clientY: number) => void
    onGrabEnd: (committed: boolean) => void
}

type BoardTouchOptions = {
    containerRef: RefObject<HTMLDivElement | null>
    enabled: boolean
    tiles: Tile[]
    containers: Container[]
    placementActive: boolean
    onConfirmPlacement: IsoGridProps['onConfirmPlacement']
    onPlacementRefused: IsoGridProps['onPlacementRefused']
    onTileSelect: IsoGridProps['onTileSelect']
    onContainerSelect: IsoGridProps['onContainerSelect']
    resolvePlacementAtClientPoint: (clientX: number, clientY: number) => { anchor: Cell; refusal: PlacementRefusal | null } | null
    getGridCoordsFromClient: (clientX: number, clientY: number) => Cell | null
    getTileFromClient: (clientX: number, clientY: number, candidates: Tile[]) => Tile | undefined
    setHoverCell: Dispatch<SetStateAction<Cell | null>>
    panByTouch: (dx: number, dy: number) => void
    zoomByPinch: (scaleFactor: number) => void
    touchGrab: TouchGrab
}

// The board under a finger: one-finger pan, pinch zoom, tap to select or place, and the held press
// that takes a container.
export function useBoardTouch({
    containerRef,
    enabled,
    tiles,
    containers,
    placementActive,
    onConfirmPlacement,
    onPlacementRefused,
    onTileSelect,
    onContainerSelect,
    resolvePlacementAtClientPoint,
    getGridCoordsFromClient,
    getTileFromClient,
    setHoverCell,
    panByTouch,
    zoomByPinch,
    touchGrab,
}: BoardTouchOptions) {
    const touchTilesRef = useRef(tiles)
    touchTilesRef.current = tiles
    const touchContainersRef = useRef(containers)
    touchContainersRef.current = containers

    const touchCallbacks = useMemo(
        () => ({
            onPan: panByTouch,
            onZoom: zoomByPinch,
            onTap(clientX: number, clientY: number) {
                // While placing, the tap stands for the mouse's hover and click. An invalid tap keeps
                // the draft active and leaves its red ghost visible to show where to try again.
                if (placementActive && onConfirmPlacement) {
                    const placement = resolvePlacementAtClientPoint(clientX, clientY)
                    if (!placement) return
                    setHoverCell(placement.anchor)
                    if (placement.refusal) onPlacementRefused?.(placement.refusal)
                    else onConfirmPlacement(placement.anchor)
                    return
                }

                if (!onTileSelect && !onContainerSelect) return
                const cell = getGridCoordsFromClient(clientX, clientY)
                if (!cell) return

                const tappedTile = onTileSelect ? getTileFromClient(clientX, clientY, touchTilesRef.current) : undefined
                if (tappedTile && (tappedTile.selectable ?? true)) {
                    onTileSelect?.(tappedTile.id)
                    onContainerSelect?.(null)
                    return
                }

                const tappedContainer = onContainerSelect ? touchContainersRef.current.find(c => containerContainsCell(c, cell)) : undefined
                if (tappedContainer) {
                    onContainerSelect?.(tappedContainer.id)
                    onTileSelect?.(null)
                } else {
                    onTileSelect?.(null)
                    onContainerSelect?.(null)
                }
            },
            ...touchGrab,
        }),
        [placementActive, onConfirmPlacement, onPlacementRefused, resolvePlacementAtClientPoint, getGridCoordsFromClient, getTileFromClient, onTileSelect, onContainerSelect, setHoverCell, panByTouch, zoomByPinch, touchGrab]
    )

    useTouchGestures(containerRef, touchCallbacks, enabled)
}
