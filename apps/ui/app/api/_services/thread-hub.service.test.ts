import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    listAgentSessions: vi.fn(),
    listArchivedAgentSessions: vi.fn(),
    assertAgentAccess: vi.fn(),
    archiveConversation: vi.fn(),
    adoptEngineSession: vi.fn(),
    selectMaybeSingle: vi.fn(),
    resolveAgentTarget: vi.fn(),
    getSession: vi.fn(),
}))

vi.mock('./session-history.service', () => ({
    listAgentSessions: mocks.listAgentSessions,
    listArchivedAgentSessions: mocks.listArchivedAgentSessions,
    ownerFilterOf: (agent: { kind: string }, caller: { kind: string; userId?: string }) => (agent.kind === 'coworker' ? { filter: {} } : caller.kind === 'user' ? { filter: { owner_user_id: caller.userId } } : null),
}))
vi.mock('@/app/api/_auth/access', () => ({ workspaceActor: (workspaceId: number) => ({ kind: 'workspace', workspaceId }), assertAgentAccess: mocks.assertAgentAccess }))
vi.mock('./conversation.service', () => ({ archiveConversation: mocks.archiveConversation, adoptEngineSession: mocks.adoptEngineSession }))
vi.mock('./chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
vi.mock('@/lib/engine/client', () => ({ getSession: mocks.getSession }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle }))

const { dispatchThreadHubTool, showMemberConversations } = await import('./thread-hub.service')

const WORKSPACE = { kind: 'workspace', workspaceId: 7 }
const row = (overrides: Record<string, unknown> = {}) => ({ data: { id: 'row-1', kind: 'thread', source: 'dashboard', status: 'idle', archived_at: null, ...overrides } })
const archive = (args: Record<string, unknown>) => dispatchThreadHubTool('agent-lea', 7, 'archive_thread', { currentSessionId: 'now', ...args })

beforeEach(() => {
    vi.resetAllMocks()
    mocks.archiveConversation.mockResolvedValue(true)
    mocks.assertAgentAccess.mockImplementation(async (agentId: string) => ({ agent: agentId === 'foreman' ? { id: 'foreman-row', kind: 'foreman' } : { id: agentId, kind: 'coworker' } }))
})

describe('list_threads', () => {
    it('lists the threads of the caller by the session id it archives with, General left out', async () => {
        mocks.listAgentSessions.mockResolvedValue({
            entries: [
                { kind: 'general', engineSessionId: 'g', title: 'General', source: 'dashboard', status: 'idle', updatedAt: '2026-12-02' },
                { kind: 'thread', engineSessionId: 'e1', title: 'Install Notion', source: 'dashboard', status: 'idle', outcome: 'done', automationName: null, updatedAt: '2026-12-01' },
            ],
            before: null,
        })
        await expect(dispatchThreadHubTool('agent-lea', 7, 'list_threads', {})).resolves.toEqual({ threads: [{ sessionId: 'e1', title: 'Install Notion', source: 'dashboard', status: 'idle', outcome: 'done', updatedAt: '2026-12-01' }], before: null })
        expect(mocks.listAgentSessions).toHaveBeenCalledWith('agent-lea', WORKSPACE, 'all', undefined, {})
    })

    it('searches by a word, with the message that opened each thread', async () => {
        mocks.listAgentSessions.mockResolvedValue({ entries: [{ kind: 'thread', engineSessionId: 'e2', title: 'Payouts', source: 'dashboard', status: 'idle', firstMessage: `  Pull the Stripe payouts ${'x'.repeat(300)}`, updatedAt: '2026-12-01' }], before: null })
        const { threads } = (await dispatchThreadHubTool('agent-lea', 7, 'list_threads', { query: ' stripe ' })) as { threads: { firstMessage: string }[] }
        expect(mocks.listAgentSessions).toHaveBeenCalledWith('agent-lea', WORKSPACE, 'all', undefined, { query: 'stripe' })
        expect(threads[0].firstMessage).toMatch(/^Pull the Stripe payouts x+$/)
        expect(threads[0].firstMessage).toHaveLength(160)

        const plain = (await dispatchThreadHubTool('agent-lea', 7, 'list_threads', {})) as { threads: Record<string, unknown>[] }
        expect(plain.threads[0]).not.toHaveProperty('firstMessage')
    })

    it('searches the archived threads when asked, marked as such', async () => {
        mocks.listArchivedAgentSessions.mockResolvedValue({ entries: [{ kind: 'thread', engineSessionId: 'e3', title: 'Old Stripe test', source: 'dashboard', status: 'idle', archivedAt: '2026-11-02', updatedAt: '2026-11-01' }], total: 1 })
        await expect(dispatchThreadHubTool('agent-lea', 7, 'list_threads', { query: 'stripe', archived: true })).resolves.toEqual({ threads: [{ sessionId: 'e3', title: 'Old Stripe test', source: 'dashboard', status: 'idle', archived: true, updatedAt: '2026-11-01' }], archivedTotal: 1 })
        expect(mocks.listArchivedAgentSessions).toHaveBeenCalledWith('agent-lea', WORKSPACE, 'stripe')
        expect(mocks.listAgentSessions).not.toHaveBeenCalled()
    })
})

