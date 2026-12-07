import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { asBoolean, asBooleanRecord, asCsvList, asNumber, asRecordList, asString, asStringArray, asStringList, asStringOrEmpty, clamp, mcpArg, parseArgs, requireAgreement, requireConfirmation, requireString } from './args'

describe('requireString', () => {
    it('returns a non-empty string and names the missing field otherwise', () => {
        expect(requireString('x', 'id')).toBe('x')
        expect(() => requireString('', 'id')).toThrow('Missing required argument: id')
        expect(() => requireString(3, 'id')).toThrow('Missing required argument: id')
    })
})

describe('asString / asNumber', () => {
    it('reads an empty string as absent', () => {
        expect(asString('')).toBeUndefined()
        expect(asString(1)).toBeUndefined()
        expect(asString('a')).toBe('a')
    })

    it('refuses NaN, infinities and numeric strings', () => {
        expect(asNumber(NaN)).toBeUndefined()
        expect(asNumber(Infinity)).toBeUndefined()
        expect(asNumber('5')).toBeUndefined()
        expect(asNumber(0)).toBe(0)
    })
})

describe('asStringArray', () => {
    it('keeps only the non-empty strings and reads anything else as empty', () => {
        expect(asStringArray(['a', '', 3, null, 'b'])).toEqual(['a', 'b'])
        expect(asStringArray('a')).toEqual([])
    })
})

describe('asBooleanRecord', () => {
    it('keeps the boolean entries only', () => {
        expect(asBooleanRecord({ a: true, b: 'yes', c: false })).toEqual({ a: true, c: false })
    })

    it('reads a record with no boolean, or no object at all, as absent', () => {
        expect(asBooleanRecord({ a: 1 })).toBeUndefined()
        expect(asBooleanRecord(null)).toBeUndefined()
        expect(asBooleanRecord('x')).toBeUndefined()
    })
})

describe('clamp', () => {
    it('uses the fallback only when the value is absent', () => {
        expect(clamp(undefined, 20, 100)).toBe(20)
    })

    it('truncates and keeps the value between 1 and the max', () => {
        expect(clamp(7.9, 20, 100)).toBe(7)
        expect(clamp(0, 20, 100)).toBe(1)
        expect(clamp(-5, 20, 100)).toBe(1)
        expect(clamp(500, 20, 100)).toBe(100)
    })
})

describe('requireConfirmation / requireAgreement', () => {
    it('accepts only a literal true', () => {
        expect(() => requireConfirmation({ confirm: true }, 'the agent')).not.toThrow()
        expect(() => requireConfirmation({ confirm: 'true' }, 'the agent')).toThrow('This deletes the agent for good')
        expect(() => requireAgreement({}, 'its memories')).toThrow('This sends its memories out of the workspace')
        expect(() => requireAgreement({ confirm: true }, 'its memories')).not.toThrow()
    })
})

describe('asStringOrEmpty / asBoolean', () => {
    it('keeps an empty string, unlike asString', () => {
        expect(asStringOrEmpty('')).toBe('')
        expect(asStringOrEmpty('a')).toBe('a')
        expect(asStringOrEmpty(1)).toBeUndefined()
    })

    it('reads only a real boolean', () => {
        expect(asBoolean(false)).toBe(false)
        expect(asBoolean('true')).toBeUndefined()
    })
})

describe('asStringList / asCsvList / asRecordList', () => {
    it('tells a missing list from an empty one and keeps the empty strings', () => {
        expect(asStringList(['a', '', 3])).toEqual(['a', ''])
        expect(asStringList([])).toEqual([])
        expect(asStringList('a')).toBeUndefined()
    })

    it('also takes one comma-separated string', () => {
        expect(asCsvList('a,b')).toEqual(['a', 'b'])
        expect(asCsvList(['a', 1])).toEqual(['a'])
        expect(asCsvList(3)).toBeUndefined()
    })

    it('keeps the plain objects of a list, never an array nor null', () => {
        expect(asRecordList([{ a: 1 }, null, [1], 'x', { b: 2 }])).toEqual([{ a: 1 }, { b: 2 }])
        expect(asRecordList({ a: 1 })).toBeUndefined()
    })
})

describe('parseArgs', () => {
    const schema = z.object({
        id: mcpArg.required('id'),
        name: mcpArg.string(),
        note: mcpArg.stringOrEmpty(),
        limit: mcpArg.clamped(20, 100),
        tags: mcpArg.stringArray(),
        flag: mcpArg.boolean(),
        list: mcpArg.read(v => {
            if (v !== undefined && !Array.isArray(v)) throw new Error('list must be an array.')
            return (v as unknown[] | undefined) ?? []
        }),
    })

    it('reads each argument as its parser does', () => {
        expect(parseArgs(schema, { id: 'a', name: '', note: '', limit: 500, tags: ['x', '', 3], flag: 'true', extra: 1 })).toEqual({ id: 'a', name: undefined, note: '', limit: 100, tags: ['x'], flag: undefined, list: [] })
    })

    it("refuses a missing or empty required string with requireString's message", () => {
        expect(() => parseArgs(schema, {})).toThrow('Missing required argument: id')
        expect(() => parseArgs(schema, { id: '' })).toThrow('Missing required argument: id')
        expect(() => parseArgs(schema, { id: 7 })).toThrow('Missing required argument: id')
    })

    it("turns a reader's Error into the refusal, and reports the first one in the order of the keys", () => {
        expect(() => parseArgs(schema, { id: 'a', list: 'x' })).toThrow('list must be an array.')
        expect(() => parseArgs(schema, { list: 'x' })).toThrow('Missing required argument: id')
    })
})
