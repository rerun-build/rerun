import { createDoubleTapDetector } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { doubleControlKey } from './double-control'

type Press = { type: 'keydown' | 'keyup'; key: string; at: number; repeat?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean }

function fires(presses: Press[]): boolean {
    let time = 0
    const detect = createDoubleTapDetector({ now: () => time })
    let fired = false
    for (const press of presses) {
        time = press.at
        const key = doubleControlKey({ repeat: false, shiftKey: false, altKey: false, metaKey: false, ...press })
        if (key && detect(key)) fired = true
    }
    return fired
}

const tap = (at: number): Press[] => [
    { type: 'keydown', key: 'Control', at },
    { type: 'keyup', key: 'Control', at: at + 60 },
]

describe('doubleControlKey', () => {
    it('reads Ctrl tapped twice as the double Ctrl', () => {
        expect(fires([...tap(0), ...tap(200)])).toBe(true)
    })

    it('reads a single Ctrl as nothing', () => {
        expect(fires(tap(0))).toBe(false)
    })

    it('reads Ctrl+C twice as nothing', () => {
        const copy = (at: number): Press[] => [
            { type: 'keydown', key: 'Control', at },
            { type: 'keydown', key: 'c', at: at + 20 },
            { type: 'keyup', key: 'c', at: at + 40 },
            { type: 'keyup', key: 'Control', at: at + 60 },
        ]
        expect(fires([...copy(0), ...copy(150)])).toBe(false)
    })

    it('reads Ctrl with Shift as nothing', () => {
        const withShift = (at: number): Press[] => [
            { type: 'keydown', key: 'Control', at, shiftKey: true },
            { type: 'keyup', key: 'Control', at: at + 60 },
        ]
        expect(fires([...withShift(0), ...withShift(200)])).toBe(false)
    })

    it('skips the keys Chrome autofill sends without a key, and the repeats of a held key', () => {
        expect(doubleControlKey({ type: 'keydown', key: undefined as unknown as string, repeat: false, shiftKey: false, altKey: false, metaKey: false })).toBeNull()
        expect(doubleControlKey({ type: 'keydown', key: 'Control', repeat: true, shiftKey: false, altKey: false, metaKey: false })).toBeNull()
        expect(doubleControlKey({ type: 'keyup', key: 'a', repeat: false, shiftKey: false, altKey: false, metaKey: false })).toBeNull()
    })
})
