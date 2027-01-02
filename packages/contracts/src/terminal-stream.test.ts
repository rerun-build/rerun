import { describe, expect, it, vi } from 'vitest'

import { TerminalStream } from './terminal-stream.js'

const KB = 1024

describe('the output of a terminal', () => {
    it('pauses a shell nobody reads fast enough, and lets it go on once they caught up', () => {
        const sent: string[] = []
        const hold = { pause: vi.fn(), resume: vi.fn() }
        const stream = new TerminalStream(data => sent.push(data), hold)
        stream.push('x'.repeat(600 * KB))
        expect(hold.pause).toHaveBeenCalledTimes(1)
        expect(Math.max(...sent.map(data => data.length))).toBe(64 * KB)
        stream.ack(300 * KB)
        expect(hold.resume).not.toHaveBeenCalled()
        stream.ack(200 * KB)
        expect(hold.resume).toHaveBeenCalledTimes(1)
        expect(sent.join('')).toHaveLength(600 * KB)
    })

    it('never holds a job back: who watches it misses the middle, not the end', () => {
        const sent: string[] = []
        const stream = new TerminalStream(data => sent.push(data))
        stream.push('a'.repeat(512 * KB))
        stream.push('b'.repeat(300 * KB))
        stream.push('the end')
        expect(sent.join('')).not.toContain('b')
        stream.ack(512 * KB)
        expect(sent.join('')).toMatch(/output dropped …\]\nb+the end$/)
    })
})
