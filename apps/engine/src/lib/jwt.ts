// The claims of a JWT, read without checking its signature: only for a token this box was handed by
// the issuer itself, to learn what it says of the account.
export function jwtClaims(token: string): Record<string, unknown> | null {
    const payload = token.split('.')[1]
    if (!payload) return null
    try {
        const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
        return claims && typeof claims === 'object' && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null
    } catch {
        return null
    }
}
