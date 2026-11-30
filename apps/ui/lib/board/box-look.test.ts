import { parseBoxLook } from '@rerun/contracts'
import { containerSignPoint } from '@rerun/ui/iso-grid'
import { describe, expect, it } from 'vitest'

describe('parseBoxLook', () => {
    it('keeps a color, a sign and its spot', () => {
        expect(parseBoxLook({ color: '#FF6A13', sign: { kind: 'emoji', emoji: '🛒' }, signAt: 'left' })).toEqual({ color: '#ff6a13', sign: { kind: 'emoji', emoji: '🛒' }, signAt: 'left' })
    })

    it('reads a Box without a look as no look', () => {
        expect(parseBoxLook(null)).toBeNull()
        expect(parseBoxLook({})).toEqual({})
    })

    it('refuses colors, spots and pictures it cannot draw', () => {
        expect(parseBoxLook({ color: 'red' })).toBeNull()
        expect(parseBoxLook({ signAt: 'outside' })).toBeNull()
        expect(parseBoxLook({ sign: { kind: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=' } })).toBeNull()
    })
})

describe('containerSignPoint', () => {
    const box = { col_start: 2, row_start: 3, col_end: 5, row_end: 4 }

    it('stands the sign exactly on the corner picked', () => {
        expect(containerSignPoint({ ...box, signAt: 'top' })).toEqual({ col: 2, row: 3 })
        expect(containerSignPoint({ ...box, signAt: 'right' })).toEqual({ col: 6, row: 3 })
        expect(containerSignPoint({ ...box, signAt: 'bottom' })).toEqual({ col: 6, row: 5 })
        expect(containerSignPoint({ ...box, signAt: 'left' })).toEqual({ col: 2, row: 5 })
    })

    it('stands it in the middle, and at the back corner by default', () => {
        expect(containerSignPoint({ ...box, signAt: 'center' })).toEqual({ col: 4, row: 4 })
        expect(containerSignPoint(box)).toEqual({ col: 2, row: 3 })
    })

    it('reads a Box drawn from either end', () => {
        expect(containerSignPoint({ col_start: 5, row_start: 4, col_end: 2, row_end: 3, signAt: 'bottom' })).toEqual({ col: 6, row: 5 })
    })
})
