import { callVoicesFor } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'

const resolveTarget = vi.hoisted(() => vi.fn(async () => ({})))
const hasChiefOfStaff = vi.hoisted(() => vi.fn(async () => true))
const voiceOn = vi.hoisted(() => ({ value: true }))

vi.mock('../chat.service', () => ({ resolveAgentTarget: resolveTarget }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: hasChiefOfStaff }))
vi.mock('@/lib/ai/speak', () => ({ speechAvailable: () => voiceOn.value }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'fr', workspaceLocale: async () => 'en' }))
vi.mock('@/lib/webhooks/payload', () => ({ webhookOrigin: async () => 'https://app.example.com' }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))

const { callTools } = await import('./calls')
const { readApiCallToken } = await import('@/lib/voice/api-call-token')
const { forgetLiveCalls } = await import('@/lib/voice/api-call')

const MEMBER: Actor = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'admin', boxScope: 'all' }

function startCall(args: Record<string, unknown>, { actor = MEMBER, apiKeyId = 'key-1' as string | null } = {}) {
    return callTools.start_call!({ actor, workspaceId: 7, args, followerId: null, apiKeyId, listConnections: async () => ({}) as never })
}

describe('start_call', () => {
    beforeEach(() => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
        forgetLiveCalls()
        voiceOn.value = true
    })
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.clearAllMocks()
    })

    it('hands a token for the call and the URLs to talk on, in the language of the member behind the key', async () => {
        const out = (await startCall({ agentId: 'agent-scout' })) as Record<string, unknown> & { callId: string; token: string; urls: Record<string, string> }

        expect(resolveTarget).toHaveBeenCalledWith('agent-scout', 'coworkers.use', MEMBER)
        expect(out).toMatchObject({ language: 'fr', speech: true, voice: callVoicesFor('fr')[0]!.id })
        expect(out.urls).toEqual({ turn: `https://app.example.com/api/voice/calls/${out.callId}/turn`, interrupt: `https://app.example.com/api/voice/calls/${out.callId}/interrupt`, end: `https://app.example.com/api/voice/calls/${out.callId}/end` })
        expect(readApiCallToken(out.token)).toEqual({ workspaceId: 7, userId: 'user-1', keyId: 'key-1', agentId: 'agent-scout', callId: out.callId, sessionId: null, language: 'fr', voice: callVoicesFor('fr')[0]!.id })
    })

    it('takes the language and the voice asked for, and no voice for a language without one or on a hub without any', async () => {
        const german = callVoicesFor('de')[1]!.id
        expect(await startCall({ agentId: 'agent-scout', language: 'de', voice: german, sessionId: 'engine-session' })).toMatchObject({ language: 'de', voice: german })
        expect(await startCall({ agentId: 'agent-scout', language: 'he' })).toMatchObject({ speech: false, voice: null, voices: [] })
        forgetLiveCalls()
        voiceOn.value = false
        expect(await startCall({ agentId: 'agent-scout', language: 'de' })).toMatchObject({ speech: false, voice: null, voices: [] })
    })

    it('refuses without a workspace key, on a language it cannot read, and past two open calls', async () => {
        await expect(startCall({ agentId: 'agent-scout' }, { apiKeyId: null })).rejects.toThrow('workspace API key only')
        await expect(startCall({ agentId: 'agent-scout', language: 'German' })).rejects.toThrow('not a language tag')
        await startCall({ agentId: 'agent-scout' })
        await startCall({ agentId: 'agent-scout' })
        await expect(startCall({ agentId: 'agent-scout' })).rejects.toThrow('2 calls are already open')
    })

    it('calls the Chief of Staff only for a member, in a workspace that has one', async () => {
        await expect(startCall({ agentId: 'foreman' }, { actor: { kind: 'workspace', workspaceId: 7 } })).rejects.toThrow('acts for the workspace')
        hasChiefOfStaff.mockResolvedValueOnce(false)
        await expect(startCall({ agentId: 'foreman' })).rejects.toThrow('no Chief of Staff')
        expect(await startCall({ agentId: 'foreman' })).toMatchObject({ speech: true })
    })
})
