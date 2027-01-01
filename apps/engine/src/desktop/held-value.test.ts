import { describe, expect, it } from 'vitest'
import { holdsValue } from './held-value.js'

describe('what a field holds, against what it was given', () => {
    it('is the same number whatever the way it is laid out', () => {
        for (const [held, value] of [['1,5', '1.5'], ['1.50', '1.5'], ['1.234,50', '1234.50'], ['1,234.50', '1234.5'], ['$ 1,234', '1234'], ['12 500 €', '12500'], ['−5', '-5'], ['1 234', '1234']] as const) expect([held, value, holdsValue(held, value)]).toEqual([held, value, true])
    })

    it('is not another number written with the same digits', () => {
        for (const [held, value] of [['15', '1.5'], ['1.5', '15'], ['5', '-5'], ['12.34', '1234'], ['100', '10']] as const) expect([held, value, holdsValue(held, value)]).toEqual([held, value, false])
    })

    it('is the same phone number, reference or text once laid out', () => {
        for (const [held, value] of [['(555) 123-4567', '5551234567'], ['+1 555 123 4567', '+15551234567'], ['4111-1111-1111-1111', '4111111111111111'], ['12/01/2027', '12-01-2027'], ['ALEX  Rivera', 'Alex Rivera']] as const) expect([held, value, holdsValue(held, value)]).toEqual([held, value, true])
        expect(holdsValue('12345678901234567891', '12345678901234567892')).toBe(false)
        expect(holdsValue('', 'Alex')).toBe(false)
        expect(holdsValue('…', '!')).toBe(false)
    })
})
