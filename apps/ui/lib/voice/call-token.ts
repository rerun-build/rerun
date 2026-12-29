import { open, seal } from '@/lib/oauth/mobile-ticket'

// A call asks for a sentence every second or two, and checking its caller costs a third of a second
// each time: the hub signs the call once when it starts, and each sentence carries that signature.
// It opens nothing but the voice of this call, for as long as a call lasts.
type CallClaims = { kind: 'call'; ws: number; agentId: string; callId: string; exp: number }

const CALL_TOKEN_TTL_MS = 2 * 60 * 60 * 1000

// Null on a hub with no secret to sign with: the sentences then carry the caller's own headers.
export function mintCallToken(call: { workspaceId: number; agentId: string; callId: string }): string | null {
    try {
        return seal({ kind: 'call', ws: call.workspaceId, agentId: call.agentId, callId: call.callId }, CALL_TOKEN_TTL_MS)
    } catch {
        return null
    }
}

// The call a token signs, or null for one missing, forged or expired.
export function readCallToken(raw: string | null | undefined): { workspaceId: number; agentId: string; callId: string } | null {
    if (!raw) return null
    try {
        const claims = open<CallClaims>(raw, 'call token')
        return claims.kind === 'call' ? { workspaceId: claims.ws, agentId: claims.agentId, callId: claims.callId } : null
    } catch {
        return null
    }
}
