import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { EngineRequestError } from '@/lib/engine/client'
import { callRoute, contractContext, contractSessionUser, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

import { BAKERIES, CHIEF_MINE, ELSEWHERE, conversationTables } from './message-contract.fixture'

type SessionWorkspace = Awaited<ReturnType<typeof import('@/supabase/session/getServerSession').getSessionWorkspace>>

// An emoji set on a message from the phone, kept by the machine beside the message, the member named by
// their account. Text for an emoji, a message of another workspace, or a machine that predates it is
// refused.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({
    setSessionMessageReaction: vi.fn<typeof import('@/lib/engine/client').setSessionMessageReaction>(),
    supportsMessageReactions: vi.fn<typeof import('@/lib/engine/client').supportsMessageReactions>(),
}))

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@/supabase/session/getServerSession', async importOriginal => ({
    ...(await importOriginal<typeof import('@/supabase/session/getServerSession')>()),
    getAuthUser: async () => state.ctx?.authUser,
    getSessionWorkspace: async (): Promise<SessionWorkspace> => ({
        supabase: state.db!.client,
        user: contractSessionUser('user-ada', 7),
        workspaceRefused: false,
        membership: { role: 'admin', box_scope: 'all', organization_staff: false, notification_prefs: null },
        workspace: null,
    }),
}))

const react = async (id: string, messageId: string, body: { emoji: string; reacted: boolean }) => {
    const { PUT } = await import('@/app/api/v1/conversations/[id]/messages/[messageId]/reactions/route')
    return callRoute(PUT, mobileApi.setMessageReaction, { params: { id, messageId }, body })
}

describe('reacting to a message from the phone', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        state.db = fakeSupabase(tableResolver(conversationTables))
        state.ctx = contractContext(state.db)
        engine.supportsMessageReactions.mockResolvedValue(true)
        engine.setSessionMessageReaction.mockResolvedValue([{ emoji: '👍', memberIds: ['user-bob', 'user-ada'] }])
    })

    it('sets the member’s emoji on the machine and answers every reaction of the message', async () => {
        expect(await expectContract(mobileApi.setMessageReaction, await react(BAKERIES, 'engine-msg-a1', { emoji: '👍', reacted: true }))).toEqual({ reactions: [{ emoji: '👍', memberIds: ['user-bob', 'user-ada'] }] })
        expect(engine.setSessionMessageReaction).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries', 'msg-a1', { memberId: 'user-ada', emoji: '👍', reacted: true })
    })

    it('reacts in a conversation with the Chief of Staff the same way', async () => {
        await expectContract(mobileApi.setMessageReaction, await react(CHIEF_MINE, 'engine-msg-a1', { emoji: '🔥', reacted: false }))
        expect(engine.setSessionMessageReaction).toHaveBeenCalledWith(expect.anything(), 'foreman', 'eng-chief-ada', 'msg-a1', { memberId: 'user-ada', emoji: '🔥', reacted: false })
    })

    it('refuses text for an emoji, a message of another workspace or not of the machine, and a machine that predates it', async () => {
        await expectContract(mobileApi.setMessageReaction, await react(BAKERIES, 'engine-msg-a1', { emoji: 'lol', reacted: true }), 400)
        await expectContract(mobileApi.setMessageReaction, await react(ELSEWHERE, 'engine-msg-a1', { emoji: '👍', reacted: true }), 404)
        expect(await expectContract(mobileApi.setMessageReaction, await react(BAKERIES, 'stream-a1', { emoji: '👍', reacted: true }), 404)).toMatchObject({ code: 'messageNotFound' })
        engine.setSessionMessageReaction.mockRejectedValueOnce(new EngineRequestError('message not found', 404))
        await expectContract(mobileApi.setMessageReaction, await react(BAKERIES, 'engine-gone', { emoji: '👍', reacted: true }), 404)
        engine.supportsMessageReactions.mockResolvedValue(false)
        expect(await expectContract(mobileApi.setMessageReaction, await react(BAKERIES, 'engine-msg-a1', { emoji: '👍', reacted: true }), 409)).toMatchObject({ code: 'messageReactionsEngineOutdated' })
        expect(engine.setSessionMessageReaction).toHaveBeenCalledTimes(1)
    })
})
