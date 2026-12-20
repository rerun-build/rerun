export const GRID_SIZE = 12
export const TILE_W = 56
export const TILE_H = 28
export const DIAMOND = 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)'

// Thickness of a flat tile, and a buddy's height as a share of its footprint's width.
export const BLOCK_HEIGHT = 7
export const BUDDY_HEIGHT_RATIO = 15 / 80

// Bounds of the zoom the person drives (buttons, keys, wheel, pinch) and one step of a button or a key.
export const ISO_ZOOM = { min: 0.3, max: 3, step: 1.2 } as const

// Colour of the four light walls of a highlighted tile, when its style imposes no other: the grid's
// neutral light (brand purple in light, white in dark).
export const ISO_HALO_COLOR = 'var(--iso-halo, #fff)'

// Dimming: what the scene leaves behind when it brings a region forward. Low enough that only a trace of
// the board remains around, high enough that the return reads as a relighting and not an appearance.
// One value for the three layers (tiles, containers, links), otherwise the scene fades out in three steps.
export const ISO_DIM_OPACITY = 0.1
export const ISO_DIM_MS = 300

// A tile occupies a span×span block of cells. Its position (col,row) is the anchor = north cell (top
// corner) of the block. DEFAULT_SPAN reproduces the former agent footprint (2×2).
export const DEFAULT_SPAN = 2
// Backward-compatible alias: server/store code still consumes AGENT_SPAN via @rerun/iso-grid/iso.
export const AGENT_SPAN = DEFAULT_SPAN

// "Unplaced" sentinel. col < 0 cannot be trusted: a space can live at negative columns, so a legitimately
// placed agent has a negative col there. -100000 is out of reach of any coordinate reachable by pan/zoom.
export const UNPLACED_COL = -100000
export function isPlaced(pos: { col: number }) {
    return pos.col > UNPLACED_COL
}

// How far a tile's top face stands above the floor. Everything anchored to the top of a tile
// (bubbles, halo, framing) reads it here, so a buddy and a flat tile are measured the same way.
export function tileTopLift(style: { depth?: number; buddy?: BuddyFootprint }, span = DEFAULT_SPAN) {
    return style.buddy ? span * TILE_W * BUDDY_HEIGHT_RATIO * buddyFootprintShare(style) : style.depth ?? BLOCK_HEIGHT
}

type BuddyFootprint = true | { footprintShare?: number }

// The sticker printed on a buddy's top: its side as a share of the top's half-width. At √2 it would
// fill the top corner to corner.
export const BUDDY_STICKER_SHARE = 0.86
// Drawn smaller than this, a buddy's sticker would be a speck of two or three pixels.
export const BUDDY_STICKER_MIN_SIZE = 18

// A buddy's name pill rests on the back of its head, just clear of the sticker printed in the middle
// of its top. Higher, it would cover the face of a coworker parked right behind it.
export const BUDDY_LABEL_HEIGHT = 14
const BUDDY_NAME_STICKER_GAP = 1
// Room left between the name and what floats over a named buddy (badges, bubbles, toasts, framing).
const BUDDY_NAME_HEAD_GAP = 3

type HeadStyle = { depth?: number; buddy?: BuddyFootprint; label?: string | null; status?: { pinned?: unknown } | null }

// How far a buddy's name stands above the back corner of its top, from the half-height of that top
// on screen: the sticker leaves only the back tip of the top bare.
export function buddyNameOverhang(topHalfHeight: number) {
    const clearAboveSticker = topHalfHeight * (1 - BUDDY_STICKER_SHARE / Math.SQRT2)
    return Math.max(0, BUDDY_LABEL_HEIGHT + BUDDY_NAME_STICKER_GAP - clearAboveSticker)
}

