// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { readContextGauge, setContextGauge } from './context-gauge'

describe('the context gauge preference', () => {
    afterEach(() => localStorage.clear())

    it('is off by default', () => {
        expect(readContextGauge()).toBe(false)
    })

    it('keeps the gauge on this device, and forgets it once switched off', () => {
        setContextGauge(true)
        expect(readContextGauge()).toBe(true)
        setContextGauge(false)
        expect(readContextGauge()).toBe(false)
        expect(localStorage.length).toBe(0)
    })
})
