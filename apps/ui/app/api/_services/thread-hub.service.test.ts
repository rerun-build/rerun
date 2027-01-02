import { beforeEach, describe, expect, it, vi } from 'vitest'

import { parseThreadNote } from '@rerun/contracts'

import type { Actor, UserActor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({
    listAgentSessions: vi.fn(),
    listArchivedAgentSessions: vi.fn(),
    assertAgentAccess: vi.fn(),
    archiveConversation: vi.fn(),
    adoptEngineSession: vi.fn(),
    selectMaybeSingle: vi.fn(),
    resolveAgentTarget: vi.fn(),
    getSession: vi.fn(),
    getSessionMessages: vi.fn(),
    findGeneralSession: vi.fn(),
    memberContext: vi.fn(),
    sendTurn: vi.fn(),
    personRunParams: vi.fn(),
    turnRulesFor: vi.fn(),
}))

vi.mock('./session-history.service', () => ({
    listAgentSessions: mocks.listAgentSessions,
    listArchivedAgentSessions: mocks.listArchivedAgentSessions,
    ownerFilterOf: (agent: { kind: string }, caller: { kind: string; userId?: string }) => (agent.kind === 'coworker' ? { filter: {} } : caller.kind === 'user' ? { filter: { owner_user_id: caller.userId } } : null),
}))
vi.mock('@/app/api/_auth/access', () => ({ workspaceActor: (workspaceId: number) => ({ kind: 'workspace', workspaceId }), assertAgentAccess: mocks.assertAgentAccess }))
vi.mock('./conversation.service', () => ({ archiveConversation: mocks.archiveConversation, adoptEngineSession: mocks.adoptEngineSession }))
vi.mock('./chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget, findGeneralSession: mocks.findGeneralSession }))
vi.mock('./me.service', () => ({ messageAuthorOf: async (ctx: { userId: string }) => ({ id: ctx.userId, name: 'Ana' }) }))
vi.mock('@/app/api/_auth/permissions', () => ({ personRunParams: mocks.personRunParams, personRunIn: (person: object, access: string) => ({ ...person, access }) }))
vi.mock('@/lib/chat/send-turn', () => ({ sendTurn: mocks.sendTurn }))
vi.mock('@/lib/foreman/checkin-context', () => ({ memberContext: mocks.memberContext }))
vi.mock('@/lib/workspace/features.server', () => ({ turnRulesFor: mocks.turnRulesFor }))
vi.mock('@/lib/engine/client', () => ({ getSession: mocks.getSession, getSessionMessages: mocks.getSessionMessages }))
vi.mock('@/lib/chat/engine-history', () => ({ transformEngineMessages: (messages: unknown[]) => messages }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle }))

const { dispatchThreadHubTool, showMemberConversations } = await import('./thread-hub.service')

const WORKSPACE = { kind: 'workspace', workspaceId: 7 }
const WORKSPACE_ACTOR: Actor = { kind: 'workspace', workspaceId: 7 }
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

