import type { z } from 'zod'

// A tool input the model wrote as a JSON string instead of an array or an object.
export function coerceJsonArray(value: unknown): unknown {
    if (typeof value !== 'string') return value
    try {
        return JSON.parse(value)
    } catch {
        return value
    }
}

const NUMBER_AS_TEXT = /^-?\d+(\.\d+)?$/

function expectsNumber(issue: z.core.$ZodIssue): boolean {
    if (issue.code === 'invalid_type') return issue.expected === 'number'
    if (issue.code === 'invalid_value') return issue.values.some(value => typeof value === 'number')
    return issue.code === 'invalid_union' && issue.errors.some(branch => branch.some(inner => inner.path.length === 0 && expectsNumber(inner)))
}

// Some models (MiniMax-M4) quote the numbers they write inside a list or an object. Led by what the
// schema refused, so a text field made of digits is never touched. Null when there is nothing to convert.
export function numbersFromText(value: unknown, issues: readonly z.core.$ZodIssue[]): unknown {
    const repaired = structuredClone(value)
    let converted = false
    for (const issue of issues) {
        const key = issue.path.at(-1)
        if (key === undefined || !expectsNumber(issue)) continue
        // The path follows the value the schema read: a list written as JSON text has no such step here.
        const parent = issue.path.slice(0, -1).reduce<unknown>((node, step) => (node as Record<PropertyKey, unknown> | null | undefined)?.[step], repaired)
        if (typeof parent !== 'object' || parent === null) continue
        const fields = parent as Record<PropertyKey, unknown>
        const written = fields[key]
        if (typeof written !== 'string' || !NUMBER_AS_TEXT.test(written)) continue
        fields[key] = Number(written)
        converted = true
    }
    return converted ? repaired : null
}
