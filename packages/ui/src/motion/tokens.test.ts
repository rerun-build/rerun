import { describe, expect, it } from 'vitest'

import { HOP, LAND, MOTION, SLIDE } from './presets'
import { DURATION, staggerDelay } from './tokens'

function seconds(transition: unknown): number {
    return (transition as { duration: number }).duration
}

describe('motion tokens', () => {
    it('staggers a list without making a long one wait', () => {
        expect(staggerDelay(0)).toBe(0)
        expect(staggerDelay(2)).toBeCloseTo(0.06)
        expect(staggerDelay(500)).toBeLessThanOrEqual(DURATION.base + 0.02)
    })

    it('never lets an exit outlast its entrance', () => {
        for (const preset of Object.values(MOTION)) {
            expect(seconds(preset.exit.transition)).toBeLessThanOrEqual(seconds(preset.transition))
        }
    })

    it('leaves a tab quicker than the next one comes in', () => {
        expect(seconds(SLIDE.variants.exit(1).transition)).toBeLessThanOrEqual(seconds(SLIDE.transition))
    })

    // Reduced motion jumps to the last frame: a hop must end standing, a landing at rest on the pill.
    it('ends a hop off the pill and a landing on it, never past the height it stands at', () => {
        const hop = HOP.y as number[]
        expect(hop.at(-1)).toBeLessThan(0)
        expect(Math.min(...hop)).toBe(hop.at(-1))
        expect(LAND.y).toBe(0)
        expect(HOP).not.toHaveProperty('scaleX')
    })
})
