import { describe, expect, it } from 'vitest'
import { createDoubleTapDetector, type DoubleTapKey } from './double-tap.js'

function play(steps: [number, DoubleTapKey][]): boolean[] {
    let time = 0
    const detect = createDoubleTapDetector({ now: () => time })
    return steps.map(([at, key]) => {
        time = at
        return detect(key)
    })
}

describe('createDoubleTapDetector', () => {
    it('fires on the second quick tap', () => {
        expect(play([[0, 'down'], [80, 'up'], [200, 'down'], [260, 'up']])).toEqual([false, false, false, true])
    })

    it('fires nothing on a single tap', () => {
        expect(play([[0, 'down'], [80, 'up']])).toEqual([false, false])
    })

    it('fires nothing when another key is pressed with it, as in Ctrl+C', () => {
        expect(play([[0, 'down'], [50, 'other'], [90, 'up'], [200, 'down'], [260, 'up']])).toEqual([false, false, false, false, false])
    })

    it('forgets the first tap when another key comes between the two', () => {
        expect(play([[0, 'down'], [60, 'up'], [120, 'other'], [200, 'down'], [260, 'up']])).toEqual([false, false, false, false, false])
    })

    it('fires nothing when the key was held down', () => {
        expect(play([[0, 'down'], [900, 'up'], [1000, 'down'], [1060, 'up']])).toEqual([false, false, false, false])
    })

    it('ignores the repeated keydown of a held key', () => {
        expect(play([[0, 'down'], [30, 'down'], [60, 'down'], [80, 'up'], [200, 'down'], [260, 'up']])).toEqual([false, false, false, false, false, true])
    })

    it('fires nothing when the taps are too far apart', () => {
        expect(play([[0, 'down'], [60, 'up'], [700, 'down'], [760, 'up']])).toEqual([false, false, false, false])
    })

    it('starts afresh after a press whose keyup never came', () => {
        expect(play([[0, 'down'], [5000, 'down'], [5080, 'up'], [5200, 'down'], [5260, 'up']])).toEqual([false, false, false, false, true])
    })

    it('fires once on three quick taps', () => {
        expect(play([[0, 'down'], [50, 'up'], [150, 'down'], [200, 'up'], [300, 'down'], [350, 'up']])).toEqual([false, false, false, true, false, false])
    })
})
