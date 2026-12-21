import { mobileApi, type Meeting } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The card of a video call in the chat of the app: what the coworker did in the call, Leave and Try again.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, meeting: null as Meeting | null, acted: [] as string[], resolved: [] as string[] }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => ({ ...(await importOriginal<object>()), requireWorkspaceContext: async () => state.ctx }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/app/api/_services/chat.service', () => ({
    resolveAgentTarget: async (agentId: string) => {
        state.resolved.push(agentId)
        return { engineAgentId: 'scout', conn: { baseUrl: 'http://engine.test', apiKey: 'k', workspaceId: 7 } }
    },
}))
vi.mock('@/lib/engine/client', async importOriginal => {
    const original = await importOriginal<typeof import('@/lib/engine/client')>()
    const known = (meetingId: string) => {
        if (!state.meeting || state.meeting.id !== meetingId) throw new original.EngineRequestError('meeting not found', 404, { method: 'GET', path: '/x', body: null })
        return state.meeting
    }
    return {
        ...original,
        getMeeting: async (_conn: unknown, _agent: string, meetingId: string) => known(meetingId),
        leaveMeeting: async (_conn: unknown, _agent: string, meetingId: string) => (state.acted.push('leave'), { ...known(meetingId), state: 'ended' as const }),
        retryMeeting: async (_conn: unknown, _agent: string, meetingId: string) => (state.acted.push('retry'), { ...known(meetingId), state: 'joining' as const }),
    }
})

const MEETING: Meeting = {
    id: 'm1',
    agentId: 'scout',
    provider: 'meet',
    title: 'Weekly pipeline review',
    url: 'https://meet.google.com/abc-defg-hij',
    state: 'live',
    events: [
        { at: '2026-12-17T14:00:00.000Z', kind: 'waiting' },
        { at: '2026-12-17T14:01:00.000Z', kind: 'admitted' },
        { at: '2026-12-17T14:07:00.000Z', kind: 'posted', text: 'The Q4 forecast sheet is in Pipeline 2027.' },
    ],
}

describe('the meeting card of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver({ agents: [{ id: 'a-scout', engine_agent_id: 'scout', workspace_id: 7 }] }))
        state.ctx = contractContext(state.db)
        state.resolved = []
        state.meeting = MEETING
        state.acted = []
    })

    it('reads the call as the coworker lives it', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/meetings/[meetingId]/route')
        const read = await expectContract(mobileApi.getMeeting, await callRoute(GET, mobileApi.getMeeting, { params: { id: 'scout', meetingId: 'm1' } }))
        expect(read).toEqual(MEETING)
        // The card names the coworker by its engine id: the access check reads its row.
        expect(state.resolved).toEqual(['a-scout'])
    })

    it('takes the coworker out of the call, and sends it back', async () => {
        const { POST } = await import('@/app/api/v1/agents/[id]/meetings/[meetingId]/route')
        expect(await expectContract(mobileApi.actOnMeeting, await callRoute(POST, mobileApi.actOnMeeting, { params: { id: 'scout', meetingId: 'm1' }, body: { action: 'leave' } }))).toMatchObject({ state: 'ended' })
        expect(await expectContract(mobileApi.actOnMeeting, await callRoute(POST, mobileApi.actOnMeeting, { params: { id: 'scout', meetingId: 'm1' }, body: { action: 'retry' } }))).toMatchObject({ state: 'joining' })
        expect(state.acted).toEqual(['leave', 'retry'])
    })

    it('answers 404 for a meeting the engine no longer knows', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/meetings/[meetingId]/route')
        await expectContract(mobileApi.getMeeting, await callRoute(GET, mobileApi.getMeeting, { params: { id: 'scout', meetingId: 'gone' } }), 404)
    })
})
