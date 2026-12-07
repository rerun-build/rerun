import { DEFAULT_SPAN, GRID_SIZE, TILE_H, TILE_W, containerCellRange, isPlaced, isoPosition, screenToGrid, tileCoversCell, tileHeadLift, tileTopLift, tileZ } from './iso'
import type { Container, ContainerCellRect, ContainerHandle, Tile, WorldOffset } from './types'

export type Cell = { col: number; row: number }
type CellRange = ReturnType<typeof containerCellRange>
export type WorldBox = { left: number; right: number; top: number; bottom: number }

// How far a press on a movable tile or container must travel on screen to become a drag. Below it,
// the release counts as a click and selects it. Holding still never arms anything.
export const DRAG_THRESHOLD_PX = 4

// A constant world offset (made of constants only), frozen at module level to keep one reference
// across renders: a new object would break the memoization of every child on hover.
export const CENTER_ISO = isoPosition(GRID_SIZE / 2, GRID_SIZE / 2)
export const WORLD_OFFSET = { left: -CENTER_ISO.left, top: -CENTER_ISO.top }

export const spanOf = (t: Tile) => t.span ?? DEFAULT_SPAN

// The diamond is centred on the anchor whatever the footprint (that is what TileBlock paints), so
// the box starts half a footprint to its left, not half a cell.
export function tileBox(col: number, row: number, span: number, worldOffset: WorldOffset) {
    const p = isoPosition(col, row)
    return { left: p.left - (span * TILE_W - TILE_W) / 2 + worldOffset.left, top: p.top + worldOffset.top, width: span * TILE_W, height: span * TILE_H }
}

// The tile painted under a point of the grid. A block stands above its footprint, so it is hit over
// everything it paints, its raised top included, and the one in front wins: a pointer on the top of
// a buddy would otherwise land on the cells behind it.
export function tileUnderPoint(tiles: Tile[], x: number, y: number) {
    let hit: Tile | undefined
    for (const tile of tiles) {
        if (!isPlaced(tile.position)) continue
        const span = spanOf(tile)
        const lift = tileTopLift(tile.style, span)
        const covered = [0, lift / 2, lift].some(rise => {
            const cell = screenToGrid(x, y + rise)
            return tileCoversCell(tile.position.col, tile.position.row, cell.col, cell.row, span)
        })
        if (covered && (!hit || tileZ(tile.position.col, tile.position.row, span) > tileZ(hit.position.col, hit.position.row, spanOf(hit)))) hit = tile
    }
    return hit
}

// The world box of what the board really holds: placed tiles with their heads, and containers.
// null on an empty grid.
export function contentWorldBox(tiles: Tile[], containers: Container[], worldOffset: WorldOffset): WorldBox | null {
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const t of tiles) {
        const b = tileBox(t.position.col, t.position.row, spanOf(t), worldOffset)
        left = Math.min(left, b.left)
        right = Math.max(right, b.left + b.width)
        top = Math.min(top, b.top - tileHeadLift(t.style, spanOf(t)))
        bottom = Math.max(bottom, b.top + b.height)
    }
    for (const c of containers) {
        const b = containerWorldBox(c, worldOffset)
        left = Math.min(left, b.left)
        right = Math.max(right, b.right)
        top = Math.min(top, b.top)
        bottom = Math.max(bottom, b.bottom)
    }
    if (!Number.isFinite(left)) return null
    return { left, right, top, bottom }
}

// The diamond of a container, without its standing label.
export function containerWorldBox(c: Container, worldOffset: WorldOffset): WorldBox {
    const colMin = Math.min(c.col_start, c.col_end)
    const colMax = Math.max(c.col_start, c.col_end)
    const rowMin = Math.min(c.row_start, c.row_end)
    const rowMax = Math.max(c.row_start, c.row_end)
    return {
        left: isoPosition(colMin, rowMax + 1).left + TILE_W / 2 + worldOffset.left,
        right: isoPosition(colMax + 1, rowMin).left + TILE_W / 2 + worldOffset.left,
        top: isoPosition(colMin, rowMin).top + worldOffset.top,
        bottom: isoPosition(colMax + 1, rowMax + 1).top + worldOffset.top,
    }
}

export function containerContainsCell(c: Container, cell: Cell, margin = 0) {
    const colMin = Math.min(c.col_start, c.col_end) - margin
    const colMax = Math.max(c.col_start, c.col_end) + margin
    const rowMin = Math.min(c.row_start, c.row_end) - margin
    const rowMax = Math.max(c.row_start, c.row_end) + margin
    return cell.col >= colMin && cell.col <= colMax && cell.row >= rowMin && cell.row <= rowMax
}

// The resize handle on that cell, if it is one of the 4 extreme cells of the container. The names
// follow the points of the diamond on screen, not the axes of the grid.
export function handleAtCell(c: Container, cell: Cell): ContainerHandle | null {
    const colStart = Math.min(c.col_start, c.col_end)
    const colEnd = Math.max(c.col_start, c.col_end)
    const rowStart = Math.min(c.row_start, c.row_end)
    const rowEnd = Math.max(c.row_start, c.row_end)

    if (cell.col === colStart && cell.row === rowStart) return 'top'
    if (cell.col === colEnd && cell.row === rowStart) return 'right'
    if (cell.col === colEnd && cell.row === rowEnd) return 'bottom'
    if (cell.col === colStart && cell.row === rowEnd) return 'left'
    return null
}

// The layout box of the canvas, not its painted box: under a CSS scale the latter is smaller than
// what the grid thinks it has to frame in, and the board ends up zoomed out inside its own
// container. Both are the same without a transform.
export function layoutBox(container: HTMLElement) {
    return { width: container.offsetWidth, height: container.offsetHeight }
}

export const movable = (c: Container) => c.variant !== 'placeholder' && c.variant !== 'loading'
export const rangesOverlap = (a: CellRange, b: CellRange) => a.colMin <= b.colMax && b.colMin <= a.colMax && a.rowMin <= b.rowMax && b.rowMin <= a.rowMax
export const tileRange = (t: Tile): CellRange => ({ colMin: t.position.col, colMax: t.position.col + spanOf(t) - 1, rowMin: t.position.row, rowMax: t.position.row + spanOf(t) - 1 })

export function shiftedRect(c: ContainerCellRect, delta: Cell): ContainerCellRect {
    return { col_start: c.col_start + delta.col, col_end: c.col_end + delta.col, row_start: c.row_start + delta.row, row_end: c.row_end + delta.row }
}
