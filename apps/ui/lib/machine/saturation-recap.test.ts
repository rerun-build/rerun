import { describe, expect, it } from 'vitest'

import { buildSaturationRecap } from './saturation-recap'

const NOW = new Date('2026-12-05T09:00:00.000Z')
const at = (iso: string) => new Date(iso).toISOString()
// One sample a minute from `start`, `count` of them.
const minutes = (start: string, count: number) => Array.from({ length: count }, (_, index) => new Date(Date.parse(start) + index * 60_000).toISOString())

describe('buildSaturationRecap', () => {
    it('draws a heavy day hour by hour, the oldest first, with the runs that failed meanwhile', () => {
        // RER-781: a crawl from 15:45 to 20:36, read the next morning at 09:00.
        const saturatedAt = minutes('2026-12-04T15:45:00Z', 291)
        const recap = buildSaturationRecap({ size: 'small', saturatedAt }, [at('2026-12-04T17:10:00Z'), at('2026-12-04T20:40:00Z'), at('2026-12-05T03:31:00Z')], NOW)

        expect(recap?.hours).toHaveLength(24)
        // 09:00 → 10:00 the day before is the first bar, so 15:00 is the seventh.
        expect(recap?.hours.slice(6, 12)).toEqual([15, 60, 60, 60, 60, 36])
        expect(recap?.hours.reduce((sum, value) => sum + value, 0)).toBe(291)
        expect(recap?.failedTasks).toBe(2)
        expect(recap?.size).toBe('small')
        expect(recap?.lastSaturatedAt).toBe('2026-12-04T20:35:00.000Z')
    })

    it('leaves out bursts of a minute or two', () => {
        const bursts = [...minutes('2026-12-05T01:00:00Z', 2), ...minutes('2026-12-05T02:00:00Z', 2), ...minutes('2026-12-05T03:00:00Z', 2), ...minutes('2026-12-05T04:00:00Z', 2), ...minutes('2026-12-05T05:00:00Z', 2), ...minutes('2026-12-05T06:00:00Z', 2)]
        expect(buildSaturationRecap({ size: 'small', saturatedAt: bursts }, [], NOW)).toBeNull()
    })

    it('says nothing under ten minutes over the day', () => {
        expect(buildSaturationRecap({ size: 'small', saturatedAt: minutes('2026-12-05T06:00:00Z', 9) }, [], NOW)).toBeNull()
        expect(buildSaturationRecap({ size: 'small', saturatedAt: [...minutes('2026-12-05T06:00:00Z', 5), ...minutes('2026-12-05T07:00:00Z', 5)] }, [], NOW)?.hours.reduce((sum, value) => sum + value, 0)).toBe(10)
    })

    it('forgets what happened more than 24 hours ago', () => {
        expect(buildSaturationRecap({ size: 'small', saturatedAt: minutes('2026-12-04T06:00:00Z', 120) }, [], NOW)).toBeNull()
    })

    it('counts only the runs that failed during the saturation or just after', () => {
        const recap = buildSaturationRecap({ size: 'medium', saturatedAt: minutes('2026-12-05T06:00:00Z', 30) }, [at('2026-12-05T06:15:00Z'), at('2026-12-05T06:38:00Z'), at('2026-12-05T06:45:00Z'), at('2026-12-05T05:30:00Z')], NOW)
        expect(recap?.failedTasks).toBe(2)
    })
})
