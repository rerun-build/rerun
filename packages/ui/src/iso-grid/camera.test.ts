import { describe, expect, it } from 'vitest'
import { SVG_HALF_H, SVG_HALF_W, anchorFraction, clampPanToBounds, fitCamera, panBoundsFor } from './camera'
import { ISO_ZOOM } from './iso'

const box = { left: 100, right: 300, top: 50, bottom: 150 }
const frame = { width: 400, height: 200 }

describe('fitCamera', () => {
    it('zooms until the box fills the frame, centred on it', () => {
        expect(fitCamera(box, frame, 3, 0)).toEqual({ zoom: 2, pan: { x: -200, y: -100 } })
    })

    it('never zooms past the cap it is given, nor out past the gesture floor', () => {
        expect(fitCamera(box, frame, 1.5, 0).zoom).toBe(1.5)
        expect(fitCamera({ left: 0, right: 100_000, top: 0, bottom: 10 }, frame, 3, 0).zoom).toBe(ISO_ZOOM.min)
    })

    it('leaves the padding on each side', () => {
        expect(fitCamera(box, { width: 600, height: 400 }, 3, 50).zoom).toBe(2)
    })

    it('frames in what the host leaves uncovered', () => {
        const narrow = { left: 100, right: 250, top: 50, bottom: 150 }
        expect(fitCamera(narrow, frame, 3, 0, { left: 100, right: 0 })).toEqual({ zoom: 2, pan: { x: -150, y: -100 } })
    })

    it('ignores a cover that would eat almost the whole width', () => {
        expect(fitCamera(box, frame, 3, 0, { left: 200, right: 150 })).toEqual({ zoom: 2, pan: { x: -200, y: -100 } })
    })
})

describe('panBoundsFor', () => {
    it('keeps the whole floor for a read-only grid', () => {
        expect(panBoundsFor(box, false)).toEqual({ left: -SVG_HALF_W, right: SVG_HALF_W, top: -SVG_HALF_H, bottom: SVG_HALF_H })
    })

    it('keeps a playable floor around an empty board', () => {
        expect(panBoundsFor(null, true)).toEqual({ left: -1500, right: 1500, top: -900, bottom: 900 })
    })

    it('lets the pan go a margin past the content', () => {
        expect(panBoundsFor({ left: -2000, right: 2500, top: -1000, bottom: 1200 }, true)).toEqual({ left: -2336, right: 2836, top: -1168, bottom: 1368 })
    })
})

describe('clampPanToBounds', () => {
    const bounds = { left: -1000, right: 1000, top: -500, bottom: 500 }
    const centre = { x: 0.5, y: 0.5 }

    it('leaves the pan alone until the frame is measured', () => {
        const pan = { x: 5000, y: 5000 }
        expect(clampPanToBounds(pan, 1, { width: 0, height: 200 }, centre, bounds)).toBe(pan)
    })

    it('keeps a pan inside the bounds as it is', () => {
        expect(clampPanToBounds({ x: 100, y: -50 }, 1, frame, centre, bounds)).toEqual({ x: 100, y: -50 })
    })

    it('stops the viewport at the edge of the navigable area', () => {
        expect(clampPanToBounds({ x: 5000, y: -5000 }, 1, frame, centre, bounds)).toEqual({ x: 800, y: -400 })
        expect(clampPanToBounds({ x: 2000, y: 0 }, 2, frame, centre, bounds).x).toBe(900)
    })

    it('centres an area smaller than the viewport', () => {
        expect(clampPanToBounds({ x: 30, y: -20 }, 1, frame, centre, { left: -100, right: 100, top: -50, bottom: 50 })).toEqual({ x: 0, y: 0 })
    })
})

describe('anchorFraction', () => {
    it('reads the percentages of the world anchor', () => {
        expect(anchorFraction({ left: '50%', top: '25%' })).toEqual({ x: 0.5, y: 0.25 })
    })

    it('falls back on the corner for what it cannot read', () => {
        expect(anchorFraction({ left: 'calc(50% - 1px)', top: '' })).toEqual({ x: 0, y: 0 })
    })
})
