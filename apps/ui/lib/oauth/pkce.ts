import { createHash, randomBytes } from 'node:crypto'

// RFC 7636 with S256, for every sign-in Rerun starts (an MCP server, a managed provider, Claude) and
// every one it answers (the desktop app, an MCP client). Server-only: it uses node:crypto.

export type Pkce = { verifier: string; challenge: string; state: string }

export function pkceChallenge(verifier: string): string {
    return createHash('sha256').update(verifier).digest('base64url')
}

// 32 random bytes give the 43-character verifier the RFC asks for at least. `state` ties the callback
// to this start; Claude's sign-in has always sent a longer one than the others.
export function createPkce({ stateBytes = 24 }: { stateBytes?: number } = {}): Pkce {
    const verifier = randomBytes(32).toString('base64url')
    return { verifier, challenge: pkceChallenge(verifier), state: randomBytes(stateBytes).toString('base64url') }
}
