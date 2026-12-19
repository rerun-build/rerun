import { SCRATCH_REVEAL_AT, scratchedShare, strokePath } from './scratch'

describe('the scratch strip', () => {
    it('counts nothing cleared before a touch', () => {
        expect(scratchedShare([], 300, 76)).toBe(0)
    })

    it('counts a stroke along the strip as a band of it', () => {
        const share = scratchedShare([[{ x: 0, y: 38 }, { x: 300, y: 38 }]], 300, 76)
        expect(share).toBeGreaterThan(0.4)
        expect(share).toBeLessThan(0.7)
    })

    it('reveals after a few passes, not after one dot', () => {
        expect(scratchedShare([[{ x: 150, y: 38 }]], 300, 76)).toBeLessThan(SCRATCH_REVEAL_AT)
        const zigzag = [[0, 10], [300, 10], [0, 38], [300, 38], [0, 66], [300, 66]].map(([x, y]) => ({ x, y }))
        expect(scratchedShare([zigzag], 300, 76)).toBeGreaterThan(SCRATCH_REVEAL_AT)
    })

    it('draws a dot for a single touch', () => {
        expect(strokePath([{ x: 4, y: 5 }])).toBe('M4 5L4.1 5')
        expect(strokePath([])).toBe('')
    })
})
