import { errorMessage } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('errorMessage', () => {
    it('reads the message of an Error, without its name', () => {
        expect(errorMessage(new Error('socket hang up'))).toBe('socket hang up')
        expect(errorMessage(new TypeError('fetch failed'))).toBe('fetch failed')
    })

    it('writes anything else as text', () => {
        expect(errorMessage('timed out')).toBe('timed out')
        expect(errorMessage(42)).toBe('42')
        expect(errorMessage(undefined)).toBe('undefined')
        expect(errorMessage({ code: 'E' })).toBe('[object Object]')
    })

    it('gives the fallback instead for what is not an Error', () => {
        expect(errorMessage('raw', 'Payment failed')).toBe('Payment failed')
        expect(errorMessage(null, 'Payment failed')).toBe('Payment failed')
        expect(errorMessage(new Error('Card declined'), 'Payment failed')).toBe('Card declined')
    })
})