export function tileHeadLift(style: HeadStyle, span = DEFAULT_SPAN) {
    const named = !!style.buddy && (style.label != null || !!style.status?.pinned)
    if (!named) return tileTopLift(style, span)
    const topHalfHeight = ((span * TILE_H) / 2) * buddyFootprintShare(style)
    return tileTopLift(style, span) + buddyNameOverhang(topHalfHeight) + BUDDY_NAME_HEAD_GAP
}

// The share of its footprint's width a buddy fills: the rest is floor left showing around it, so
// two neighbours never touch. It shrinks as a whole, height included.
export const BUDDY_FOOTPRINT_SHARE = 0.8

export function buddyFootprintShare(style: { buddy?: BuddyFootprint }) {
    return (typeof style.buddy === 'object' ? style.buddy.footprintShare : undefined) ?? BUDDY_FOOTPRINT_SHARE
}

export function isoPosition(col: number, row: number) {
    return {
        left: (col - row) * (TILE_W / 2),
        top: (col + row) * (TILE_H / 2),
    }
}

// Sort base of blocks: above the floor, the containers' diamond (9000) and the links.
export const TILE_Z_BASE = 10001

// z-index of a block anchored at (col,row): sorted on its front (south) corner. An anchor may be
// fractional (an affordance set between two cells) while z-index only accepts an integer: we truncate
// backwards, never forwards. At equal depth the block must win, it has volume above the floor; rounding
// to nearest would bring a decal back in front of it.
export function tileZ(col: number, row: number, span = 1, base = TILE_Z_BASE) {
    return Math.floor(col + row + 2 * (span - 1) + base)
}

// Is the cell (c,r) covered by a tile of footprint `span` anchored at (col,row)?
export function tileCoversCell(col: number, row: number, c: number, r: number, span = DEFAULT_SPAN) {
    return c >= col && c < col + span && r >= row && r < row + span
}

// Do two tiles (anchors a/b, footprints spanA/spanB) overlap? Generic AABB test.
// For two 2×2 anchors, reduces to the historical behaviour (|dc| < 2 && |dr| < 2).
export function tilesOverlap(a: { col: number; row: number }, b: { col: number; row: number }, spanA = DEFAULT_SPAN, spanB = DEFAULT_SPAN) {
    return a.col < b.col + spanB && b.col < a.col + spanA && a.row < b.row + spanB && b.row < a.row + spanA
}
export const agentsOverlap = (a: { col: number; row: number }, b: { col: number; row: number }) => tilesOverlap(a, b, DEFAULT_SPAN, DEFAULT_SPAN)

export function screenToGrid(screenX: number, screenY: number) {
    const col = Math.floor((screenX / (TILE_W / 2) + screenY / (TILE_H / 2)) / 2)
    const row = Math.floor((screenY / (TILE_H / 2) - screenX / (TILE_W / 2)) / 2)
    return { col, row }
}

// Deterministic randomness (FNV-1a) seeded on a string. Grids are prerendered on the server, so a
// Math.random() at render would break hydration: every visual jitter goes through here.
export function hashUnit(input: string, salt: number) {
    let h = (0x811c9dc5 ^ salt) >>> 0
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    return ((h >>> 0) % 10000) / 10000
}

// The 4 faces (edges) of a container's diamond, named by the two tips they join. Each faces a grid
// direction: 'top-right' → decreasing row, 'bottom-right' → increasing col, 'bottom-left' → increasing
// row, 'top-left' → decreasing col.
export type ContainerSide = 'top-right' | 'bottom-right' | 'bottom-left' | 'top-left'

export const CONTAINER_SIDES: readonly ContainerSide[] = ['top-right', 'bottom-right', 'bottom-left', 'top-left']

// A container's rect, in grid cells. The bounds are not necessarily ordered: a container drawn upwards
// has a col_end smaller than its col_start.
export type ContainerCells = { col_start: number; row_start: number; col_end: number; row_end: number }

// The four tips of a container's diamond, the ones grabbed to resize it.
export type ContainerHandle = 'top' | 'right' | 'bottom' | 'left'