const sessionRow = (overrides: Record<string, unknown> = {}) => ({ data: { id: 'row-1', engine_session_id: 'e1', kind: 'thread', title: 'Weekly Stripe report', status: 'idle', updated_at: '2026-12-22', first_message: 'Every Monday, pull the payouts', automation_name: null, archived_at: null, ...overrides }, error: null })

describe('show_conversations', () => {
    const show = (sessionIds: unknown) => dispatchThreadHubTool('agent-lea', 7, 'show_conversations', { sessionIds })

    it('hands back the threads of its own it found, by the row a tab opens, in the order asked', async () => {
        mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, _table: string, _columns: unknown, filter: { engine_session_id: string }) =>
            filter.engine_session_id === 'e1' ? sessionRow() : sessionRow({ id: 'row-2', engine_session_id: 'e2', title: 'Old test', status: 'working', archived_at: '2026-11-02', first_message: null, automation_name: 'Daily check' })
        )
        await expect(show(['e2', 'e1', 'e2'])).resolves.toEqual({
            status: 'shown',
            conversations: [
                { id: 'row-2', title: 'Old test', updatedAt: '2026-12-22', firstMessage: null, automationName: 'Daily check', archived: true },
                { id: 'row-1', title: 'Weekly Stripe report', updatedAt: '2026-12-22', firstMessage: 'Every Monday, pull the payouts', automationName: null, archived: false },
            ],
            next: expect.stringContaining('end your answer here'),
        })
        expect(mocks.selectMaybeSingle).toHaveBeenCalledWith(expect.anything(), 'sessions', expect.anything(), { agent_id: 'agent-lea', engine_session_id: 'e1' })
    })

    it('writes the row of a thread another coworker opened, and refuses one the machine does not have', async () => {
        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce(sessionRow({ id: 'row-9' }))
        mocks.resolveAgentTarget.mockResolvedValue({ conn: { baseUrl: 'https://engine.test' }, engineAgentId: 'lea' })
        mocks.getSession.mockResolvedValueOnce({ id: 'e9', title: 'Asked by Max' })
        mocks.adoptEngineSession.mockResolvedValue('row-9')
        await expect(show(['e9'])).resolves.toMatchObject({ conversations: [{ id: 'row-9' }] })
        expect(mocks.adoptEngineSession).toHaveBeenCalledWith('agent-lea', 'e9', 'Asked by Max', WORKSPACE)

        mocks.selectMaybeSingle.mockResolvedValue({ data: null, error: null })
        mocks.getSession.mockResolvedValue(null)
        await expect(show(['nope'])).rejects.toThrow(/rerun_hub_list_threads gives them/)
    })

    it('has the threads named in words where the conversation is read without cards', async () => {
        const read = (current: Record<string, unknown> | null) => {
            mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, _table: string, columns: readonly string[]) => (columns.includes('channel') ? { data: current, error: null } : sessionRow()))
            return dispatchThreadHubTool('agent-lea', 7, 'show_conversations', { sessionIds: ['e1'], currentSessionId: 'now' }) as Promise<{ next: string }>
        }
        await expect(read({ channel: null, source: 'dashboard' })).resolves.toMatchObject({ next: expect.stringContaining('end your answer here') })
        await expect(read({ channel: null, source: 'schedule' })).resolves.toMatchObject({ next: expect.stringContaining('end your answer here') })
        for (const outside of [{ channel: 'slack:T1:C1:1.2', source: 'api' }, { channel: 'telegram:42', source: 'dashboard' }, { channel: null, source: 'api' }, { channel: null, source: 'agent' }, null]) {
            await expect(read(outside)).resolves.toMatchObject({ next: expect.stringContaining('No card is drawn') })
        }
    })

    it('never shows General, and keeps to a handful', async () => {
        mocks.selectMaybeSingle.mockResolvedValue(sessionRow({ kind: 'general' }))
        await expect(show(['g'])).rejects.toThrow(/General/)
        await expect(show([])).rejects.toThrow(/sessionIds/)
        await expect(show(['1', '2', '3', '4', '5', '6', '7'])).rejects.toThrow(/At most 6/)
    })
})

