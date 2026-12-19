import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { EngineRequestError } from '@/lib/engine/client'
import { callRoute, contractContext, contractSessionUser, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'

import { AGENT, BAKERIES, CHIEF, CHIEF_MINE, ELSEWHERE, conversationTables } from './message-contract.fixture'

type SessionWorkspace = Awaited<ReturnType<typeof import('@/supabase/session/getServerSession').getSessionWorkspace>>

// A message forked from the phone: a new thread of the same coworker on a copy of it, the conversation
// it came from left as it is. A message with nothing to copy, of another workspace, or on a machine
// that predates it is refused.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({
    forkSessionMessage: vi.fn<typeof import('@/lib/engine/client').forkSessionMessage>(),
    supportsMessageFork: vi.fn<typeof import('@/lib/engine/client').supportsMessageFork>(),
}))

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/lib/ai/generate-title', () => ({ generateSessionTitle: async () => '' }))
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

const FORKED = '28c746f0-47e8-481a-9b3c-d6e7f8091a2c'

const fork = async (id: string, messageId: string) => {
    const { POST } = await import('@/app/api/v1/conversations/[id]/messages/[messageId]/fork/route')
    return callRoute(POST, mobileApi.forkConversationMessage, { params: { id, messageId } })
}

describe('forking a message from the phone', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        const rows = tableResolver(conversationTables)
        state.db = fakeSupabase((table, calls) => {
            if (table === 'sessions' && writeMethodOf(calls) === 'insert') return { data: { id: FORKED } }
            if (table === 'sessions' && writeMethodOf(calls) === 'update' && calls.some(call => call.method === 'select')) return { data: [] }
            return rows(table, calls)
        })
        state.ctx = contractContext(state.db)
        engine.supportsMessageFork.mockResolvedValue(true)
        engine.forkSessionMessage.mockResolvedValue({ sessionId: 'eng-forked', text: 'Three bakeries answered.', role: 'assistant' })
    })

    it('opens a thread of the same coworker on a copy of the message, named after where it came from', async () => {
        expect(await expectContract(mobileApi.forkConversationMessage, await fork(BAKERIES, 'engine-msg-a1'))).toEqual({ sessionId: FORKED, title: 'Three bakeries answered.' })
        expect(engine.forkSessionMessage).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries', 'msg-a1', { thread: BAKERIES, title: 'Bakeries in Lyon' })
        const [insert, preview] = state.db?.writes('sessions') ?? []
        expect(insert).toMatchObject({ method: 'insert', payload: { agent_id: AGENT, owner_user_id: null, engine_session_id: 'eng-forked', kind: 'thread', first_message: 'Three bakeries answered.' } })
        expect(preview).toMatchObject({ method: 'update', payload: { last_message: 'Three bakeries answered.', last_message_from: 'agent' }, filters: [{ table: 'sessions', method: 'eq', args: ['id', FORKED] }] })
    })

    it('names and previews the thread in plain words, whatever the copy carries', async () => {
        engine.forkSessionMessage.mockResolvedValueOnce({ sessionId: 'eng-forked', text: '<quote from="Nova" message="engine-a0">\nThe split\n</quote>\n\n## Atelier Nord\n\n**Wants a call** on Monday.', role: 'user' })
        const forked = await expectContract(mobileApi.forkConversationMessage, await fork(BAKERIES, 'engine-msg-a1'))
        const [insert] = state.db?.writes('sessions') ?? []
        const { title, first_message: firstMessage } = (insert as { payload: { title: string; first_message: string } }).payload
        expect(firstMessage).toBe('Atelier Nord Wants a call on Monday.')
        expect(title).toBe(firstMessage.slice(0, 50))
        expect(forked).toMatchObject({ title })
    })

    it('opens the thread even when its preview could not be written', async () => {
        const rows = tableResolver(conversationTables)
        state.db = fakeSupabase((table, calls) => {
            if (table === 'sessions' && writeMethodOf(calls) === 'insert') return { data: { id: FORKED } }
            if (table === 'sessions' && writeMethodOf(calls) === 'update') return { error: { message: 'connection reset' } }
            return rows(table, calls)
        })
        state.ctx = contractContext(state.db)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(await expectContract(mobileApi.forkConversationMessage, await fork(BAKERIES, 'engine-msg-a1'))).toEqual({ sessionId: FORKED, title: 'Three bakeries answered.' })
    })

    it('keeps a thread of the Chief of Staff with the member who holds it', async () => {
        await expectContract(mobileApi.forkConversationMessage, await fork(CHIEF_MINE, 'engine-msg-a1'))
        expect(state.db?.writes('sessions')[0]).toMatchObject({ method: 'insert', payload: { agent_id: CHIEF, owner_user_id: 'user-ada' } })
    })

    it('answers 404 for a message with nothing to copy or of another workspace, 409 on a machine that predates it', async () => {
        engine.forkSessionMessage.mockRejectedValueOnce(new EngineRequestError('message not found', 404))
        expect(await expectContract(mobileApi.forkConversationMessage, await fork(BAKERIES, 'engine-msg-a1'), 404)).toMatchObject({ code: 'messageNotFound' })
        await expectContract(mobileApi.forkConversationMessage, await fork(ELSEWHERE, 'engine-msg-a1'), 404)
        engine.supportsMessageFork.mockResolvedValue(false)
        expect(await expectContract(mobileApi.forkConversationMessage, await fork(BAKERIES, 'engine-msg-a1'), 409)).toMatchObject({ code: 'messageForkEngineOutdated' })
    })
})
