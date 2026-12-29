import { describe, expect, it } from 'vitest'

import { capChangelogWeeks, changelogWeekEnd, groupChangelogByWeek } from './changelog-weeks.js'

const entry = (at: string, level: 'highlight' | 'improvement' | 'fix' = 'fix') => ({ at, level })
const atOf = ({ at }: { at: string }) => at

describe('the weeks of a changelog', () => {
    it('start on Monday in UTC and sort each entry by its level', () => {
        const entries = [entry('2026-12-28T00:00:00Z', 'highlight'), entry('2026-12-27T23:59:59Z', 'improvement'), entry('2026-12-21T08:00:00Z')]
        const weeks = groupChangelogByWeek(entries, atOf)
        expect(weeks.map(week => [week.start.slice(0, 10), week.highlights.length, week.improvements.length, week.fixes.length])).toEqual([
            ['2026-12-28', 1, 0, 0],
            ['2026-12-21', 0, 1, 1],
        ])
        expect(changelogWeekEnd(weeks[0].start).toISOString().slice(0, 10)).toBe('2027-01-03')
    })

    it('drop the oldest one only when the read went past its cap', () => {
        const entries = [entry('2026-12-28T00:00:00Z'), entry('2026-12-22T00:00:00Z'), entry('2026-12-21T00:00:00Z')]
        expect(capChangelogWeeks(entries, 3, atOf)).toEqual(entries)
        expect(capChangelogWeeks(entries, 2, atOf)).toEqual([entries[0]])
        expect(capChangelogWeeks([], 2, atOf)).toEqual([])
    })
})
