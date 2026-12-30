import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { coerceJsonArray, numbersFromText } from './json-input.js'

function repaired(schema: z.ZodType, value: unknown): unknown {
    const { error } = schema.safeParse(value)
    if (!error) throw new Error('the schema takes this value as it is')
    return numbersFromText(value, error.issues)
}

describe('numbersFromText', () => {
    it('converts a refused number and leaves a text made of digits', () => {
        expect(repaired(z.object({ year: z.string(), count: z.number() }), { year: '2026', count: '6' })).toEqual({ year: '2026', count: 6 })
    })

    it('converts nothing under a list written as JSON text, whose path the value does not have', () => {
        const schema = z.object({ items: z.preprocess(coerceJsonArray, z.array(z.object({ box: z.object({ n: z.number() }) }))) })
        expect(repaired(schema, { items: '[{"box":{"n":"5"}}]' })).toBeNull()
        const numbers = z.object({ items: z.preprocess(coerceJsonArray, z.array(z.number())) })
        expect(repaired(numbers, { items: '["5","6","7"]' })).toBeNull()
    })

    it.each([
        ['a literal', z.literal(8)],
        ['one of several literals', z.union([z.literal(4), z.literal(6), z.literal(8)])],
        ['a number or a boolean', z.union([z.number(), z.boolean()])],
    ])('converts a number the schema takes as %s', (_, field) => {
        expect(repaired(z.object({ field }), { field: '8' })).toEqual({ field: 8 })
    })

    it('leaves a text refused by a list of texts', () => {
        expect(repaired(z.object({ size: z.enum(['small', 'large']) }), { size: '8' })).toBeNull()
    })
})
