import { describe, expect, it } from 'vitest'
import { decodeJsonString, parseJsonOr } from './json.js'

describe('parseJsonOr', () => {
    it('reads valid JSON', () => {
        expect(parseJsonOr('{"a":[1,2]}', null)).toEqual({ a: [1, 2] })
        expect(parseJsonOr('null', 'fallback')).toBeNull()
    })

    it('returns the fallback for text that is not JSON', () => {
        expect(parseJsonOr('not json', null)).toBeNull()
        expect(parseJsonOr('', undefined)).toBeUndefined()
        expect(parseJsonOr('{"a":', 'raw')).toBe('raw')
    })
})

describe('decodeJsonString', () => {
    it('parses an array a model sent as a string', () => {
        expect(decodeJsonString('[{"question":"Which one?"}]')).toEqual([{ question: 'Which one?' }])
    })

    it('keeps a string that is not JSON as it came', () => {
        expect(decodeJsonString('Which one?')).toBe('Which one?')
    })

    it('passes anything but a string through', () => {
        const questions = [{ question: 'Which one?' }]
        expect(decodeJsonString(questions)).toBe(questions)
        expect(decodeJsonString(undefined)).toBeUndefined()
    })
})
