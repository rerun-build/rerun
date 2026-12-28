import { describe, expect, it } from 'vitest'
import { islandBounds, islandDisplay, notchesOf, storedNotchIsland } from '../src/main/notch-island-placement'

const builtIn = { id: 1, bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const external = { id: 7, bounds: { x: 1512, y: -200, width: 2560, height: 1440 } }

describe('notchesOf', () => {
    it('reads the notch of each screen the helper lists', () => {
        const notches = notchesOf([
            { id: 1, notch: { width: 185.5, height: 32 } },
            { id: 7, notch: null },
        ])
        expect(notches.get(1)).toEqual({ width: 186, height: 32 })
        expect(notches.get(7)).toBeNull()
    })

    it('drops what is not a screen and a notch out of any real size', () => {
        const notches = notchesOf([null, { id: 'x' }, { id: 2, notch: { width: -3, height: 32 } }, { id: 3, notch: { width: 5000, height: 32 } }])
        expect([...notches.entries()]).toEqual([
            [2, null],
            [3, null],
        ])
        expect(notchesOf('nope').size).toBe(0)
    })
})

describe('islandDisplay', () => {
    it('hangs the island from the screen with a notch, even when it is not the main one', () => {
        const notches = new Map([
            [1, { width: 185, height: 32 }],
            [7, null],
        ])
        expect(islandDisplay([external, builtIn], external, notches)).toEqual({ display: builtIn, notch: { width: 185, height: 32 } })
    })

    it('floats on the main screen when no screen has a notch', () => {
        expect(islandDisplay([builtIn, external], external, new Map([[7, null]]))).toEqual({ display: external, notch: null })
        expect(islandDisplay([builtIn], builtIn, new Map())).toEqual({ display: builtIn, notch: null })
    })
})

describe('islandBounds', () => {
    const notch = { width: 185, height: 32 }

    it('centres the window on the notch, over the menu bar', () => {
        expect(islandBounds(builtIn.bounds, notch)).toEqual({ x: 476, y: 0, width: 560, height: 320 })
        expect(islandBounds(external.bounds, notch)).toEqual({ x: 1512 + 1000, y: -200, width: 560, height: 320 })
    })

    it('spans the whole top edge of a screen without a notch, for the bar to slide along it', () => {
        expect(islandBounds(external.bounds, null)).toEqual({ x: 1512, y: -200, width: 2560, height: 320 })
    })

    it('never grows past a small screen', () => {
        expect(islandBounds({ x: 0, y: 0, width: 400, height: 200 }, notch)).toEqual({ x: 0, y: 0, width: 400, height: 200 })
        expect(islandBounds({ x: 0, y: 0, width: 400, height: 200 }, null)).toEqual({ x: 0, y: 0, width: 400, height: 200 })
    })
})

describe('storedNotchIsland', () => {
    it('is on with its sounds until the person turns them off', () => {
        expect(storedNotchIsland(undefined)).toEqual({ enabled: true, sounds: true, x: 0.5 })
        expect(storedNotchIsland({ enabled: false })).toEqual({ enabled: false, sounds: true, x: 0.5 })
        expect(storedNotchIsland({ sounds: false })).toEqual({ enabled: true, sounds: false, x: 0.5 })
    })

    it('keeps the bar where it was slid along the top edge, in the middle until then', () => {
        expect(storedNotchIsland({ x: 0.8 }).x).toBe(0.8)
        expect(storedNotchIsland({ x: 3 }).x).toBe(1)
        expect(storedNotchIsland({ x: -1 }).x).toBe(0)
        expect(storedNotchIsland({ x: Number.NaN }).x).toBe(0.5)
        expect(storedNotchIsland({ x: '0.2' as unknown as number }).x).toBe(0.5)
    })
})
