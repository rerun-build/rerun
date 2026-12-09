import type { DoubleTapKey } from '@rerun/contracts'
import { describe, expect, it, vi } from 'vitest'
import { createDoubleControl, type DoubleControlDeps } from '../src/main/double-control'

function setup(options: { supported?: boolean; permitted?: boolean; focused?: boolean } = {}) {
    let time = 0
    let focused = options.focused ?? false
    const helpers: { onKey: (kind: DoubleTapKey) => void; onExit: () => void; requests: unknown[]; stopped: boolean }[] = []
    const deps: DoubleControlDeps = {
        supported: () => options.supported ?? true,
        permitted: () => options.permitted ?? true,
        helper: events => {
            const helper = { ...events, requests: [] as unknown[], stopped: false }
            helpers.push(helper)
            return {
                request: async (cmd, fields) => {
                    helper.requests.push({ cmd, ...fields })
                    return {}
                },
                stop: () => {
                    helper.stopped = true
                },
            }
        },
        appPageFocused: () => focused,
        now: () => time,
    }
    const control = createDoubleControl(deps)
    const keys = (steps: [number, DoubleTapKey][]) => {
        for (const [at, kind] of steps) {
            time = at
            helpers[helpers.length - 1].onKey(kind)
        }
    }
    return { control, helpers, keys, focus: (value: boolean) => (focused = value) }
}

const DOUBLE: [number, DoubleTapKey][] = [
    [0, 'down'],
    [60, 'up'],
    [200, 'down'],
    [260, 'up'],
]

describe('createDoubleControl', () => {
    it('asks the helper to watch Ctrl and presses on two quick taps', () => {
        const { control, helpers, keys } = setup()
        const press = vi.fn()
        expect(control.start(press)).toBe('ok')
        expect(helpers[0].requests).toEqual([{ cmd: 'keys', on: true }])
        keys(DOUBLE)
        expect(press).toHaveBeenCalledTimes(1)
    })

    it('presses nothing on Ctrl+C', () => {
        const { control, keys } = setup()
        const press = vi.fn()
        control.start(press)
        keys([
            [0, 'down'],
            [20, 'other'],
            [60, 'up'],
            [200, 'down'],
            [260, 'up'],
        ])
        expect(press).not.toHaveBeenCalled()
    })

    it('leaves the double Ctrl to the page while the main window has the focus', () => {
        const { control, keys } = setup({ focused: true })
        const press = vi.fn()
        control.start(press)
        keys(DOUBLE)
        expect(press).not.toHaveBeenCalled()
    })

    it('says why it cannot start, without a helper', () => {
        expect(setup({ supported: false }).control.start(vi.fn())).toBe('unsupported')
        const withoutAccessibility = setup({ permitted: false })
        expect(withoutAccessibility.control.start(vi.fn())).toBe('permission')
        expect(withoutAccessibility.helpers).toHaveLength(0)
    })

    it('starts the helper again when it dies, and not once stopped', () => {
        const { control, helpers } = setup()
        control.start(vi.fn())
        helpers[0].onExit()
        expect(helpers).toHaveLength(2)
        control.stop()
        expect(helpers[1].stopped).toBe(true)
        helpers[1].onExit()
        expect(helpers).toHaveLength(2)
    })

    it('lets a helper that keeps dying go', () => {
        const { control, helpers } = setup()
        control.start(vi.fn())
        for (let attempt = 0; attempt < 10; attempt++) helpers[helpers.length - 1].onExit()
        expect(helpers).toHaveLength(4)
    })
})
