import { describe, expect, it } from 'vitest'
import { containerContainsCell, containerWorldBox, contentWorldBox, handleAtCell, tileBox, tileUnderPoint } from './board-geometry'
import { BLOCK_HEIGHT, UNPLACED_COL } from './iso'
import type { Container, Tile } from './types'

const origin = { left: 0, top: 0 }
const container = (col_start: number, row_start: number, col_end: number, row_end: number): Container => ({ id: 'c', label: null, color: '#fff', col_start, row_start, col_end, row_end })
const tile = (id: string, col: number, row: number, span = 2): Tile => ({ id, position: { col, row }, span, style: { color: '#fff' } })

describe('handleAtCell', () => {
    it('names the 4 extreme cells after the points of the diamond', () => {
        const c = container(2, 1, 5, 4)
        expect(handleAtCell(c, { col: 2, row: 1 })).toBe('top')
        expect(handleAtCell(c, { col: 5, row: 1 })).toBe('right')
        expect(handleAtCell(c, { col: 5, row: 4 })).toBe('bottom')
        expect(handleAtCell(c, { col: 2, row: 4 })).toBe('left')
        expect(handleAtCell(c, { col: 3, row: 2 })).toBeNull()
    })

    it('reads bounds given in any order', () => {
        expect(handleAtCell(container(5, 4, 2, 1), { col: 2, row: 1 })).toBe('top')
    })
})

describe('containerContainsCell', () => {
    it('counts its edges in, and widens by a margin', () => {
        const c = container(2, 1, 5, 4)
        expect(containerContainsCell(c, { col: 5, row: 4 })).toBe(true)
        expect(containerContainsCell(c, { col: 6, row: 4 })).toBe(false)
        expect(containerContainsCell(c, { col: 7, row: 4 }, 2)).toBe(true)
        expect(containerContainsCell(c, { col: 8, row: 4 }, 2)).toBe(false)
    })
})

describe('world boxes', () => {
    it('gives a tile the box of the diamond of the cells it covers', () => {
        const diamond = containerWorldBox(container(0, 0, 1, 1), origin)
        expect(diamond).toEqual({ left: -28, right: 84, top: 0, bottom: 56 })
        const box = tileBox(0, 0, 2, origin)
        expect({ left: box.left, right: box.left + box.width, top: box.top, bottom: box.top + box.height }).toEqual(diamond)
    })

    it('has no content box on an empty board', () => {
        expect(contentWorldBox([], [], origin)).toBeNull()
    })

    it('raises the content box by the height of a block', () => {
        expect(contentWorldBox([tile('a', 0, 0)], [], origin)).toEqual({ left: -28, right: 84, top: -BLOCK_HEIGHT, bottom: 56 })
    })
})

describe('tileUnderPoint', () => {
    const onCellOneOne = { x: 0, y: 35 }

    it('hits the block in front when two cover the point', () => {
        const back = tile('back', 0, 0)
        const front = tile('front', 1, 1)
        expect(tileUnderPoint([back, front], onCellOneOne.x, onCellOneOne.y)?.id).toBe('front')
        expect(tileUnderPoint([front, back], onCellOneOne.x, onCellOneOne.y)?.id).toBe('front')
    })

    it('never hits an unplaced tile nor the empty floor', () => {
        expect(tileUnderPoint([tile('away', UNPLACED_COL, 0)], onCellOneOne.x, onCellOneOne.y)).toBeUndefined()
        expect(tileUnderPoint([tile('a', 0, 0)], 0, -100)).toBeUndefined()
    })
})
