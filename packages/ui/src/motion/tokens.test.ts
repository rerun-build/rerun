import { describe, expect, it } from 'vitest'

import { MOTION } from './presets'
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
})
