// What React's Flight client reads back as a plain value: a string that starts with `$` is a reference
// unless doubled, and the few values JSON has no word for are spelled out.
function flightValue(value: unknown): unknown {
    if (value === undefined) return '$undefined'
    if (value === null || typeof value === 'boolean') return value
    if (typeof value === 'string') return value.startsWith('$') ? `$${value}` : value
    if (typeof value === 'number') {
        if (Number.isNaN(value)) return '$NaN'
        if (value === Infinity) return '$Infinity'
        if (value === -Infinity) return '$-Infinity'
        return Object.is(value, -0) ? '$-0' : value
    }
    if (typeof value === 'bigint') return `$n${value}`
    if (value instanceof Date) return `$D${value.toISOString()}`
    if (Array.isArray(value)) return value.map(flightValue)
    if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, flightValue(entry)]))
    throw new Error(`A demo answer cannot carry a ${typeof value}`)
}

// The answer of a server action, as Next's router reads it: the root row of a Flight stream whose `a`
// is the action's result.
export function actionResponse(result: unknown): Response {
    return new Response(`0:${JSON.stringify({ a: flightValue(result) })}\n`, {
        status: 200,
        headers: { 'content-type': 'text/x-component' },
    })
}
