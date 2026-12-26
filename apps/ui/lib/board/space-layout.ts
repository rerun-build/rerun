// Where a Box lands on the grid. Pure module, shared by the server action that creates the Box and
// by the board, which must be able to draw the ghost at the same spot before the click.

import { AGENT_SPAN, CONTAINER_SIDES, containerCellRange, containerFaceCenter, type ContainerSide } from '@/lib/board/iso'

export const SPACE_SIZE = 8
export const SPACE_GAP = 1

// One face of a Box's diamond. Each looks along a grid direction: 'top-right' → decreasing row,
// 'bottom-right' → increasing col, 'bottom-left' → increasing row, 'top-left' → decreasing col.
export type SpaceSide = ContainerSide

export type SpaceRect = { col_start: number; row_start: number; col_end: number; row_end: number }
export type NewSpaceRect = { colStart: number; rowStart: number; colEnd: number; rowEnd: number }

// A Box drawn from any corner stores its ends in either order: its bounds, smallest first.
export function spaceBounds(space: SpaceRect): NewSpaceRect {
    const { colMin, colMax, rowMin, rowMax } = containerCellRange(space)
    return { colStart: colMin, colEnd: colMax, rowStart: rowMin, rowEnd: rowMax }
}

// The anchor is the top cell of a coworker's 2 by 2 tile, so the tile stays inside `bounds` only up
// to its far edge less one cell.
export function agentAnchorRange(bounds: NewSpaceRect) {
    return { colMin: bounds.colStart, colMax: bounds.colEnd - (AGENT_SPAN - 1), rowMin: bounds.rowStart, rowMax: bounds.rowEnd - (AGENT_SPAN - 1) }
}

// How many Boxes per row before starting the next. An organisation of six divisions stacked in a
// column becomes, in iso, a diagonal of fifty rows: the camera zooms out until no tile is readable.
// Three abreast fit in the frame.
export const BOXES_PER_ROW = 3

export const SPACE_PITCH = SPACE_SIZE + SPACE_GAP

// Enough rows for any real board. Beyond that, a hand-enlarged Box fills the whole lattice, and we
// fall back to stacking, which always has an answer.
const MAX_SCANNED_ROWS = 64

// The top-left corner of the lattice: that of the existing board, not the absolute origin. A Box
// moved by hand takes the lattice with it, instead of the next one landing at the other end of the
// grid.
function latticeAnchor(spaces: SpaceRect[]): { col: number; row: number } {
    if (!spaces.length) return { col: 0, row: 0 }
    return {
        col: Math.min(...spaces.map(s => Math.min(s.col_start, s.col_end))),
        row: Math.min(...spaces.map(s => Math.min(s.row_start, s.row_end))),
    }
}

function stackBelow(spaces: SpaceRect[]): NewSpaceRect {
    const lowestRow = spaces.reduce((max, s) => Math.max(max, s.row_start, s.row_end), -1)
    const rowStart = lowestRow + 1 + (spaces.length === 0 ? 0 : SPACE_GAP)
    return { colStart: 0, rowStart, colEnd: SPACE_SIZE - 1, rowEnd: rowStart + SPACE_SIZE - 1 }
}

// The first free slot of a BOXES_PER_ROW-column lattice, read left to right then row by row. An
// organisation created in one go is thus drawn as a block, and an already populated board fills its
// holes before spreading.
export function findFreeRect(spaces: SpaceRect[]): NewSpaceRect {
    const anchor = latticeAnchor(spaces)

    for (let row = 0; row < MAX_SCANNED_ROWS; row++) {
        for (let col = 0; col < BOXES_PER_ROW; col++) {
            const colStart = anchor.col + col * SPACE_PITCH
            const rowStart = anchor.row + row * SPACE_PITCH
            const rect = { colStart, rowStart, colEnd: colStart + SPACE_SIZE - 1, rowEnd: rowStart + SPACE_SIZE - 1 }
            if (!spaces.some(other => collides(rect, other))) return rect
        }
    }

    return stackBelow(spaces)
}

// The candidate is inflated by SPACE_GAP before the test: two Boxes that touch without overlapping
// are not a free slot, they would be glued together.
function collides(a: NewSpaceRect, b: SpaceRect) {
    return a.colStart - SPACE_GAP <= Math.max(b.col_start, b.col_end) && Math.min(b.col_start, b.col_end) <= a.colEnd + SPACE_GAP && a.rowStart - SPACE_GAP <= Math.max(b.row_start, b.row_end) && Math.min(b.row_start, b.row_end) <= a.rowEnd + SPACE_GAP
}

