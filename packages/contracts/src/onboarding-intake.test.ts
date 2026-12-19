import { describe, expect, it } from 'vitest'

import { EMAIL_SHAPE, looksLikeEmail } from './onboarding-intake.js'

describe('the shape of an address', () => {
    it('takes something, an @ and a domain with a dot', () => {
        expect(EMAIL_SHAPE.test('ada@acme.test')).toBe(true)
        expect(EMAIL_SHAPE.test('Ada.Lovelace+news@mail.acme.co.uk')).toBe(true)
    })

    it('refuses what is not one', () => {
        for (const value of ['', 'ada', 'ada@', '@acme.test', 'ada@acme', 'ada@@acme.test', 'ada @acme.test', 'ada@acme .test']) expect(EMAIL_SHAPE.test(value)).toBe(false)
    })

    it('trims nothing and folds no case, which each reader does itself', () => {
        expect(EMAIL_SHAPE.test(' ada@acme.test')).toBe(false)
        expect(EMAIL_SHAPE.test('ADA@ACME.TEST')).toBe(true)
        expect(looksLikeEmail('  ada@acme.test ')).toBe(true)
    })
})
