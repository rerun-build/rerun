import { describe, expect, it } from 'vitest'
import { BOXES_PER_ROW, BOARD_DIRECTIONS, SPACE_SIZE, findFreeRect, findRadialRect, freeRectOnSide, grownSpaceRect, rectBeside, rectOnSide, spaceInTheWay, type SpaceRect } from './space-layout'

const rect = (colStart: number, rowStart: number, size = SPACE_SIZE): SpaceRect => ({
    col_start: colStart,
    row_start: rowStart,
    col_end: colStart + size - 1,
    row_end: rowStart + size - 1,
})

const overlaps = (a: SpaceRect, b: SpaceRect) => a.col_start <= b.col_end && b.col_start <= a.col_end && a.row_start <= b.row_end && b.row_start <= a.row_end

const asRect = (r: NonNullable<ReturnType<typeof freeRectOnSide>>): SpaceRect => ({ col_start: r.colStart, row_start: r.rowStart, col_end: r.colEnd, row_end: r.rowEnd })

describe('freeRectOnSide', () => {
    const source = rect(0, 0)

    it('lands adjacent on each side, aligned on the source and separated by one empty cell', () => {
        expect(freeRectOnSide(source, 'bottom-right', [source])).toEqual({ colStart: 9, rowStart: 0, colEnd: 16, rowEnd: 7 })
        expect(freeRectOnSide(source, 'top-left', [source])).toEqual({ colStart: -9, rowStart: 0, colEnd: -2, rowEnd: 7 })
        expect(freeRectOnSide(source, 'bottom-left', [source])).toEqual({ colStart: 0, rowStart: 9, colEnd: 7, rowEnd: 16 })
        expect(freeRectOnSide(source, 'top-right', [source])).toEqual({ colStart: 0, rowStart: -9, colEnd: 7, rowEnd: -2 })
    })

    it('centers the neighbour on the face rather than aligning it on the source corner', () => {
        // Source 4×4: its face middle is at 2, the created rect is 8 wide and so must start at -2 for
        // both to share the same axis (the one where the "+" mark sits).
        const small = rect(0, 0, 4)
        expect(freeRectOnSide(small, 'bottom-right', [small])).toEqual({ colStart: 5, rowStart: -2, colEnd: 12, rowEnd: 5 })
        expect(freeRectOnSide(small, 'bottom-left', [small])).toEqual({ colStart: -2, rowStart: 5, colEnd: 5, rowEnd: 12 })
        expect(freeRectOnSide(small, 'top-right', [small])).toEqual({ colStart: -2, rowStart: -9, colEnd: 5, rowEnd: -2 })
        expect(freeRectOnSide(small, 'top-left', [small])).toEqual({ colStart: -9, rowStart: -2, colEnd: -2, rowEnd: 5 })
    })

    it('never overlaps an existing Box, whatever the side', () => {
        const spaces = [source]
        for (const side of ['bottom-right', 'top-left', 'bottom-left', 'top-right'] as const) {
            const free = freeRectOnSide(source, side, spaces)
            expect(free).not.toBeNull()
            spaces.push(asRect(free!))
        }
        for (let i = 0; i < spaces.length; i++) {
            for (let j = i + 1; j < spaces.length; j++) {
                expect(overlaps(spaces[i], spaces[j])).toBe(false)
            }
        }
    })

    it('gives up on the side when the adjacent slot is taken', () => {
        expect(freeRectOnSide(source, 'bottom-right', [source, rect(9, 0)])).toBeNull()
    })

    it('gives up when the neighbour would leave no gap, and keeps the side as soon as one fits', () => {
        // The created Box would span columns 9 to 16: a neighbour at 17 would stick to it.
        expect(freeRectOnSide(source, 'bottom-right', [source, rect(17, 0)])).toBeNull()
        expect(freeRectOnSide(source, 'bottom-right', [source, rect(18, 0)])).toEqual({ colStart: 9, rowStart: 0, colEnd: 16, rowEnd: 7 })
    })

    it('leaves the other sides alone when one is blocked', () => {
        const spaces = [source, rect(9, 0)]
        expect(freeRectOnSide(source, 'bottom-right', spaces)).toBeNull()
        expect(freeRectOnSide(source, 'top-left', spaces)).not.toBeNull()
        expect(freeRectOnSide(source, 'top-right', spaces)).not.toBeNull()
        expect(freeRectOnSide(source, 'bottom-left', spaces)).not.toBeNull()
    })
})

