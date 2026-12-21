import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionHistoryEntry } from '@rerun/contracts'
import type { Actor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({
    adoptEngineSession: vi.fn(),
    archiveConversation: vi.fn(),
    restoreConversation: vi.fn(),
    deleteConversation: vi.fn(),
    listAgentSessions: vi.fn(),
    selectMaybeSingle: vi.fn(),
}))

vi.mock('./conversation.service', () => ({ adoptEngineSession: mocks.adoptEngineSession, archiveConversation: mocks.archiveConversation, restoreConversation: mocks.restoreConversation, deleteConversation: mocks.deleteConversation }))
vi.mock('./session-history.service', () => ({ listAgentSessions: mocks.listAgentSessions }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle }))

const { archiveConversations, CHIEF_OF_STAFF_STILL_WORKING, deleteConversations, listFinishedThreads } = await import('./conversation-bulk.service')

const MEMBER = { kind: 'user', userId: 'u1', workspaceId: 1 } as unknown as Actor

const entry = (id: string, status: SessionHistoryEntry['status'] = 'idle', kind: SessionHistoryEntry['kind'] = 'thread') => ({ id, engineSessionId: `engine-${id}`, status, kind, updatedAt: '2026-10-01T00:00:00.000Z' }) as SessionHistoryEntry

beforeEach(() => {
    vi.clearAllMocks()
})

describe('archiveConversations', () => {
    it('archives each one as the caller, writes the row of one that lives on the machine alone, and tells which stayed', async () => {
        mocks.adoptEngineSession.mockResolvedValue('adopted')
        const refusal = new Error('The machine did not answer.')
        mocks.archiveConversation.mockImplementation(async (id: string) => {
            if (id === 'general') return false
            if (id === 'broken') throw refusal
            return true
        })

        const outcomes = await archiveConversations([{ conversationId: 'c1' }, { agentId: 'agent-1', sessionId: 'engine-9' }, { conversationId: 'general' }, { conversationId: 'broken' }], MEMBER)

        expect(outcomes).toEqual([
            { target: { conversationId: 'c1' }, conversationId: 'c1', done: true },
            { target: { agentId: 'agent-1', sessionId: 'engine-9' }, conversationId: 'adopted', done: true },
            { target: { conversationId: 'general' }, conversationId: 'general', done: false },
            { target: { conversationId: 'broken' }, conversationId: 'broken', done: false, error: refusal },
        ])
        expect(mocks.adoptEngineSession).toHaveBeenCalledWith('agent-1', 'engine-9', '', MEMBER)
        expect(mocks.archiveConversation).toHaveBeenCalledWith('c1', MEMBER)
    })

    it('keeps going when a conversation cannot be adopted', async () => {
        const missing = new Error('conversationNotFound')
        mocks.adoptEngineSession.mockRejectedValue(missing)
        mocks.archiveConversation.mockResolvedValue(true)

        await expect(archiveConversations([{ agentId: 'a', sessionId: 'gone' }, { conversationId: 'c1' }])).resolves.toEqual([
            { target: { agentId: 'a', sessionId: 'gone' }, conversationId: null, done: false, error: missing },
            { target: { conversationId: 'c1' }, conversationId: 'c1', done: true },
        ])
    })

    it('leaves a conversation of the Chief of Staff still working when asked to, the one its turn may run in', async () => {
        const rows: Record<string, { agent_id: string; status: string }> = { cos: { agent_id: 'chief', status: 'working' }, coworker: { agent_id: 'ada', status: 'working' }, done: { agent_id: 'chief', status: 'idle' } }
        mocks.selectMaybeSingle.mockImplementation(async (_supabase: unknown, table: string, _columns: unknown, filter: { id: string }) => ({ data: table === 'sessions' ? rows[filter.id] : { kind: filter.id === 'chief' ? 'foreman' : 'agent' } }))
        mocks.archiveConversation.mockResolvedValue(true)

        const outcomes = await archiveConversations([{ conversationId: 'cos' }, { conversationId: 'coworker' }, { conversationId: 'done' }], MEMBER, { spareWorkingChiefOfStaff: true })

        expect(outcomes.map(outcome => outcome.done)).toEqual([false, true, true])
        expect(outcomes[0]).toMatchObject({ conversationId: 'cos', error: new Error(CHIEF_OF_STAFF_STILL_WORKING) })
        expect(mocks.archiveConversation).not.toHaveBeenCalledWith('cos', MEMBER)
    })

    it('reads nothing more when nobody asked to spare the Chief of Staff', async () => {
        mocks.archiveConversation.mockResolvedValue(true)
        await archiveConversations([{ conversationId: 'cos' }], MEMBER)
        expect(mocks.selectMaybeSingle).not.toHaveBeenCalled()
        expect(mocks.archiveConversation).toHaveBeenCalledWith('cos', MEMBER)
    })

    it('refuses more than a page of list_conversations at once', async () => {
        await expect(deleteConversations(Array.from({ length: 201 }, (_, index) => ({ conversationId: `c${index}` })))).rejects.toThrow(/200/)
        expect(mocks.deleteConversation).not.toHaveBeenCalled()
    })
})

describe('listFinishedThreads', () => {
    it('reads every page older than the period and keeps the finished threads', async () => {
        mocks.listAgentSessions
            .mockResolvedValueOnce({ entries: [entry('general', 'idle', 'general'), entry('a'), entry('b', 'working'), entry('c', 'error')], before: '2026-09-01T00:00:00.000Z' })
            .mockResolvedValueOnce({ entries: [entry('c', 'error'), entry('d', 'waiting_human'), entry('e')], before: null })

        const found = await listFinishedThreads('agent-1', 'chats', {}, 7, MEMBER)

        expect(found.map(thread => thread.id)).toEqual(['a', 'c', 'e'])
        const [first, second] = mocks.listAgentSessions.mock.calls
        expect(first.slice(0, 3)).toEqual(['agent-1', MEMBER, 'chats'])
        expect(Date.now() - Date.parse(first[3])).toBeGreaterThanOrEqual(7 * 86_400_000)
        expect(second[3]).toBe('2026-09-01T00:00:00.000Z')
    })

    it('stops on a cursor that does not move', async () => {
        mocks.listAgentSessions.mockImplementation(async (_agentId: string, _actor: unknown, _filter: string, before: string) => ({ entries: [entry('a')], before }))

        await expect(listFinishedThreads('agent-1', 'chats', {}, 30)).resolves.toHaveLength(1)
        expect(mocks.listAgentSessions).toHaveBeenCalledTimes(1)
    })
})
