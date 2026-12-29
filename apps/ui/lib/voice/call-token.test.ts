import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { seal } from '@/lib/oauth/mobile-ticket'

import { mintCallToken, readCallToken } from './call-token'

describe('the token of a call', () => {
    beforeEach(() => vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret'))
    afterEach(() => vi.unstubAllEnvs())

    it('opens the voice of the call it was signed for', () => {
        expect(readCallToken(mintCallToken({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' }))).toEqual({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' })
    })

    it('refuses a token tampered with, missing, or signed for something else', () => {
        const token = mintCallToken({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' })!
        expect(readCallToken(`${token}x`)).toBeNull()
        expect(readCallToken(undefined)).toBeNull()
        expect(readCallToken(seal({ kind: 'ticket', jti: 'x' }, 60_000))).toBeNull()
    })

    it('expires', () => {
        vi.useFakeTimers()
        const token = mintCallToken({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' })
        vi.advanceTimersByTime(2 * 60 * 60 * 1000 + 1)
        expect(readCallToken(token)).toBeNull()
        vi.useRealTimers()
    })

    it('is not minted on a hub with nothing to sign with', () => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', '')
        expect(mintCallToken({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' })).toBeNull()
    })
})
