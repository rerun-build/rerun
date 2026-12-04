import { feedsToExtend, generalWindowOf, generalWindowStart } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

const thread = (id: string, createdAt: string) => ({ id, createdAt })
const time = (iso: string) => new Date(iso).getTime()

describe('generalWindowStart', () => {
    it('starts at the edge of the feed that has read the least far back', () => {
        const feeds = [
            { oldest: '2026-11-01T09:00:00Z', olderLeft: true },
            { oldest: '2026-11-08T09:00:00Z', olderLeft: true },
        ]
        expect(generalWindowStart(feeds)).toBe(time('2026-11-08T09:00:00Z'))
        expect(feedsToExtend(feeds)).toEqual([false, true])
    })

    it('leaves out a feed read to its start, and shows everything once both are', () => {
        expect(generalWindowStart([{ oldest: '2026-11-01T09:00:00Z', olderLeft: true }, { oldest: '2026-11-08T09:00:00Z', olderLeft: false }])).toBe(time('2026-11-01T09:00:00Z'))
        expect(generalWindowStart([{ oldest: '2026-11-01T09:00:00Z', olderLeft: false }, { oldest: null, olderLeft: false }])).toBeNull()
        expect(feedsToExtend([{ oldest: null, olderLeft: false }, { oldest: null, olderLeft: false }])).toEqual([false, false])
    })

    it('reads both feeds when their edges meet', () => {
        const feeds = [
            { oldest: '2026-11-08T09:00:00Z', olderLeft: true },
            { oldest: '2026-11-08T09:00:00Z', olderLeft: true },
        ]
        expect(feedsToExtend(feeds)).toEqual([true, true])
    })
})

describe('generalWindowOf', () => {
    const times = ['2026-11-08T09:00:00Z', '2026-11-08T10:00:00Z', '2026-11-08T11:00:00Z']

    it('shows everything held without a start', () => {
        const window = generalWindowOf(times, [thread('old', '2026-11-07T10:00:00Z'), thread('a', '2026-11-08T10:30:00Z')], null)
        expect(window.firstMessage).toBe(0)
        expect(window.placement.leading.map(t => t.id)).toEqual(['old'])
        expect(window.placement.after.get(1)?.map(t => t.id)).toEqual(['a'])
    })

    it('holds back the messages and threads older than the start, and hangs the rest by the index of the whole list', () => {
        const window = generalWindowOf(times, [thread('hidden', '2026-11-08T09:30:00Z'), thread('first', '2026-11-08T09:50:00Z'), thread('b', '2026-11-08T11:30:00Z')], time('2026-11-08T09:45:00Z'))
        expect(window.firstMessage).toBe(1)
        expect(window.placement.leading.map(t => t.id)).toEqual(['first'])
        expect([...window.placement.after].map(([index, rows]) => [index, rows.map(t => t.id)])).toEqual([[2, ['b']]])
    })

    it('holds back every message older than a run of newer threads', () => {
        const window = generalWindowOf(times, [thread('x', '2026-11-08T12:00:00Z'), thread('y', '2026-11-08T13:00:00Z')], time('2026-11-08T12:00:00Z'))
        expect(window.firstMessage).toBe(times.length)
        expect(window.placement.leading.map(t => t.id)).toEqual(['x', 'y'])
    })
})