// Minimum size of a container on each axis: a default tile's footprint, plus one cell of play on each
// side. This floor does not constrain placement: a tile may touch any edge of the container.
export const MIN_CONTAINER_SPAN = DEFAULT_SPAN + 2

// Ordered bounds of a rect. Everything below reasons on them rather than on col_start/col_end.
export function containerCellRange(rect: ContainerCells) {
    return {
        colMin: Math.min(rect.col_start, rect.col_end),
        colMax: Math.max(rect.col_start, rect.col_end),
        rowMin: Math.min(rect.row_start, rect.row_end),
        rowMax: Math.max(rect.row_start, rect.row_end),
    }
}

// Clamps the anchor so the whole span×span footprint fits within the given bounds.
export function clampAnchorToRange(range: ReturnType<typeof containerCellRange>, span: number, anchor: { col: number; row: number }) {
    return {
        col: Math.max(range.colMin, Math.min(range.colMax - (span - 1), anchor.col)),
        row: Math.max(range.rowMin, Math.min(range.rowMax - (span - 1), anchor.row)),
    }
}

// Does the span×span footprint anchored at (anchor) fit entirely in the container?
export function containerContainsTile(rect: ContainerCells, anchor: { col: number; row: number }, span: number) {
    const { colMin, colMax, rowMin, rowMax } = containerCellRange(rect)
    return anchor.col >= colMin && anchor.col + (span - 1) <= colMax && anchor.row >= rowMin && anchor.row + (span - 1) <= rowMax
}

// Why a tile cannot be placed at `anchor`: its footprint lies in no container at all, lies in a
// container that is not a target (`containers` holds every container of the board), or overlaps a
// placed tile. `ignoreTileId` is the tile being placed, which never blocks itself.
export type PlacementRefusal = 'outside' | 'elsewhere' | 'occupied'

export function placementRefusal(anchor: { col: number; row: number }, span: number, targets: readonly ContainerCells[], tiles: readonly { id: string; position: { col: number; row: number }; span?: number }[], ignoreTileId?: string | null, containers: readonly ContainerCells[] = targets): PlacementRefusal | null {
    if (!targets.some(target => containerContainsTile(target, anchor, span))) return containers.some(container => containerContainsTile(container, anchor, span)) ? 'elsewhere' : 'outside'
    if (tiles.some(tile => tile.id !== ignoreTileId && isPlaced(tile.position) && tilesOverlap(anchor, tile.position, span, tile.span ?? DEFAULT_SPAN))) return 'occupied'
    return null
}

// New rect of a container whose handle `handle` is dragged to cell `cell`. It always wraps its tiles and
// never goes below MIN_CONTAINER_SPAN. The dragged side is the one that backs off when the floor is
// reached, the opposite one does not move.
export function resizedContainerRect(rect: ContainerCells, handle: ContainerHandle, cell: { col: number; row: number }, tiles: readonly { col: number; row: number; span: number }[]): ContainerCells {
    const { colMin, colMax, rowMin, rowMax } = containerCellRange(rect)
    let colStart = colMin
    let colEnd = colMax
    let rowStart = rowMin
    let rowEnd = rowMax

    switch (handle) {
        case 'top':
            colStart = cell.col
            rowStart = cell.row
            break
        case 'right':
            colEnd = cell.col
            rowStart = cell.row
            break
        case 'bottom':
            colEnd = cell.col
            rowEnd = cell.row
            break
        case 'left':
            colStart = cell.col
            rowEnd = cell.row
            break
    }

    if (tiles.length > 0) {
        colStart = Math.min(colStart, ...tiles.map(t => t.col))
        colEnd = Math.max(colEnd, ...tiles.map(t => t.col + (t.span - 1)))
        rowStart = Math.min(rowStart, ...tiles.map(t => t.row))
        rowEnd = Math.max(rowEnd, ...tiles.map(t => t.row + (t.span - 1)))
    }

    let low = { col: Math.min(colStart, colEnd), row: Math.min(rowStart, rowEnd) }
    let high = { col: Math.max(colStart, colEnd), row: Math.max(rowStart, rowEnd) }

    if (high.col - low.col < MIN_CONTAINER_SPAN - 1) {
        if (handle === 'top' || handle === 'left') low = { ...low, col: high.col - (MIN_CONTAINER_SPAN - 1) }
        else high = { ...high, col: low.col + (MIN_CONTAINER_SPAN - 1) }
    }
    if (high.row - low.row < MIN_CONTAINER_SPAN - 1) {
        if (handle === 'top' || handle === 'right') low = { ...low, row: high.row - (MIN_CONTAINER_SPAN - 1) }
        else high = { ...high, row: low.row + (MIN_CONTAINER_SPAN - 1) }
    }

    return { col_start: low.col, col_end: high.col, row_start: low.row, row_end: high.row }
}

