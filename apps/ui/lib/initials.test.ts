import { handleInitialsOf, initialsOf } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('initialsOf', () => {
    it('takes the first letter of the first two words, in capitals', () => {
        expect(initialsOf('ada lovelace byron')).toBe('AL')
        expect(initialsOf('Grace')).toBe('G')
        expect(initialsOf('Jean-Pierre Dupont')).toBe('JD')
    })

    it('ignores stray spaces and is empty for a blank name', () => {
        expect(initialsOf('  Jane   Doe ')).toBe('JD')
        expect(initialsOf('   ')).toBe('')
        expect(initialsOf('')).toBe('')
    })
})

describe('handleInitialsOf', () => {
    it('also cuts an email or a handle on its separators', () => {
        expect(handleInitialsOf('jane.doe@acme.com')).toBe('JD')
        expect(handleInitialsOf('jean-pierre_dupont')).toBe('JP')
        expect(handleInitialsOf('Ada Lovelace')).toBe('AL')
    })

    it('is empty for a name made of separators only', () => {
        expect(handleInitialsOf('@._-')).toBe('')
    })
})
