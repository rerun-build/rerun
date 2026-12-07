import { ISO_ZOOM, TILE_H, TILE_W } from './iso'
import type { WorldBox } from './board-geometry'
import type { FrameInset } from './types'

// Half extent (world) of the SVG floor, centred on the origin. Drawn larger than the navigable area
// so it always covers the viewport (the pan itself is bounded by the content, see panBoundsFor).
export const SVG_HALF_W = Math.ceil(5000 / TILE_W) * TILE_W
export const SVG_HALF_H = Math.ceil(3000 / TILE_H) * TILE_H

// Margins (world) left around the content by the two framings. The recenter button breathes: it is
// a safety net, not a final framing. fitToContent hugs the content instead, since the container was
// sized for it.
export const RECENTER_PADDING = TILE_W * 2
export const NO_INSET: FrameInset = { left: 0, right: 0 }
export const FIT_PADDING = TILE_W / 2

// Navigation margin (world) around the content: one can pan "around" the Boxes without getting lost
// in a huge void. The floor keeps a small playable area when the grid is empty or holds one Box.
const NAV_MARGIN_X = 6 * TILE_W
const NAV_MARGIN_Y = 6 * TILE_H
const MIN_HALF_W = 1500
const MIN_HALF_H = 900

type Point = { x: number; y: number }
type Frame = { width: number; height: number }

// The framing that fits `box` in `frame`: one rule, shared by the recenter button and by the
// automatic fit of fitToContent. `pad` is the margin (world) left on each side. `inset`: the bands
// the host covers, taken off the frame; a cover that would eat almost the whole width is ignored,
// there would be nothing left to frame in.
export function fitCamera(box: WorldBox, frame: Frame, maxZoom: number, pad = RECENTER_PADDING, inset: FrameInset = NO_INSET) {
    const covered = inset.left + inset.right < frame.width * 0.75 ? inset : NO_INSET
    const width = frame.width - covered.left - covered.right
    const zoom = Math.min(maxZoom, Math.max(ISO_ZOOM.min, Math.min(width / (box.right - box.left + pad * 2), frame.height / (box.bottom - box.top + pad * 2))))
    return { zoom, pan: { x: -(box.left + box.right) / 2 + (covered.left - covered.right) / 2 / zoom, y: -(box.top + box.bottom) / 2 } }
}

// The navigable area: the content plus a margin, with a floor. Only the interactive board
// (showViewControls) is bounded by its content; read-only uses (marketing backgrounds, previews) keep
// the inherited extent so their initial framing does not move.
export function panBoundsFor(contentBox: WorldBox | null, showViewControls: boolean): WorldBox {
    if (!showViewControls) return { left: -SVG_HALF_W, right: SVG_HALF_W, top: -SVG_HALF_H, bottom: SVG_HALF_H }
    const b = contentBox ?? { left: 0, right: 0, top: 0, bottom: 0 }
    return {
        left: Math.min(b.left - NAV_MARGIN_X, -MIN_HALF_W),
        right: Math.max(b.right + NAV_MARGIN_X, MIN_HALF_W),
        top: Math.min(b.top - NAV_MARGIN_Y, -MIN_HALF_H),
        bottom: Math.max(b.bottom + NAV_MARGIN_Y, MIN_HALF_H),
    }
}

// Bounds the pan to the navigable area: no scrolling into the void beyond it. When that area is
// smaller than the viewport (strong zoom out, little content), the axis is centred.
export function clampPanToBounds(p: Point, zoom: number, frame: Frame, anchorFrac: Point, bounds: WorldBox): Point {
    // A frame not measured yet: the bounds would cross and the clamp would silently recentre.
    if (frame.width === 0 || frame.height === 0) return p
    const anchorX = frame.width * anchorFrac.x
    const anchorY = frame.height * anchorFrac.y
    const maxX = -anchorX / zoom - bounds.left
    const minX = (frame.width - anchorX) / zoom - bounds.right
    const maxY = -anchorY / zoom - bounds.top
    const minY = (frame.height - anchorY) / zoom - bounds.bottom
    const clampAxis = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)))
    return { x: clampAxis(p.x, minX, maxX), y: clampAxis(p.y, minY, maxY) }
}

export function anchorFraction(worldAnchor: { left: string; top: string }): Point {
    return {
        x: (parseFloat(worldAnchor.left) || 0) / 100,
        y: (parseFloat(worldAnchor.top) || 0) / 100,
    }
}