const sameRect = (a: SpaceRect, b: SpaceRect) => a.col_start === b.col_start && a.col_end === b.col_end && a.row_start === b.row_start && a.row_end === b.row_end

// Rect of a new Box glued to a face of `source`: default size, centred on the middle of that face
// and separated from it by SPACE_GAP. That same middle carries the board's "+" mark
// (`containerFaceCenter`), so the ghost reads centred under the mark whatever the size of the
// source. `null` when the slot is already taken: the face then offers no add, rather than sending
// the Box to land somewhere unrelated to the clicked face. The source is excluded from the test, it
// is adjacent by construction.
export function freeRectOnSide(source: SpaceRect, side: SpaceSide, existing: SpaceRect[]): NewSpaceRect | null {
    const { colStart, colEnd, rowStart, rowEnd } = spaceBounds(source)

    // SPACE_SIZE is even: the rect's centre falls on a grid line. The middle of an odd-length face
    // falls on a half, so we round, to within half a cell.
    const face = containerFaceCenter(source, side)
    const centered = (mid: number) => Math.round(mid) - SPACE_SIZE / 2

    // +1 to leave the source's last cell, then SPACE_GAP cells of empty space.
    const away = 1 + SPACE_GAP
    const rect = ((): NewSpaceRect => {
        switch (side) {
            case 'top-right': {
                const end = rowStart - away
                const start = centered(face.col)
                return { colStart: start, colEnd: start + SPACE_SIZE - 1, rowStart: end - (SPACE_SIZE - 1), rowEnd: end }
            }
            case 'bottom-left': {
                const start = rowEnd + away
                const col = centered(face.col)
                return { colStart: col, colEnd: col + SPACE_SIZE - 1, rowStart: start, rowEnd: start + SPACE_SIZE - 1 }
            }
            case 'bottom-right': {
                const start = colEnd + away
                const row = centered(face.row)
                return { colStart: start, colEnd: start + SPACE_SIZE - 1, rowStart: row, rowEnd: row + SPACE_SIZE - 1 }
            }
            case 'top-left': {
                const end = colStart - away
                const row = centered(face.row)
                return { colStart: end - (SPACE_SIZE - 1), colEnd: end, rowStart: row, rowEnd: row + SPACE_SIZE - 1 }
            }
        }
    })()

    return existing.some(other => !sameRect(other, source) && collides(rect, other)) ? null : rect
}

// Where a Box created without a starting face lands. An organisation does not read as a table of
// three per row: it has a core, the division where the user spends their week, and the rest is
// arranged around it. The first Box is placed alone, the next four against the four faces of its
// diamond, and later ones on the free face closest to the core, whichever Box carries it: the
// company thickens into a rosette instead of running off along a diagonal. It is the board's "+"
// gesture, played automatically.
//
// `spaces` arrives from oldest to newest: the core is the one that opens the list.
export function findRadialRect(spaces: SpaceRect[]): NewSpaceRect {
    const heart = spaces[0]
    // Empty board: the very first Box surrounds nothing, it sits at the lattice anchor.
    if (!heart) return findFreeRect(spaces)

    // The core's centre, unordered bounds included: a Box drawn upward has a col_end smaller than its
    // col_start. A candidate's, by contrast, always comes out ordered.
    const center = {
        col: (Math.min(heart.col_start, heart.col_end) + Math.max(heart.col_start, heart.col_end) + 1) / 2,
        row: (Math.min(heart.row_start, heart.row_end) + Math.max(heart.row_start, heart.row_end) + 1) / 2,
    }
    const distanceToHeart = (rect: NewSpaceRect) => ((rect.colStart + rect.colEnd + 1) / 2 - center.col) ** 2 + ((rect.rowStart + rect.rowEnd + 1) / 2 - center.row) ** 2

    let best: { rect: NewSpaceRect; distance: number } | null = null
    for (const source of spaces) {
        for (const side of CONTAINER_SIDES) {
            const rect = freeRectOnSide(source, side, spaces)
            if (!rect) continue
            const distance = distanceToHeart(rect)
            if (!best || distance < best.distance) best = { rect, distance }
        }
    }

    // No free face anywhere: a board whose Boxes were enlarged until they block each other. The lattice
    // always has a slot.
    return best?.rect ?? findFreeRect(spaces)
}

