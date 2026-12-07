'use client'

import { useCallback, type RefObject } from 'react'
import { DEFAULT_SPAN, TILE_H, TILE_W, screenToGrid } from '../iso'
import { CENTER_ISO, tileUnderPoint } from '../board-geometry'
import type { Tile } from '../types'

type Point = { x: number; y: number }

// Turns a point of the screen into what lies under it on the board, through the current camera.
export function useBoardCoords(containerRef: RefObject<HTMLDivElement | null>, zoom: number, pan: Point, anchorFrac: Point) {
    const getGameCoords = useCallback(
        (clientX: number, clientY: number) => {
            const container = containerRef.current
            if (!container) return null
            const rect = container.getBoundingClientRect()
            const cx = rect.width * anchorFrac.x
            const cy = rect.height * anchorFrac.y

            const mouseX = clientX - rect.left
            const mouseY = clientY - rect.top

            // `clientX` and `rect` are screen pixels, the grid reasons in local pixels: when an
            // ancestor carries a CSS scale (a reduced mockup inside a tile), they are no longer the
            // same unit and the pointer lands beside the tiles. The ratio between the painted box
            // and the layout box gives that factor; it is 1 without a transform.
            const scale = container.offsetWidth > 0 ? rect.width / container.offsetWidth : 1

            const worldX = (mouseX - cx) / (zoom * scale) - pan.x
            const worldY = (mouseY - cy) / (zoom * scale) - pan.y

            return { gameX: worldX + CENTER_ISO.left, gameY: worldY + CENTER_ISO.top }
        },
        [zoom, pan, anchorFrac, containerRef]
    )

    // The 1×1 cell under the pointer (containers: drawing, resizing, selecting).
    const getGridCoordsFromClient = useCallback(
        (clientX: number, clientY: number) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return screenToGrid(g.gameX - TILE_W / 2, g.gameY)
        },
        [getGameCoords]
    )

    const getTileFromClient = useCallback(
        (clientX: number, clientY: number, candidates: Tile[]) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return undefined
            return tileUnderPoint(candidates, g.gameX - TILE_W / 2, g.gameY)
        },
        [getGameCoords]
    )

    // Raw world-layer coordinates under the pointer: the left/top a child of the transformed layer
    // would need to sit under it.
    const getWorldCoords = useCallback(
        (clientX: number, clientY: number) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return { x: g.gameX - CENTER_ISO.left, y: g.gameY - CENTER_ISO.top }
        },
        [getGameCoords]
    )

    // The anchor of a span×span footprint centred on the pointer (hover, drag, placement). The
    // (span-1)/2 tiles offset centres the block under the pointer: -TILE_H/2 for span 2, none for
    // span 1.
    const getTileAnchorFromClient = useCallback(
        (clientX: number, clientY: number, span = DEFAULT_SPAN) => {
            const g = getGameCoords(clientX, clientY)
            if (!g) return null
            return screenToGrid(g.gameX - TILE_W / 2, g.gameY - ((span - 1) * TILE_H) / 2)
        },
        [getGameCoords]
    )

    const getGridCoords = useCallback((e: { clientX: number; clientY: number }) => getGridCoordsFromClient(e.clientX, e.clientY), [getGridCoordsFromClient])

    return { getGridCoordsFromClient, getTileFromClient, getWorldCoords, getTileAnchorFromClient, getGridCoords }
}
