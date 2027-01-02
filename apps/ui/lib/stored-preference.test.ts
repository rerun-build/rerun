// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { storedSwitch } from './stored-preference'

describe('storedSwitch', () => {
    afterEach(() => localStorage.clear())

    it.each([
        { defaultOn: false, written: 'on' },
        { defaultOn: true, written: 'off' },
    ])('starts at its default ($defaultOn) and only writes the other side', ({ defaultOn, written }) => {
        const choice = storedSwitch('rerun:test', defaultOn)
        expect(choice.read()).toBe(defaultOn)
        choice.set(!defaultOn)
        expect(choice.read()).toBe(!defaultOn)
        expect(localStorage.getItem('rerun:test')).toBe(written)
        choice.set(defaultOn)
        expect(choice.read()).toBe(defaultOn)
        expect(localStorage.length).toBe(0)
    })

    it('keeps its default on a value it does not know', () => {
        localStorage.setItem('rerun:test', 'maybe')
        expect(storedSwitch('rerun:test', true).read()).toBe(true)
        expect(storedSwitch('rerun:test', false).read()).toBe(false)
    })
})
