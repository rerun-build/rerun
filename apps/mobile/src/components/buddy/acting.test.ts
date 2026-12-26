import { COWORKER_TOOLS, TOOL_GESTURES } from '@rerun/contracts'

import { actingOf, TOOL_TRACKS, valueAt, type Track } from './acting'

const tracks = TOOL_GESTURES.flatMap(gesture => [...Object.values(TOOL_TRACKS[gesture]), ...Object.values(actingOf(gesture))] as Track[])

describe('the acts of a coworker', () => {
    it('gives every value of a track its moment, from the start of the period to its end', () => {
        for (const { period, at, pace, ...values } of tracks) {
            expect(period).toBeGreaterThan(0)
            expect([at[0], at.at(-1)]).toEqual([0, 1])
            for (const list of Object.values(values)) expect(list).toHaveLength(at.length)
        }
    })

    it('moves only layers its object has', () => {
        for (const gesture of TOOL_GESTURES) expect(COWORKER_TOOLS[gesture].layers.map(layer => layer.id)).toEqual(expect.arrayContaining(Object.keys(TOOL_TRACKS[gesture])))
    })

    it('goes from a value to the next, or holds it until its moment', () => {
        const at = [0, 0.5, 1]
        expect(valueAt({ at, pace: 'even' }, [0, 10, 0], 0.25)).toBe(5)
        expect(valueAt({ at }, [0, 10, 0], 0.5)).toBe(10)
        expect(valueAt({ at, pace: 'hold' }, [0, 10, 0], 0.49)).toBe(0)
        expect(valueAt({ at, pace: 'hold' }, [0, 10, 0], 0.51)).toBe(10)
    })
})