describe('findFreeRect', () => {
    // The Foreman creates the organisation at once: six divisions must read as a block, not as the
    // diagonal of fifty rows that stacking gave.
    const fill = (count: number, start: SpaceRect[] = []) => {
        const spaces = [...start]
        for (let i = 0; i < count; i++) spaces.push(asRect(findFreeRect(spaces)))
        return spaces
    }

    it('lays six Boxes out as a grid, three per row', () => {
        expect(fill(6).map(s => [s.col_start, s.row_start])).toEqual([
            [0, 0],
            [9, 0],
            [18, 0],
            [0, 9],
            [9, 9],
            [18, 9],
        ])
    })

    it('never lets two of them touch or overlap', () => {
        const spaces = fill(7)
        for (let i = 0; i < spaces.length; i++) {
            for (let j = i + 1; j < spaces.length; j++) {
                expect(overlaps(spaces[i], spaces[j])).toBe(false)
            }
        }
    })

    it('fills the hole of an existing board before extending it', () => {
        // Two Boxes stacked the way the old rule placed them: the space to their right is free.
        expect(findFreeRect([rect(0, 0), rect(0, 9)])).toEqual({ colStart: 9, rowStart: 0, colEnd: 16, rowEnd: 7 })
    })

    it('follows a board that was dragged away from the origin', () => {
        expect(findFreeRect([rect(50, 50)])).toEqual({ colStart: 59, rowStart: 50, colEnd: 66, rowEnd: 57 })
    })

    it('keeps three columns whatever the count', () => {
        expect(new Set(fill(9).map(s => s.col_start)).size).toBe(BOXES_PER_ROW)
    })
})

describe('findRadialRect', () => {
    // The board as the service reads it: from the oldest Box to the newest.
    const grow = (count: number, start: SpaceRect[] = []) => {
        const spaces = [...start]
        for (let i = 0; i < count; i++) spaces.push(asRect(findRadialRect(spaces)))
        return spaces
    }

    it('lays the first Box alone, then one against each face of it', () => {
        expect(grow(5).map(s => [s.col_start, s.row_start])).toEqual([
            [0, 0],
            [0, -9],
            [9, 0],
            [0, 9],
            [-9, 0],
        ])
    })

    it('leaves the heart with no free face once its ring is closed', () => {
        const spaces = grow(5)
        for (const side of ['top-right', 'bottom-right', 'bottom-left', 'top-left'] as const) {
            expect(freeRectOnSide(spaces[0], side, spaces)).toBeNull()
        }
    })

    it('fills the corners of the first ring rather than walking away from the heart', () => {
        const spaces = grow(9)
        for (let i = 0; i < spaces.length; i++) {
            for (let j = i + 1; j < spaces.length; j++) {
                expect(overlaps(spaces[i], spaces[j])).toBe(false)
            }
        }
        // Nine divisions fit in the square of three rings around the core: nothing runs off on an
        // endless diagonal as stacking would.
        for (const space of spaces) {
            expect(Math.max(Math.abs(space.col_start), Math.abs(space.row_start))).toBeLessThanOrEqual(9)
        }
    })

    it('follows a board that was dragged away from the origin', () => {
        expect(findRadialRect([rect(50, 50)])).toEqual({ colStart: 50, rowStart: 41, colEnd: 57, rowEnd: 48 })
    })

    it('falls back to the lattice when no face is free anywhere', () => {
        // A Box spread over the whole lattice: its four faces are taken by its neighbours.
        const wide = [rect(0, 0, 40), rect(0, -9), rect(41, 0), rect(0, 41), rect(-9, 0)]
        expect(() => findRadialRect(wide)).not.toThrow()
    })
})

describe('rectOnSide', () => {
    const source = rect(0, 0)

    it('falls back to stacking below when the side is blocked', () => {
        const spaces = [source, rect(9, 0)]
        expect(rectOnSide(source, 'bottom-right', spaces)).toEqual(findFreeRect(spaces))
    })
})

