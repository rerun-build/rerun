import { describe, expect, it } from 'vitest'

import { nameProblem } from './name-problem'

describe('what is wrong with the name of an organization', () => {
    it.each([
        ['Nordlys Studio', null],
        ['  Nordlys  ', null],
        ['   ', { kind: 'missing' }],
        ['a'.repeat(41), { kind: 'tooLong', length: 41 }],
        ['A<B> {C} <D>', { kind: 'characters', characters: '< > { }' }],
        ['Nord\tlys', { kind: 'invalid' }],
    ])('%j', (name, problem) => {
        expect(nameProblem(name)).toEqual(problem)
    })

    it('names the characters to remove before the length', () => {
        expect(nameProblem(`#${'a'.repeat(41)}`)).toEqual({ kind: 'characters', characters: '#' })
    })
})