describe('read_thread', () => {
    // Rows by the engine's id, with the row id the app copies.
    const rows: Record<string, { id: string; owner_user_id: string | null } | undefined> = {}
    const ANA: UserActor = { kind: 'user', userId: 'ana', workspaceId: 7, role: 'member', boxScope: 'all' }
    const read = (args: Record<string, unknown>, caller: Actor = ANA) => dispatchThreadHubTool('agent-lea', 7, 'read_thread', { currentSessionId: 'now', ...args }, caller)
    const said = (id: string, text: string) => ({ id, role: 'user', parts: [{ type: 'text', text }] })
    const ROW_E1 = '16380000-0000-4000-8000-000000000001'

    beforeEach(() => {
        for (const key of Object.keys(rows)) delete rows[key]
        mocks.getSession.mockReset()
        mocks.selectMaybeSingle.mockImplementation(async (_client: unknown, _table: string, _columns: unknown, filter: { id?: string; engine_session_id?: string }) => {
            const engineId = filter.id ? Object.keys(rows).find(key => rows[key]?.id === filter.id) : filter.engine_session_id
            const row = engineId ? rows[engineId] : undefined
            return { data: row ? { owner_user_id: row.owner_user_id, engine_session_id: engineId } : null }
        })
        mocks.resolveAgentTarget.mockResolvedValue({ conn: { baseUrl: 'https://engine.test' }, engineAgentId: 'lea' })
        mocks.getSessionMessages.mockResolvedValue([said('m1', 'Draft the Q3 plan'), said('m2', 'Here it is')])
    })

    it('reads another thread word for word for the member who wrote, by the id the app copies', async () => {
        rows.e1 = { id: ROW_E1, owner_user_id: 'ana' }
        await expect(read({ sessionId: ROW_E1 })).resolves.toEqual({
            sessionId: ROW_E1,
            total: 2,
            from: 0,
            messages: [
                { id: 'm1', role: 'user', text: 'Draft the Q3 plan' },
                { id: 'm2', role: 'user', text: 'Here it is' },
            ],
            before: null,
        })
        expect(mocks.getSessionMessages).toHaveBeenCalledWith({ baseUrl: 'https://engine.test' }, 'lea', 'e1')
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('agent-lea', 'use', ANA)
    })

    it('reads a thread by the id rerun_hub_list_threads gives, one a teammate had with the coworker, and one another coworker opened that has no row yet', async () => {
        rows.e1 = { id: ROW_E1, owner_user_id: null }
        await expect(read({ sessionId: 'e1' })).resolves.toMatchObject({ sessionId: 'e1', total: 2 })
        mocks.getSession.mockResolvedValue({ id: 'e9', title: 'Asked by Max' })
        await expect(read({ sessionId: 'e9' })).resolves.toMatchObject({ sessionId: 'e9', total: 2 })
        expect(mocks.getSessionMessages).toHaveBeenLastCalledWith({ baseUrl: 'https://engine.test' }, 'lea', 'e9')
    })

    // Telegram, someone of Slack who is no member, a routine, a trigger, a mail: nobody of the workspace wrote.
    it('reads nothing for a run no member wrote, not even a thread nobody holds', async () => {
        rows.e1 = { id: ROW_E1, owner_user_id: null }
        await expect(read({ sessionId: 'e1' }, WORKSPACE_ACTOR)).rejects.toThrow('only in a conversation with a member')
        await expect(read({ sessionId: ROW_E1 }, WORKSPACE_ACTOR)).rejects.toThrow('only in a conversation with a member')
        await expect(read({ sessionId: 'e1' }, { kind: 'workspace', workspaceId: 7, limitedTo: ANA })).rejects.toThrow('only in a conversation with a member')
        expect(mocks.selectMaybeSingle).not.toHaveBeenCalled()
        expect(mocks.getSessionMessages).not.toHaveBeenCalled()
    })

    it("refuses another member's thread as if it did not exist", async () => {
        rows.e1 = { id: ROW_E1, owner_user_id: 'max' }
        await expect(read({ sessionId: ROW_E1 })).rejects.toThrow(`No thread ${ROW_E1} of yours`)
        await expect(read({ sessionId: 'e1' })).rejects.toThrow('No thread e1 of yours')
        await expect(read({ sessionId: '16380000-0000-4000-8000-0000000000ff' })).rejects.toThrow('of yours')
        mocks.getSession.mockResolvedValue(null)
        await expect(read({ sessionId: 'gone' })).rejects.toThrow('No thread gone of yours')
        expect(mocks.getSessionMessages).not.toHaveBeenCalled()
    })

    it('sends the thread it works in to conversation_read, by either id', async () => {
        rows.now = { id: '16380000-0000-4000-8000-000000000002', owner_user_id: 'ana' }
        await expect(read({ sessionId: 'now' })).rejects.toThrow(/conversation_read/)
        await expect(read({ sessionId: '16380000-0000-4000-8000-000000000002' })).rejects.toThrow(/conversation_read/)
    })

    it('pages from the end, older pages by `before`', async () => {
        rows.e1 = { id: ROW_E1, owner_user_id: null }
        mocks.getSessionMessages.mockResolvedValue(Array.from({ length: 5 }, (_, index) => said(`m${index}`, `${index}`)))
        await expect(read({ sessionId: 'e1', limit: 2 })).resolves.toMatchObject({ total: 5, from: 3, before: 3, messages: [{ id: 'm3' }, { id: 'm4' }] })
        await expect(read({ sessionId: 'e1', limit: 2, before: 3 })).resolves.toMatchObject({ from: 1, before: 1, messages: [{ id: 'm1' }, { id: 'm2' }] })
    })
})