// The rect of a full Box grown by one coworker's strip, so the coworker arriving lands on the grid
// instead of off it. The shorter side grows first, keeping the Box roughly square rather than
// stretching it into a corridor, and toward its far ends first, the ones the board reads as "below".
// Only the strip is tested against the neighbours: a Box already resized closer than SPACE_GAP to one
// still grows on its other faces. `null` when every face is blocked. `others` excludes the Box itself.
export function grownSpaceRect(space: SpaceRect, others: SpaceRect[]): NewSpaceRect | null {
    const box = spaceBounds(space)

    const colwise = [
        { strip: { ...box, colStart: box.colEnd + 1, colEnd: box.colEnd + AGENT_SPAN }, grown: { ...box, colEnd: box.colEnd + AGENT_SPAN } },
        { strip: { ...box, colStart: box.colStart - AGENT_SPAN, colEnd: box.colStart - 1 }, grown: { ...box, colStart: box.colStart - AGENT_SPAN } },
    ]
    const rowwise = [
        { strip: { ...box, rowStart: box.rowEnd + 1, rowEnd: box.rowEnd + AGENT_SPAN }, grown: { ...box, rowEnd: box.rowEnd + AGENT_SPAN } },
        { strip: { ...box, rowStart: box.rowStart - AGENT_SPAN, rowEnd: box.rowStart - 1 }, grown: { ...box, rowStart: box.rowStart - AGENT_SPAN } },
    ]
    const wider = box.colEnd - box.colStart > box.rowEnd - box.rowStart
    const candidates = wider ? [...rowwise, ...colwise] : [...colwise, ...rowwise]

    return candidates.find(({ strip }) => !others.some(other => collides(strip, other)))?.grown ?? null
}

// Where a Box stands from another as the user reads the board, not as a face of its diamond: the board
// draws a cell further right the larger col - row is, and lower the larger col + row is.
export const BOARD_DIRECTIONS = ['right', 'left', 'above', 'below'] as const
export type BoardDirection = (typeof BOARD_DIRECTIONS)[number]

// The farthest a Box is pushed away from its target: past it, the target would have to be hundreds of
// cells wide.
const MAX_BESIDE_STEPS = 1024

// `moving` kept at its size, on the line through the middle of `target` that the side points along, at
// the first spot where it keeps SPACE_GAP away from it. Other Boxes are not looked at: `spaceInTheWay`
// says which one stands there.
export function rectBeside(moving: SpaceRect, target: SpaceRect, side: BoardDirection): NewSpaceRect {
    const own = spaceBounds(moving)
    const width = own.colEnd - own.colStart + 1
    const height = own.rowEnd - own.rowStart + 1
    const anchor = spaceBounds(target)
    const centerCol = (anchor.colStart + anchor.colEnd + 1) / 2
    const centerRow = (anchor.rowStart + anchor.rowEnd + 1) / 2

    // Sideways the screen height col + row stays put, up and down the screen abscissa col - row does.
    const sideways = side === 'right' || side === 'left'
    const step = side === 'right' || side === 'below' ? 1 : -1
    const kept = sideways ? Math.round(centerCol + centerRow - (width + height) / 2) : Math.round(centerCol - centerRow - (width - height) / 2)
    const at = (colStart: number): NewSpaceRect => {
        const rowStart = sideways ? kept - colStart : colStart - kept
        return { colStart, rowStart, colEnd: colStart + width - 1, rowEnd: rowStart + height - 1 }
    }

    const centred = Math.round(sideways ? (centerCol - centerRow + kept - (width - height) / 2) / 2 : (centerCol + centerRow + kept - (width + height) / 2) / 2)
    let colStart = centred
    for (let i = 0; i < MAX_BESIDE_STEPS && collides(at(colStart), target); i++) colStart += step
    return at(colStart)
}

// The first Box `rect` would overlap or touch, `others` leaving out the Box that moves.
export function spaceInTheWay<T extends SpaceRect>(rect: NewSpaceRect, others: T[]): T | undefined {
    return others.find(other => collides(rect, other))
}

// Same, but always a slot: used by the creation path, where the slot may have been taken between the
// "+" showing and the click. The Box then stacks at the bottom instead of failing.
export function rectOnSide(source: SpaceRect, side: SpaceSide, existing: SpaceRect[]): NewSpaceRect {
    return freeRectOnSide(source, side, existing) ?? findFreeRect(existing)
}
