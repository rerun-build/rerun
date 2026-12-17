import { afterEach, describe, expect, it, vi } from 'vitest'
import { priceMultiplierFromEnv } from './price-multiplier'

describe('priceMultiplierFromEnv', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('reads a positive number', () => {
        vi.stubEnv('SOME_MULTIPLIER', '1.25')
        expect(priceMultiplierFromEnv('SOME_MULTIPLIER', 1)).toBe(1.25)
    })

    it.each([undefined, '', 'abc', '0', '-2', 'Infinity'])('falls back when it reads %j', value => {
        vi.stubEnv('SOME_MULTIPLIER', value)
        expect(priceMultiplierFromEnv('SOME_MULTIPLIER', 1.5)).toBe(1.5)
    })
})