// Positioned diamond of a container: `bounds` is in world coordinates (worldOffset applied), `corners`
// and `path` are local to this box. Shared by the container's rendering and the affordances set on its
// edges, so the geometry is computed in one place.
export function containerDiamond(rect: ContainerCells, worldOffset: { left: number; top: number }) {
    const colStart = Math.min(rect.col_start, rect.col_end)
    const colEnd = Math.max(rect.col_start, rect.col_end)
    const rowStart = Math.min(rect.row_start, rect.row_end)
    const rowEnd = Math.max(rect.row_start, rect.row_end)

    const topCorner = isoPosition(colStart, rowStart)
    const rightCorner = isoPosition(colEnd + 1, rowStart)
    const bottomCorner = isoPosition(colEnd + 1, rowEnd + 1)
    const leftCorner = isoPosition(colStart, rowEnd + 1)

    const points = [topCorner, rightCorner, bottomCorner, leftCorner]
    const allLefts = points.map(p => p.left + TILE_W / 2)
    const allTops = points.map(p => p.top)

    const minLeft = Math.min(...allLefts)
    const maxLeft = Math.max(...allLefts)
    const minTop = Math.min(...allTops)
    const maxTop = Math.max(...allTops)

    const local = (p: { left: number; top: number }) => ({ x: p.left + TILE_W / 2 - minLeft, y: p.top - minTop })
    const corners = { top: local(topCorner), right: local(rightCorner), bottom: local(bottomCorner), left: local(leftCorner) }

    return {
        bounds: { left: minLeft + worldOffset.left, top: minTop + worldOffset.top, width: maxLeft - minLeft, height: maxTop - minTop },
        corners,
        path: `M ${corners.top.x},${corners.top.y} L ${corners.right.x},${corners.right.y} L ${corners.bottom.x},${corners.bottom.y} L ${corners.left.x},${corners.left.y} Z`,
    }
}

// Middle of a container's face, in cell coordinates. A face runs from start to end + 1, so its middle is
// (start + end + 1) / 2. Shared by the "+" mark set against the face and by the neighbouring Box rect
// computation, so both sit on the same axis.
export function containerFaceCenter(rect: ContainerCells, side: ContainerSide) {
    const colStart = Math.min(rect.col_start, rect.col_end)
    const colEnd = Math.max(rect.col_start, rect.col_end)
    const rowStart = Math.min(rect.row_start, rect.row_end)
    const rowEnd = Math.max(rect.row_start, rect.row_end)

    const midCol = (colStart + colEnd + 1) / 2
    const midRow = (rowStart + rowEnd + 1) / 2

    switch (side) {
        case 'top-right':
            return { col: midCol, row: rowStart }
        case 'bottom-right':
            return { col: colEnd + 1, row: midRow }
        case 'bottom-left':
            return { col: midCol, row: rowEnd + 1 }
        case 'top-left':
            return { col: colStart, row: midRow }
    }
}
