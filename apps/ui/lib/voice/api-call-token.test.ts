import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { sealPrivate } from '@/lib/oauth/mobile-ticket'

import { mintApiCallToken, readApiCallToken, type ApiCall } from './api-call-token'
import { mintCallToken } from './call-token'

const CALL: ApiCall = { workspaceId: 7, userId: 'user-1', keyId: 'key-1', agentId: 'agent-scout', callId: 'call-1', sessionId: null, language: 'de', voice: 'de-susi' }

describe('the token of a call opened by an API key', () => {
    beforeEach(() => vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret'))
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.useRealTimers()
    })

    it('carries the call it was minted for, unreadable by whoever holds it', () => {
        const token = mintApiCallToken(CALL)
        expect(readApiCallToken(token)).toEqual(CALL)
        expect(token).not.toContain('agent-scout')
        expect(Buffer.from(token.split('.')[2]!, 'base64url').toString('utf8')).not.toContain('user-1')
    })

    it('refuses a token tampered with, missing, of the phone, or of another kind', () => {
        const token = mintApiCallToken(CALL)
        expect(readApiCallToken(`${token}x`)).toBeNull()
        expect(readApiCallToken(undefined)).toBeNull()
        expect(readApiCallToken(mintCallToken({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' }))).toBeNull()
        expect(readApiCallToken(sealPrivate({ kind: 'device', ...CALL }, 60_000))).toBeNull()
    })

    it('expires after two hours', () => {
        vi.useFakeTimers()
        const token = mintApiCallToken(CALL)
        vi.advanceTimersByTime(2 * 60 * 60 * 1000 - 1)
        expect(readApiCallToken(token)).toEqual(CALL)
        vi.advanceTimersByTime(2)
        expect(readApiCallToken(token)).toBeNull()
    })
})
