'use client'

import { useCallback, useMemo } from 'react'
import { DEFAULT_SPAN, clampAnchorToRange, containerCellRange, placementRefusal } from '../iso'
import { spanOf, type Cell } from '../board-geometry'
import type { Container, IsoGridProps, Tile } from '../types'

type PlacementOptions = {
    tiles: Tile[]
    containers: Container[]
    placingTileId: string | null
    placing: boolean
    placingTile: IsoGridProps['placingTile']
    placementContainerId: string | null
    clampPlacementToContainer: boolean
    getTileAnchorFromClient: (clientX: number, clientY: number, span?: number) => Cell | null
}

// Placing a tile: an existing unplaced one (placingTileId) or a new draft (placing).
export function usePlacement({ tiles, containers, placingTileId, placing, placingTile, placementContainerId, clampPlacementToContainer, getTileAnchorFromClient }: PlacementOptions) {
    const placementActive = !!placingTileId || placing

    // Where the placement may land: the container the host imposes when there is one, otherwise any.
    // An imposed id that cannot be found leaves no target, so no valid drop, rather than a silent
    // free placement.
    const placementTargets = useMemo(() => containers.filter(c => !c.readOnly && (!placementContainerId || c.id === placementContainerId)), [placementContainerId, containers])

    const placingTileObj = placingTileId ? tiles.find(t => t.id === placingTileId) : undefined
    const placeSpan = placingTileObj ? spanOf(placingTileObj) : placingTile?.span ?? DEFAULT_SPAN
    const placeStyle = placingTileObj?.style ?? placingTile?.style ?? { color: 'var(--iso-tile-muted)' }

    // Resolves a placement from a point of the screen, whatever the input device: mouse and touch
    // share exactly the same centring, clamp and collision check.
    const resolvePlacementAtClientPoint = useCallback(
        (clientX: number, clientY: number) => {
            const rawAnchor = getTileAnchorFromClient(clientX, clientY, placeSpan)
            if (!rawAnchor) return null

            const c = clampPlacementToContainer ? placementTargets[0] : undefined
            const anchor = c ? clampAnchorToRange(containerCellRange(c), placeSpan, rawAnchor) : rawAnchor
            return { anchor, refusal: placementRefusal(anchor, placeSpan, placementTargets, tiles, placingTileId, containers) }
        },
        [getTileAnchorFromClient, placeSpan, clampPlacementToContainer, placementTargets, tiles, placingTileId, containers]
    )

    return { placementActive, placementTargets, placeSpan, placeStyle, resolvePlacementAtClientPoint }
}