describe('show_conversations of the Chief of Staff', () => {
    const MEMBER = { kind: 'user', userId: 'u-1', workspaceId: 7 }
    const FOREMAN_THREAD = '0b9c3f1e-5f8a-4d6b-9c2e-1a2b3c4d5e6f'

    it('names the coworker whose conversation it points at, and reads its own threads with the member alone', async () => {
        mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, table: string, _columns: unknown, filter: Record<string, unknown>) => {
            if (table === 'agents') return { data: { id: 'ledger', name: 'Ledger' }, error: null }
            return filter.agent_id === 'foreman-row' ? sessionRow({ id: FOREMAN_THREAD, title: 'Plan the week' }) : sessionRow()
        })
        const out = await showMemberConversations(MEMBER as never, { conversations: [{ agentId: 'ledger', sessionId: 'e1' }, { agentId: 'foreman', sessionId: FOREMAN_THREAD }] })
        expect(out.conversations).toMatchObject([{ id: 'row-1', coworker: { agentId: 'ledger', name: 'Ledger' } }, { id: FOREMAN_THREAD, title: 'Plan the week' }])
        expect(out.conversations[1]).not.toHaveProperty('coworker')
        expect(mocks.selectMaybeSingle).toHaveBeenCalledWith(expect.anything(), 'sessions', expect.anything(), { agent_id: 'foreman-row', owner_user_id: 'u-1', id: FOREMAN_THREAD })
    })

    it('finds none of its threads without a member behind the turn, nor for an id that is no conversation', async () => {
        await expect(showMemberConversations(WORKSPACE as never, { conversations: [{ agentId: 'foreman', sessionId: FOREMAN_THREAD }] })).rejects.toThrow(/list_conversations gives them/)
        await expect(showMemberConversations(MEMBER as never, { conversations: [{ agentId: 'foreman', sessionId: 'not-a-row' }] })).rejects.toThrow(/list_conversations gives them/)
        expect(mocks.selectMaybeSingle).not.toHaveBeenCalled()
    })
})

describe('archive_thread', () => {
    it('archives a finished thread of its own', async () => {
        mocks.selectMaybeSingle.mockResolvedValue(row())
        await expect(archive({ sessionId: 'e1' })).resolves.toEqual({ sessionId: 'e1', archived: true })
        expect(mocks.archiveConversation).toHaveBeenCalledWith('row-1', WORKSPACE)
    })

    it('never archives the thread it works in, one still running, nor General', async () => {
        await expect(archive({ sessionId: 'now' })).rejects.toThrow(/working in/)
        mocks.selectMaybeSingle.mockResolvedValueOnce(row({ status: 'working' }))
        await expect(archive({ sessionId: 'e1' })).rejects.toThrow(/still running/)
        mocks.selectMaybeSingle.mockResolvedValueOnce(row({ kind: 'general' }))
        await expect(archive({ sessionId: 'g' })).rejects.toThrow(/General/)
        expect(mocks.archiveConversation).not.toHaveBeenCalled()
    })

    it('leaves the threads of scheduled tasks and triggers alone unless asked for exactly those', async () => {
        mocks.selectMaybeSingle.mockResolvedValue(row({ source: 'schedule' }))
        await expect(archive({ sessionId: 'e1' })).rejects.toThrow(/automation: true/)
        expect(mocks.archiveConversation).not.toHaveBeenCalled()
        await expect(archive({ sessionId: 'e1', automation: true })).resolves.toEqual({ sessionId: 'e1', archived: true })
    })

    it('writes the row of a thread another coworker opened before archiving it', async () => {
        mocks.selectMaybeSingle.mockResolvedValue({ data: null })
        mocks.resolveAgentTarget.mockResolvedValue({ conn: { baseUrl: 'https://engine.test' }, engineAgentId: 'lea' })
        mocks.getSession.mockResolvedValue({ id: 'e9', title: 'Asked by Max' })
        mocks.adoptEngineSession.mockResolvedValue('row-9')
        await archive({ sessionId: 'e9' })
        expect(mocks.adoptEngineSession).toHaveBeenCalledWith('agent-lea', 'e9', 'Asked by Max', WORKSPACE)
        expect(mocks.archiveConversation).toHaveBeenCalledWith('row-9', WORKSPACE)
    })
})
