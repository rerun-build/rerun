import { openPrivate, sealPrivate } from '@/lib/oauth/mobile-ticket'

// What a call opened by an API key (`start_call`) carries from one turn to the next: who calls, in
// whose name, which coworker, in which language and voice. Encrypted, so whoever holds it reads none of
// it, and of its own kind, so a token of the phone's calls never opens it.
export type ApiCall = {
    workspaceId: number
    // The member the key acts for, null for a key that acts as the workspace.
    userId: string | null
    keyId: string
    agentId: string
    callId: string
    // The conversation the caller asked to continue, the engine's id for a coworker, the app's for the
    // Chief of Staff; null opens a new one at the pick-up.
    sessionId: string | null
    language: string
    // An id of CALL_VOICES, null when the hub holds no voice.
    voice: string | null
}

type ApiCallClaims = { kind: 'api-call'; exp: number } & ApiCall

export const API_CALL_TTL_MS = 2 * 60 * 60 * 1000

export function mintApiCallToken(call: ApiCall): string {
    return sealPrivate({ kind: 'api-call', ...call }, API_CALL_TTL_MS)
}

export function readApiCallToken(raw: string | null | undefined): ApiCall | null {
    try {
        const { kind, exp, ...call } = openPrivate<ApiCallClaims>(raw, 'call token')
        return kind === 'api-call' ? call : null
    } catch {
        return null
    }
}
