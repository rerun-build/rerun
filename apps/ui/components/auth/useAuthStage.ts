'use client'

import { agentTileStyle } from '@rerun/ui/iso-grid'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useMemo } from 'react'

import { buildAuthStage, stageLinkId } from './auth-stage-board'
import { useStageScript } from './useStageScript'

// The auth backdrop scene, ready to paint: the geometry of auth-stage-board, replayed by
// useStageScript. Shared by the web's full-frame backdrop and the iOS app's, which differ only by
// their camera.
export function useAuthStage() {
    const stage = useMemo(() => buildAuthStage(), [])
    const animated = !usePrefersReducedMotion()

    const { statuses, hotLinks } = useStageScript({ script: stage.script, enabled: animated })

    // Everything lit at this instant, all agents together: several links at once is what tells that
    // work happens in parallel. A collaborating agent holds two: the call to its tool and the beam to
    // its partner.
    const hot = useMemo(() => new Set(Object.values(hotLinks).flat()), [hotLinks])

    // The entrance cascade is carried by CSS (dropDelay / appearDelay): all tiles are mounted from the
    // start, no timer reveals them in waves.
    const tiles = useMemo(() => {
        if (!animated) return stage.tiles
        return stage.tiles.map(tile => {
            const placed = { ...tile, justPlaced: true, dropDelay: stage.dropDelays.get(tile.id) }
            const status = statuses[tile.id]
            // `idle` falls back to the original style: connectors have no status, and agentTileStyle would
            // repaint them as agent tiles.
            if (!status || status === 'idle') return placed
            return { ...placed, style: agentTileStyle(status, tile.ariaLabel ?? '') }
        })
    }, [animated, stage, statuses])

    // The plumbing is laid once and for all: it is traced on entry then stays, current included. A beam
    // is mounted only while it happens, which sets it apart from an installation, whether it links two
    // agents or overlays a tool's cable to show the call passing through. Under prefers-reduced-motion
    // the scene is stopped: no link at all, since a cable's comet has no off switch.
    const links = useMemo(() => {
        if (!animated) return []
        return stage.links.flatMap(link => {
            const id = stageLinkId(link.source, link.target)
            if (link.variant === 'cable') return [{ ...link, appearDelay: stage.appearDelays.get(id) }]
            return hot.has(id) ? [link] : []
        })
    }, [animated, stage, hot])

    return { stage, tiles, links, statuses, animated }
}
