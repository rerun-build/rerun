import { createHmac, timingSafeEqual } from 'node:crypto'

// Every capture starts a browser, and a render page draws what its query asks for on our own domain:
// only a query our server signed is honoured.
function getSecret(): string {
    const secret = process.env.BOARD_IMAGE_SECRET
    if (!secret) throw new Error('BOARD_IMAGE_SECRET is not set')
    return secret
}

export function signImageQuery(query: string): string {
    return createHmac('sha256', getSecret()).update(query).digest('base64url')
}

export function imageQuerySigned(query: string, signature: string): boolean {
    const given = Buffer.from(signature)
    const expected = Buffer.from(signImageQuery(query))
    return given.length === expected.length && timingSafeEqual(given, expected)
}

// A render page's query that opens it for `lifeMs`: its fields sorted, when it expires, and our signature.
export function signExpiringQuery(fields: Record<string, string>, lifeMs: number, now = Date.now()): string {
    const params = new URLSearchParams({ ...fields, exp: String(now + lifeMs) })
    params.sort()
    params.set('sig', signImageQuery(params.toString()))
    return params.toString()
}

// The fields `names` of a query signExpiringQuery made, null once it expired or when one of them changed.
export function readExpiringQuery<Name extends string>(search: URLSearchParams, names: readonly Name[], now = Date.now()): Record<Name, string | null> | null {
    const signature = search.get('sig')
    const expires = search.get('exp')
    if (!signature || !(Number(expires) > now)) return null
    const signed = new URLSearchParams({ exp: expires! })
    for (const name of names) {
        const value = search.get(name)
        if (value !== null) signed.set(name, value)
    }
    signed.sort()
    if (!imageQuerySigned(signed.toString(), signature)) return null
    return Object.fromEntries(names.map(name => [name, search.get(name)])) as Record<Name, string | null>
}
