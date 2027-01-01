import { describe, expect, it } from 'vitest'

import { colorFate, isWorn, KEPT_SWATCHES, mainColors } from './logo-colors'

const pixels = (...runs: [number, [number, number, number, number]][]) => runs.flatMap(([count, color]) => Array.from({ length: count }, () => color).flat())

describe('what the app does with a colour', () => {
    it.each([
        [null, 'light', { kind: 'none' }],
        ['#000', 'light', { kind: 'none' }],
        ['not a color', 'light', { kind: 'none' }],
        ['#e11d2e', 'light', { kind: 'status', status: 'error' }],
        ['#16a34a', 'dark', { kind: 'status', status: 'running' }],
        ['#22D3EE', 'light', { kind: 'adjusted' }],
        ['#22D3EE', 'dark', { kind: 'kept' }],
    ] as const)('%s in %s', (color, theme, fate) => {
        expect(colorFate(color, theme)).toEqual(fate)
    })

    it('offers only colours the light app wears as they are', () => {
        for (const swatch of KEPT_SWATCHES) expect(colorFate(swatch, 'light'), swatch).toEqual({ kind: 'kept' })
    })

    it('takes no colour of a status, nor black, for a logo’s own', () => {
        expect(['#3B6BF6', '#22D3EE', '#e11d2e', '#000000'].filter(isWorn)).toEqual(['#3B6BF6', '#22D3EE'])
    })
})

describe('the colours of a logo', () => {
    it('come most present first, without its greys nor what shows through', () => {
        expect(mainColors(pixels([50, [255, 255, 255, 255]], [40, [255, 0, 0, 40]], [10, [20, 90, 220, 255]], [20, [220, 40, 120, 255]]))).toEqual(['#DC2878', '#145ADC'])
    })

    it('count two near shades once', () => {
        expect(mainColors(pixels([20, [20, 90, 220, 255]], [10, [35, 100, 230, 255]]))).toEqual(['#145ADC'])
    })

    it('stop at the limit', () => {
        expect(mainColors(pixels([3, [220, 40, 120, 255]], [2, [20, 90, 220, 255]], [1, [20, 200, 90, 255]]), 2)).toHaveLength(2)
    })

    it('are none for a black logo', () => {
        expect(mainColors(pixels([10, [0, 0, 0, 255]]))).toEqual([])
    })
})
