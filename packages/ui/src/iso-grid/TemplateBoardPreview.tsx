'use client'

import type { TemplateConnector } from '@rerun/contracts'
import { useMemo } from 'react'

import { cn } from '../cn'
import { IsoGrid } from './IsoGrid'
import { useLivingBoard } from './hooks/useLivingBoard'
import { useOnScreen } from './hooks/useOnScreen'
import { usePrefersReducedMotion } from '../motion'
import { useRenderedFrame } from './hooks/useRenderedFrame'
import { agentTileStyle } from './presets'
import { type BoardAgent, buildTemplateBoard, frameTemplateBoard, templateLinkId } from './template-board-geometry'

export type { BoardAgent } from './template-board-geometry'

// Default ceiling is IsoGrid's own desktop zoom: a one-agent board fills its canvas at a tile scale
// the product already uses elsewhere, instead of turning into a handful of huge diamonds. It is
// calibrated for a tall slot next to a block of text (the OG card); a surface that gives the board
// the whole frame, like a card thumbnail, raises it or the board floats in an empty grid.
const DEFAULT_MAX_ZOOM = 1.8

export function TemplateBoardPreview({
    agents,
    connectors,
    className,
    maxZoom = DEFAULT_MAX_ZOOM,
    alive = false,
    highlightedConnectorSlugs,
}: {
    agents: BoardAgent[]
    connectors: TemplateConnector[]
    className?: string
    maxZoom?: number
    // Highlighted connectors: their tile carries a breathing halo. A slug listed here but absent from
    // the board (not placed for lack of room, or not among an agent's connectors) is simply ignored.
    // Default: none.
    highlightedConnectorSlugs?: readonly string[]
    // Brings the board to life: it lands in a cascade, then each agent changes state at its own pace
    // and lights one of its cables when it works. Costly in renders, so reserved for ephemeral
    // surfaces (hover): a captured thumbnail or a permanent panel leaves it false.
    alive?: boolean
}) {
    const { ref, frame } = useRenderedFrame()
    const reducedMotion = usePrefersReducedMotion()
    const animated = alive && !reducedMotion
    const onScreen = useOnScreen(ref)

    // Memoised on the content, not the reference: a caller writing its list as an inline literal
    // would otherwise rebuild the whole geometry on every render, and the entry cascade would restart
    // from zero under its own feet.
    const highlightedKey = [...(highlightedConnectorSlugs ?? [])].sort().join(',')
    const geometry = useMemo(() => buildTemplateBoard(agents, connectors, new Set(highlightedKey ? highlightedKey.split(',') : [])), [agents, connectors, highlightedKey])
    const { statuses, hotLinks } = useLivingBoard({
        agentKeys: geometry.agentKeys,
        linkIdsByAgent: geometry.linkIdsByAgent,
        startDelays: geometry.wakeDelays,
        enabled: animated,
        paused: !onScreen,
    })

    // The entry cascade is carried entirely by CSS (dropDelay / appearDelay): all tiles are mounted
    // at once, no timer reveals them in waves.
    const tiles = useMemo(() => {
        if (!animated) return geometry.tiles
        return geometry.tiles.map(tile => {
            const status = statuses[tile.id]
            const placed = { ...tile, justPlaced: true, dropDelay: geometry.dropDelays.get(tile.id) }
            return status ? { ...placed, style: agentTileStyle(status, tile.ariaLabel ?? '') } : placed
        })
    }, [animated, geometry, statuses])

    const links = useMemo(() => {
        if (!animated) return geometry.links
        // One cable per working agent, not a single one for the whole board: several currents at once
        // is what tells that work happens in parallel.
        const hot = new Set(Object.values(hotLinks).filter((id): id is string => id !== null))
        return geometry.links.map(link => {
            const id = templateLinkId(link.source, link.target)
            return { ...link, appearDelay: geometry.appearDelays.get(id), variant: hot.has(id) ? ('beam' as const) : link.variant }
        })
    }, [animated, geometry, hotLinks])

    if (geometry.agentCount === 0) return null

    // IsoGrid reads its initial camera once, on mount, so the grid waits for the measurement rather
    // than mounting at the wrong zoom and being remounted. The frame is computed on the geometry and
    // never on the animated tiles, so the cascade never moves the camera under itself.
    const camera = frame ? frameTemplateBoard(geometry.tiles, frame, maxZoom) : null

    return (
        <div ref={ref} className={cn('relative overflow-hidden', className)}>
            {camera && (
                <IsoGrid
                    tiles={tiles}
                    containers={[]}
                    liveLinks={links}
                    initialPan={camera.pan}
                    initialZoomDesktop={camera.zoom}
                    initialZoomMobile={camera.zoom}
                    scrollGestures={false}
                    canDraw={false}
                />
            )}
        </div>
    )
}
