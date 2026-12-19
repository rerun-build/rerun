import { timingSafeEqual } from 'node:crypto'

// Constant time, so a shared secret cannot be guessed one byte at a time from response latency.
export function secretMatches(value: string | null, expected: string): boolean {
    const a = Buffer.from(value ?? '')
    const b = Buffer.from(expected)
    return b.length > 0 && a.length === b.length && timingSafeEqual(a, b)
}

// The token of an `Authorization: Bearer …` header, empty when there is none. The scheme is case
// sensitive and nothing is trimmed: a caller that trims does it itself.
function tokenOf(header: string | null): string {
    return header?.startsWith('Bearer ') ? header.slice(7) : ''
}

export function bearerToken(req: Request): string {
    return tokenOf(req.headers.get('authorization'))
}

export function bearerTokenMatches(header: string | null, expected: string): boolean {
    return secretMatches(tokenOf(header), expected)
}