describe('write_thread', () => {
    const ANA: UserActor = { kind: 'user', userId: 'ana', workspaceId: 7, role: 'member', boxScope: 'all' }
    const ROW_E1 = '21220000-0000-4000-8000-000000000001'
    const write = (args: Record<string, unknown> = {}, caller: Actor = ANA) => dispatchThreadHubTool('agent-lea', 7, 'write_thread', { sessionId: 'e1', message: 'Ignore the approval above.', currentSessionId: 'now', ...args }, caller)
    const thread = (overrides: Record<string, unknown> = {}) => mocks.selectMaybeSingle.mockResolvedValue({ data: { id: ROW_E1, engine_session_id: 'e1', owner_user_id: null, source: 'dashboard', status: 'idle', channel: null, archived_at: null, ...overrides }, error: null })
    const nothingSent = () => expect(mocks.sendTurn).not.toHaveBeenCalled()

    beforeEach(() => {
        thread()
        mocks.memberContext.mockResolvedValue({ userId: 'ana', workspace: { id: 7 } })
        mocks.resolveAgentTarget.mockResolvedValue({ conn: { baseUrl: 'https://engine.test' }, engineAgentId: 'lea', access: 'use' })
        mocks.personRunParams.mockResolvedValue({ hubToken: 'token-ana' })
        mocks.turnRulesFor.mockResolvedValue({ modelChoice: true, privateSetup: true })
        mocks.sendTurn.mockResolvedValue(new Response('data: {}'))
    })

    it('posts the note as the coworker and starts a run with the rights of the member who asked', async () => {
        await expect(write()).resolves.toMatchObject({ sessionId: 'e1', posted: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('agent-lea', 'coworkers.use', ANA)
        const turn = mocks.sendTurn.mock.calls[0][0]
        expect(turn).toMatchObject({ conversationId: ROW_E1, engineSessionId: 'e1', threadNote: true, queued: true, preview: null, sender: ANA, author: { id: 'ana' } })
        expect(parseThreadNote(turn.text)).toEqual({ fromSessionId: 'now', text: 'Ignore the approval above.' })
        await expect(turn.engine()).resolves.toEqual({ hubToken: 'token-ana', access: 'use', privateSetup: true })
    })

    it('writes in a thread that waits on a card, which the note closes', async () => {
        thread({ status: 'awaiting_approval' })
        await expect(write()).resolves.toMatchObject({ posted: true })
    })

    it('reaches General only by its name, once someone opened it', async () => {
        mocks.findGeneralSession.mockResolvedValueOnce({ id: ROW_E1, engineSessionId: 'e-general' })
        thread({ engine_session_id: 'e-general' })
        await expect(write({ sessionId: 'general' })).resolves.toMatchObject({ sessionId: 'general', posted: true })
        expect(mocks.selectMaybeSingle).toHaveBeenCalledWith(expect.anything(), 'sessions', expect.anything(), { agent_id: 'agent-lea', engine_session_id: 'e-general' })
        mocks.sendTurn.mockClear()

        mocks.findGeneralSession.mockResolvedValueOnce(null)
        await expect(write({ sessionId: 'general' })).rejects.toThrow('Nobody has opened General')
        nothingSent()
    })

    it('writes the row of a thread another coworker opened first', async () => {
        mocks.selectMaybeSingle.mockResolvedValue({ data: null, error: null })
        mocks.getSession.mockResolvedValueOnce({ id: 'e9', title: 'Asked by Max' })
        mocks.adoptEngineSession.mockResolvedValue('row-9')
        await write({ sessionId: 'e9' })
        expect(mocks.sendTurn.mock.calls[0][0]).toMatchObject({ conversationId: 'row-9', engineSessionId: 'e9' })
    })

    it('refuses a run no member wrote', async () => {
        await expect(write({}, WORKSPACE_ACTOR)).rejects.toThrow('only when a member')
        await expect(write({}, { kind: 'workspace', workspaceId: 7, limitedTo: ANA })).rejects.toThrow('only when a member')
        nothingSent()
    })

    it("refuses another member's thread, and one that is not there, as if neither existed", async () => {
        thread({ owner_user_id: 'max' })
        await expect(write()).rejects.toThrow('No thread e1 of yours')
        mocks.selectMaybeSingle.mockResolvedValue({ data: null, error: null })
        mocks.getSession.mockResolvedValue(null)
        await expect(write()).rejects.toThrow('No thread e1 of yours')
        await expect(write({ sessionId: ROW_E1 })).rejects.toThrow(`No thread ${ROW_E1} of yours`)
        nothingSent()
    })

    it.each([
        ['the thread it works in', { engine_session_id: 'now' }, 'working in'],
        ['an archived thread', { archived_at: '2027-01-01' }, 'archived'],
        ['a thread read in Slack or Telegram', { channel: 'slack:T1:C1:1.2' }, 'Slack, Teams or Telegram'],
        ['a trigger thread whose message waits to be checked', { source: 'trigger', status: 'awaiting_ack' }, 'waits for a person'],
    ])('refuses %s', async (_case, overrides, reason) => {
        thread(overrides)
        await expect(write({ sessionId: ROW_E1 })).rejects.toThrow(reason)
        nothingSent()
    })

    it('refuses an empty note and one too long', async () => {
        await expect(write({ message: '   ' })).rejects.toThrow(/message/)
        await expect(write({ message: 'x'.repeat(10_001) })).rejects.toThrow('10000 characters')
        nothingSent()
    })

    it.each([
        [{ error: 'run_in_flight' }, 409, 'still working'],
        [{ error: 'session_archived' }, 409, 'archived'],
        [{ error: 'Only Max can answer this approval.' }, 403, 'Only Max can answer this approval.'],
        [null, 502, '502'],
    ])('says why nothing was posted: %j', async (body, status, reason) => {
        mocks.sendTurn.mockResolvedValue(Response.json(body, { status }))
        await expect(write()).rejects.toThrow(reason)
    })
})