describe('grownSpaceRect', () => {
    const box = rect(0, 0)

    it('grows a lone Box by one coworker strip, on the far column end first', () => {
        expect(grownSpaceRect(box, [])).toEqual({ colStart: 0, rowStart: 0, colEnd: 9, rowEnd: 7 })
    })

    it('grows the shorter side, so a Box already wider gains rows', () => {
        const wide = { col_start: 0, row_start: 0, col_end: 9, row_end: 7 }
        expect(grownSpaceRect(wide, [])).toEqual({ colStart: 0, rowStart: 0, colEnd: 9, rowEnd: 9 })
    })

    it('turns to another face when a neighbour sits against the first one', () => {
        expect(grownSpaceRect(box, [rect(9, 0)])).toEqual({ colStart: -2, rowStart: 0, colEnd: 7, rowEnd: 7 })
        expect(grownSpaceRect(box, [rect(9, 0), rect(-9, 0)])).toEqual({ colStart: 0, rowStart: 0, colEnd: 7, rowEnd: 9 })
    })

    it('never glues the grown Box to a neighbour: the strip keeps SPACE_GAP away from it', () => {
        expect(grownSpaceRect(box, [rect(10, 0)])).toEqual({ colStart: -2, rowStart: 0, colEnd: 7, rowEnd: 7 })
        expect(grownSpaceRect(box, [rect(11, 0)])).toEqual({ colStart: 0, rowStart: 0, colEnd: 9, rowEnd: 7 })
    })

    it('reads unordered bounds, as a Box drawn upward stores them', () => {
        const upward = { col_start: 7, row_start: 7, col_end: 0, row_end: 0 }
        expect(grownSpaceRect(upward, [])).toEqual({ colStart: 0, rowStart: 0, colEnd: 9, rowEnd: 7 })
    })

    it('gives up when every face is blocked', () => {
        expect(grownSpaceRect(box, [rect(9, 0), rect(-9, 0), rect(0, 9), rect(0, -9)])).toBeNull()
    })
})

describe('rectBeside', () => {
    const target = rect(0, 0)
    const screenCenter = (r: { colStart: number; rowStart: number; colEnd: number; rowEnd: number }) => {
        const col = (r.colStart + r.colEnd + 1) / 2
        const row = (r.rowStart + r.rowEnd + 1) / 2
        return { x: col - row, y: col + row }
    }

    it('lays the Box on the screen line through the middle of the target, one empty cell away', () => {
        expect(rectBeside(rect(20, 20), target, 'right')).toEqual({ colStart: 9, rowStart: -9, colEnd: 16, rowEnd: -2 })
        expect(rectBeside(rect(20, 20), target, 'left')).toEqual({ colStart: -9, rowStart: 9, colEnd: -2, rowEnd: 16 })
        expect(rectBeside(rect(20, 20), target, 'below')).toEqual({ colStart: 9, rowStart: 9, colEnd: 16, rowEnd: 16 })
        expect(rectBeside(rect(20, 20), target, 'above')).toEqual({ colStart: -9, rowStart: -9, colEnd: -2, rowEnd: -2 })
    })

    it('keeps the size of the Box that moves, and reads it as the user does', () => {
        const wide = { col_start: 30, row_start: 30, col_end: 41, row_end: 35 }
        const from = screenCenter({ colStart: 0, rowStart: 0, colEnd: 7, rowEnd: 7 })
        for (const side of BOARD_DIRECTIONS) {
            const moved = rectBeside(wide, target, side)
            expect(moved.colEnd - moved.colStart).toBe(11)
            expect(moved.rowEnd - moved.rowStart).toBe(5)
            expect(spaceInTheWay(moved, [target])).toBeUndefined()
            const to = screenCenter(moved)
            if (side === 'right') expect(to.x).toBeGreaterThan(from.x)
            if (side === 'left') expect(to.x).toBeLessThan(from.x)
            if (side === 'below') expect(to.y).toBeGreaterThan(from.y)
            if (side === 'above') expect(to.y).toBeLessThan(from.y)
            const across = side === 'right' || side === 'left' ? Math.abs(to.y - from.y) : Math.abs(to.x - from.x)
            expect(across).toBeLessThanOrEqual(1)
        }
    })

    it('reads a target drawn upward, whose ends are stored in reverse', () => {
        expect(rectBeside(rect(20, 20), { col_start: 7, row_start: 7, col_end: 0, row_end: 0 }, 'right')).toEqual(rectBeside(rect(20, 20), target, 'right'))
    })

    it('says which Box stands in the way', () => {
        const blocker = rect(12, -12)
        const moved = rectBeside(rect(20, 20), target, 'right')
        expect(spaceInTheWay(moved, [target, blocker])).toBe(blocker)
        expect(spaceInTheWay(moved, [target, rect(40, 40)])).toBeUndefined()
    })
})
