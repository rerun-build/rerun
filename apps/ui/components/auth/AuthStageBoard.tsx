'use client'

import { IsoGrid } from '@rerun/ui/iso-grid'

import { useAuthStage } from './useAuthStage'

// The full-frame backdrop of the auth surfaces. It decides nothing: the scene comes from useAuthStage,
// and this component only frames it.
//
// The scene is a background, not a show, but it must feel alive: people watch it while filling in a
// form, and what they should read in it is a team at work. A tile therefore carries its agent's
// status in the product's colours, unsoftened: amber when it works, cyan with a raised hand when it
// waits for a green light, red while it recovers, blue at rest. An earlier version kept blue
// everywhere and relied on the links alone; the board looked permanently switched off.
//
// It is not a string of lights either, and the script is what holds that: at any moment two or three
// agents out of ten are lit, never the whole board, and a status lasts long enough to be read before
// it changes.

// The framing is measured (fitToContent): no fixed zoom can fill both a 1440x900 and a 1920x1080.
// The cap holds back very large screens, where nothing else bounds the zoom: it sits above the
// product's default desktop zoom so they clear the centre as much as the others, not to enlarge the
// tiles.
const MAX_ZOOM = 2

// A backdrop need not fit entirely: at the scale that makes the four clusters fit the viewport, the
// tiles are too small to read what is happening, and the clusters crowd the form column. So the
// framing is measured on a frame larger than the viewport: the grid fits inside it, the edges
// overflow, and each cluster moves away from the centre proportionally. The frame is enlarged rather
// than the grid scaled in CSS: it is a real zoom, so tiles stay sharp, and pan/clamp stay consistent
// with what is painted.
//
// What the overscan costs is the clusters' extremities, cut by the viewport edge where the mask has
// already faded them.
const OVERSCAN = 1.27
const FRAME_INSET = `${((1 - OVERSCAN) / 2) * 100}%`

// Full frame: only the edge fades, where the default vignette would cut right into the clusters. The
// radii are written as a fraction of the overflowing frame, so they are divided by the overscan to
// land in the same place on screen. An ellipse hollows out the corners much faster than the edges,
// and the four clusters sit precisely in the corners: it is opened until it overflows the viewport,
// otherwise it erases them before the framing cuts them.
const MASK = `radial-gradient(ellipse ${(72 / OVERSCAN).toFixed(1)}% ${(74 / OVERSCAN).toFixed(1)}% at 50% 50%, black 78%, transparent 100%)`

export function AuthStageBoard() {
    const { stage, tiles, links } = useAuthStage()

    return (
        <div className="absolute" style={{ inset: FRAME_INSET }}>
            <IsoGrid
                tiles={tiles}
                containers={stage.containers}
                liveLinks={links}
                // Nothing is selectable on a backdrop: the selection halo would read as a UI artifact.
                selectedTileId={null}
                worldAnchor={{ left: '50%', top: '50%' }}
                fitToContent
                initialZoomDesktop={MAX_ZOOM}
                initialZoomMobile={MAX_ZOOM}
                mask={MASK}
                scrollGestures={false}
            />
        </div>
    )
}
