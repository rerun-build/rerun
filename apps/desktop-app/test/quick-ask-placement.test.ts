import { describe, expect, it } from 'vitest'
import { boundsUnder, centeredBounds } from '../src/main/quick-ask-placement'

const size = { width: 640, height: 180 }
const builtIn = { x: 0, y: 37, width: 1512, height: 945 }
const external = { x: 1512, y: -175, width: 2560, height: 1415 }

describe('centeredBounds', () => {
    it('centres the window in the top quarter of the screen', () => {
        expect(centeredBounds(builtIn, size)).toEqual({ x: 436, y: 273, width: 640, height: 180 })
    })
})

describe('boundsUnder', () => {
    it('hangs the window right under the icon, centred on it', () => {
        const icon = { x: 1100, y: 0, width: 30, height: 37 }
        expect(boundsUnder(icon, builtIn, size)).toEqual({ x: 795, y: 43, width: 640, height: 180 })
    })

    it('keeps the window inside the screen when the icon sits near its right edge', () => {
        const icon = { x: 1440, y: 0, width: 30, height: 37 }
        expect(boundsUnder(icon, builtIn, size)).toEqual({ x: 866, y: 43, width: 640, height: 180 })
    })

    it('keeps the window inside the screen when the icon sits near its left edge', () => {
        const icon = { x: 20, y: 0, width: 30, height: 37 }
        expect(boundsUnder(icon, builtIn, size).x).toBe(6)
    })

    it('opens on the screen of the icon, under its menu bar', () => {
        const icon = { x: 3600, y: -200, width: 30, height: 25 }
        expect(boundsUnder(icon, external, size)).toEqual({ x: 3295, y: -169, width: 640, height: 180 })
    })
})
