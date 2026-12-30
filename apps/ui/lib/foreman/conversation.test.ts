import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ db: null as ReturnType<typeof import('@/test/supabase-fake').fakeSupabase> | null, findIdleSessions: vi.fn(), unseenConversationIds: vi.fn() }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => mocks.db?.client ?? {} }))
vi.mock('@/app/api/_services/unseen-conversations.service', () => ({ unseenConversationIds: mocks.unseenConversationIds }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/ai/generate-title', () => ({ generateSessionTitle: vi.fn() }))
vi.mock('./agent-row', () => ({ ensureForemanAgentRow: async () => 'cos-1' }))
vi.mock('@/app/api/_services/chat.service', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_services/chat.service')>()), findIdleSessions: mocks.findIdleSessions }))

const { foremanConversationOf, listForemanConversations, sweepForemanThreads } = await import('./conversation')

const row = { id: 'row-1', kind: 'thread' as const, title: 'Connect Gmail to Nora', status: 'working' as const, first_message: 'Connect Gmail to Nora', engine_session_id: 'engine-1', created_at: '2026-11-13T09:00:00.000Z', updated_at: '2026-11-13T10:00:00.000Z', archived_at: null, limit_resumes_at: null }

describe('foremanConversationOf', () => {
    it('reads a thread the way a coworker conversation reads, placed by when it opened', () => {
        expect(foremanConversationOf({ ...row, title: 'Gmail for Nora' })).toMatchObject({ id: 'row-1', agentId: 'foreman', title: 'Gmail for Nora', status: 'working', kind: 'thread', createdAt: '2026-11-13T09:00:00.000Z', firstMessage: 'Connect Gmail to Nora', engineSessionId: 'engine-1' })
    })

    it('always calls General by its name, whatever its row was titled before it became General', () => {
        expect(foremanConversationOf({ ...row, kind: 'general', title: 'Weekly revenue report', first_message: null }).title).toBe('General')
    })
})

// RER-1957: every read of the web's list paid for the unseen runs of the workspace, which it never shows.
describe('listForemanConversations', () => {
    const ctx = { workspace: { id: 7 }, userId: 'u1' } as unknown as Parameters<typeof listForemanConversations>[0]

    beforeEach(() => {
        mocks.db = fakeSupabase(tableResolver({ sessions: [{ ...row, agent_id: 'cos-1', owner_user_id: 'u1', archived_at: null }] }))
        mocks.unseenConversationIds.mockReset().mockResolvedValue(new Set(['row-1']))
    })

    it('leaves the unseen runs alone for the web and the dock, a page or the whole list', async () => {
        for (const page of [undefined, { limit: 20 }]) {
            const [conversation] = await listForemanConversations(ctx, page)
            expect(conversation).toMatchObject({ id: 'row-1' })
            expect(conversation).not.toHaveProperty('unseen')
        }
        expect(mocks.unseenConversationIds).not.toHaveBeenCalled()
    })

    it('says which ones are unseen to the app, which asks for it', async () => {
        expect(await listForemanConversations(ctx, { withUnseen: true })).toEqual([expect.objectContaining({ id: 'row-1', unseen: true })])
        expect(mocks.unseenConversationIds).toHaveBeenCalledExactlyOnceWith(ctx, 'foreman')
    })

    it('says nothing of it when the unseen runs could not be read', async () => {
        mocks.unseenConversationIds.mockResolvedValue(null)
        expect((await listForemanConversations(ctx, { withUnseen: true }))[0]).not.toHaveProperty('unseen')
    })
})

// RER-1169: a thread the hub mirrored once its run was over, or whose end never reached it, kept the
// Chief of Staff "Working" for weeks.
describe('sweepForemanThreads', () => {
    const ctx = { workspace: { id: 7 }, userId: 'u1', role: 'member', boxScope: 'all', organizationStaff: false } as unknown as Parameters<typeof sweepForemanThreads>[0]
    const anHourAgo = () => new Date(Date.now() - 60 * 60_000).toISOString()

    function database(working: { id: string; agent_id: string }[]) {
        return fakeSupabase((table, calls) => {
            if (table !== 'sessions' || calls.some(call => call.method === 'update')) return undefined
            const columns = String(calls.find(call => call.method === 'select')?.args[0] ?? '')
            if (columns === 'id,agent_id') return { data: working }
            if (columns === 'id,updated_at') return { data: working.map(session => ({ id: session.id, updated_at: anHourAgo() })) }
            return undefined
        })
    }

    beforeEach(() => {
        mocks.findIdleSessions.mockReset()
    })

    it("puts back to idle the caller's threads the engine no longer runs, and only those", async () => {
        mocks.db = database([
            { id: 'stuck', agent_id: 'cos-1' },
            { id: 'running', agent_id: 'cos-1' },
        ])
        mocks.findIdleSessions.mockResolvedValue(['stuck'])

        await sweepForemanThreads(ctx)

        const read = mocks.db.chainsOn('sessions')[0]
        expect(read.filter(call => call.method !== 'from' && call.method !== 'select').map(call => [call.method, ...call.args])).toEqual(expect.arrayContaining([['eq', 'agent_id', 'cos-1'], ['eq', 'owner_user_id', 'u1'], ['eq', 'status', 'working'], ['is', 'archived_at', null]]))
        expect(mocks.findIdleSessions).toHaveBeenCalledWith(['stuck', 'running'], expect.objectContaining({ kind: 'user', userId: 'u1', workspaceId: 7 }))
        expect(mocks.db.writes('sessions')).toEqual([{ method: 'update', payload: { status: 'idle' }, filters: [{ table: 'sessions', method: 'in', args: ['id', ['stuck']] }] }])
    })

    it('asks the engine nothing when no thread of the caller is working', async () => {
        mocks.db = database([])
        await sweepForemanThreads(ctx)
        expect(mocks.findIdleSessions).not.toHaveBeenCalled()
        expect(mocks.db.writes('sessions')).toEqual([])
    })

    it('never throws, whatever the engine answers', async () => {
        mocks.db = database([{ id: 'stuck', agent_id: 'cos-1' }])
        mocks.findIdleSessions.mockRejectedValue(new Error('engine down'))
        await expect(sweepForemanThreads(ctx)).resolves.toBeUndefined()
        expect(mocks.db.writes('sessions')).toEqual([])
    })
})
