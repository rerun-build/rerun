// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { adminActor, reached, session } from './conversation.harness'
import { MESSAGE_PAGE_TURNS } from '@rerun/contracts'
import { assertAgentAccess, assertSessionInWorkspace, visibleSpaceIds, type Actor } from '@/app/api/_auth/access'
import { AuthorizationError, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { createSessionRow, getSessionEngineContext, lastRunError, listSessionRuns, readUsageSeed, resolveAgentTarget, updateSessionStatus } from '@/app/api/_services/chat.service'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { cancelRun, deleteSession, getSession, getSessionMessagePage, getSessionMessages, listRuns, listSessions, listSkillProposals, setSessionArchived, supportsSessionArchive } from '@/lib/engine/client'
import { approvalsAddressedToOthers } from '@/app/api/_services/approver.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { adoptEngineSession, cancelSessionRuns, deleteConversation, generalMessageCount, finalizeSession, listPendingCards, markSessionsHandled, readSessionPage, readSessionSnapshot, readSessionTail, renameSession, resetGeneral, searchWorkspaceConversations } from './conversation.service'
import { EMPTY_SESSION_SNAPSHOT } from '@/lib/chat/session-snapshot'

const ctx = { userId: 'admin', role: 'admin', boxScope: 'all', supabase: {}, workspace: { id: 7 } } as unknown as WorkspaceContext
const memberCtx = { ...ctx, userId: 'member', role: 'member' } as WorkspaceContext

describe('listPendingCards', () => {
    beforeEach(() => vi.clearAllMocks())

    const memberActor: Actor = { kind: 'user', userId: 'member', workspaceId: 7, role: 'member', boxScope: 'assigned' }
    const conn = { baseUrl: 'https://engine.test', apiKey: null }
    const question = { role: 'assistant', parts: [{ type: 'text', text: 'Which tone?' }, { type: 'tool-ask_user', toolCallId: 'call-q', state: 'input-available', input: { questions: [{ question: 'Which tone?', options: ['Formal', 'Casual'] }] } }] }

    it("reads the cards of the coworkers the member reaches, each with what it asks, as that member", async () => {
        vi.mocked(createServiceRoleClient).mockReturnValue({} as never)
        vi.mocked(visibleSpaceIds).mockResolvedValueOnce(new Set(['open']))
        vi.mocked(selectMany)
            .mockResolvedValueOnce({ data: [{ id: 'a', name: 'Writer', space_id: 'open' }, { id: 'hidden', name: 'Hidden', space_id: 'closed' }], error: null } as never)
            .mockResolvedValueOnce({ data: [{ id: 's1', agent_id: 'a', title: 'Newsletter', status: 'awaiting_question', updated_at: '2026-11-20T10:00:00Z' }], error: null } as never)
        vi.mocked(getSessionEngineContext).mockResolvedValue({ agentId: 'a', conn, engineAgentId: 'engine-a', engineSessionId: 'engine-s1' })
        vi.mocked(getSessionMessagePage).mockResolvedValue({ messages: [], olderCursor: null })
        vi.mocked(transformEngineMessages).mockReturnValue([question] as never)
        vi.mocked(listSkillProposals).mockResolvedValue([])

        const cards = await listPendingCards(memberActor)

        expect(vi.mocked(selectMany).mock.calls[1][3]).toEqual({ agent_id: ['a'], status: ['awaiting_question', 'awaiting_approval', 'awaiting_connector'], archived_at: { isNull: true } })
        expect(getSessionEngineContext).toHaveBeenCalledWith('s1', memberActor)
        expect(getSessionMessagePage).toHaveBeenCalledWith(conn, 'engine-a', 'engine-s1', { turns: 1 })
        expect(cards).toEqual([{ sessionId: 's1', agentId: 'a', agentName: 'Writer', title: 'Newsletter', status: 'awaiting_question', updatedAt: '2026-11-20T10:00:00Z', peek: expect.objectContaining({ pending: expect.objectContaining({ kind: 'question', toolCallId: 'call-q' }), ask: 'Which tone?' }) }])
    })

    it('leaves out a card it could not read rather than failing the whole list', async () => {
        vi.mocked(createServiceRoleClient).mockReturnValue({} as never)
        vi.mocked(selectMany)
            .mockResolvedValueOnce({ data: [{ id: 'a', name: 'Writer', space_id: null }], error: null } as never)
            .mockResolvedValueOnce({ data: [{ id: 's1', agent_id: 'a', title: 'Gone', status: 'awaiting_approval', updated_at: '2026-11-20T10:00:00Z' }], error: null } as never)
        vi.mocked(getSessionEngineContext).mockRejectedValue(new Error('engine away'))

        expect(await listPendingCards(adminActor)).toEqual([])
    })

    it('leaves out a card whose machine did not answer, never shows it as asking nothing', async () => {
        vi.mocked(createServiceRoleClient).mockReturnValue({} as never)
        vi.mocked(selectMany)
            .mockResolvedValueOnce({ data: [{ id: 'a', name: 'Writer', space_id: null }], error: null } as never)
            .mockResolvedValueOnce({ data: [{ id: 's1', agent_id: 'a', title: 'Asleep', status: 'awaiting_question', updated_at: '2026-11-20T10:00:00Z' }], error: null } as never)
        vi.mocked(getSessionEngineContext).mockResolvedValue({ agentId: 'a', conn, engineAgentId: 'engine-a', engineSessionId: 'engine-s1' })
        vi.mocked(getSessionMessagePage).mockRejectedValue(new Error('fetch failed'))
        vi.mocked(listSkillProposals).mockResolvedValue([])

        expect(await listPendingCards(adminActor)).toEqual([])
    })
})

describe('finalizeSession', () => {
    beforeEach(() => vi.clearAllMocks())

    // RER-78: a stream reconnection that settles after the run ended on a question card used to write
    // `idle` over the `awaiting_question` the hub had just written, and the card vanished.
    it.each(['idle', 'error'] as const)('a settled reconnection only moves a session still working, to %s', async status => {
        const db = fakeSupabase()
        withServiceRole(db)

        await finalizeSession('s1', status, { onlyWhileWorking: true })

        expect(updateSessionStatus).not.toHaveBeenCalled()
        const [write] = db.writes('sessions')
        expect(write.payload).toEqual({ status })
        expect(write.filters.map(call => call.args)).toEqual([
            ['id', 's1'],
            ['status', 'working'],
        ])
    })

    it('a stop or a closed card still ends the conversation whatever its status', async () => {
        const db = fakeSupabase()
        withServiceRole(db)

        await finalizeSession('s1', 'idle')

        expect(updateSessionStatus).toHaveBeenCalledWith('s1', 'idle')
        expect(db.writes('sessions')).toEqual([])
    })
})

describe('markSessionsHandled', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: null, error: null } as never)
    })

    it('only clears conversations of the workspace agents, even when a foreign session id is passed', async () => {
        const db = fakeSupabase()
        withServiceRole(db)
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a' }, { id: 'b' }], error: null } as never)

        await markSessionsHandled(ctx, ['own-session', 'foreign-session'])

        expect(vi.mocked(selectMany).mock.calls[0][3]).toEqual({ workspace_id: 7, kind: 'coworker' })
        const [write] = db.writes('sessions')
        expect(write.payload).toEqual({ status: 'idle' })
        expect(write.filters.map(call => call.args)).toEqual([
            ['agent_id', ['a', 'b']],
            ['status', expect.arrayContaining(['awaiting_question', 'awaiting_approval', 'awaiting_connector'])],
            ['id', ['own-session', 'foreign-session']],
            ['id'],
        ])
    })

    it('clears every waiting conversation of the workspace on all, without an id filter', async () => {
        const db = fakeSupabase()
        withServiceRole(db)
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a' }], error: null } as never)

        await markSessionsHandled(ctx, 'all')

        expect(db.writes('sessions')[0].filters.filter(call => call.method !== 'select').map(call => call.args[0])).toEqual(['agent_id', 'status'])
    })

    it("never clears a conversation of a coworker outside the member's Boxes, even on all", async () => {
        const db = fakeSupabase()
        withServiceRole(db)
        vi.mocked(visibleSpaceIds).mockResolvedValueOnce(new Set(['open']))
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a', space_id: 'open' }, { id: 'hidden', space_id: 'closed' }], error: null } as never)

        await markSessionsHandled(memberCtx, 'all')

        expect(db.writes('sessions')[0].filters[0].args).toEqual(['agent_id', ['a']])
    })

    it("leaves an approval waiting on another member in their « Needs you »", async () => {
        const db = fakeSupabase()
        withServiceRole(db)
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a' }], error: null } as never)
        vi.mocked(approvalsAddressedToOthers).mockResolvedValueOnce(['waits-on-can'])

        await markSessionsHandled(ctx, 'all')

        expect(approvalsAddressedToOthers).toHaveBeenCalledWith(expect.anything(), ['a'], 'all', 'admin')
        expect(db.writes('sessions')[0].filters.map(call => [call.method, ...call.args])).toContainEqual(['not', 'id', 'in', '(waits-on-can)'])
    })

    it('writes nothing when the workspace has no agent', async () => {
        const db = fakeSupabase()
        withServiceRole(db)
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [], error: null } as never)

        await markSessionsHandled(ctx, ['foreign-session'])

        expect(db.writes('sessions')).toHaveLength(0)
    })

    it("clears the caller's own conversations with the Chief of Staff, never another member's", async () => {
        const db = fakeSupabase(() => ({ data: [] }))
        withServiceRole(db)
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [], error: null } as never)
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: { id: 'cos' }, error: null } as never)

        await markSessionsHandled(ctx, 'all')

        const [write] = db.writes('sessions')
        expect(write.filters.filter(call => call.method !== 'select').map(call => call.args)).toEqual([
            ['agent_id', ['cos']],
            ['status', expect.arrayContaining(['awaiting_question'])],
            ['owner_user_id', ctx.userId],
        ])
    })
})

describe('renameSession', () => {
    beforeEach(() => vi.clearAllMocks())

    function sessions(renamed: { id: string }[] = [{ id: 'session-1' }]) {
        const db = fakeSupabase(() => ({ data: renamed }))
        withServiceRole(db)
        vi.mocked(assertSessionInWorkspace).mockResolvedValue({ id: 'session-1', agent_id: 'a', engine_session_id: 'engine-1', engine_agent_id: 'engine-agent', updated_at: '2026-11-19T08:00:00Z', owner_user_id: null, archived_at: null })
        return db
    }

    it('writes the name without the spaces around it, on a thread only', async () => {
        const db = sessions()

        expect(await renameSession('session-1', '  Pipeline, week 46  ')).toBe(true)

        const [write] = db.writes('sessions')
        expect(write.payload).toEqual({ title: 'Pipeline, week 46' })
        expect(write.filters.map(call => call.args)).toEqual([['id', 'session-1'], ['kind', 'thread'], ['id']])
    })

    it('cuts a name longer than a title can be', async () => {
        const db = sessions()

        await renameSession('session-1', 'x'.repeat(200))

        expect(db.writes('sessions')[0].payload).toEqual({ title: 'x'.repeat(80) })
    })

    it('refuses a blank name before reading anything', async () => {
        const db = sessions()

        expect(await renameSession('session-1', '   ')).toBe(false)

        expect(assertSessionInWorkspace).not.toHaveBeenCalled()
        expect(db.writes('sessions')).toEqual([])
    })

    it('says no when the row is General, which the write leaves untouched', async () => {
        sessions([])

        expect(await renameSession('session-1', 'Mine')).toBe(false)
    })

    it('throws when the write fails, rather than answering as General would', async () => {
        sessions()
        withServiceRole(fakeSupabase(() => ({ data: null, error: { message: 'connection lost' } })))

        await expect(renameSession('session-1', 'Mine')).rejects.toThrow('connection lost')
    })

    it('writes nothing on a conversation the caller does not reach', async () => {
        const db = sessions()
        vi.mocked(assertSessionInWorkspace).mockRejectedValue(new AuthorizationError('sessionNotFound'))

        await expect(renameSession('foreign-session', 'Mine')).rejects.toBeInstanceOf(AuthorizationError)

        expect(db.writes('sessions')).toEqual([])
    })
})

describe('resetGeneral', () => {
    const conn = { baseUrl: 'http://engine', apiKey: 'key' }

    // `matched`: whether the update finds a General under that id.
    function conversation({ matched = true, ownerUserId = null as string | null, archivable = true } = {}) {
        vi.mocked(assertSessionInWorkspace).mockResolvedValue({ id: 'general-1', agent_id: 'agent-1', engine_session_id: 'engine-general', engine_agent_id: 'engine-agent', updated_at: '2026-12-04T08:00:00Z', owner_user_id: ownerUserId, archived_at: null })
        vi.mocked(getSessionEngineContext).mockResolvedValue({ agentId: 'agent-1', conn, engineAgentId: 'engine-agent', engineSessionId: 'engine-general' } as never)
        vi.mocked(supportsSessionArchive).mockResolvedValue(archivable)
        vi.mocked(selectMany).mockResolvedValue({ data: [], error: null } as never)
        vi.mocked(listRuns).mockResolvedValue([])
        const db = fakeSupabase((table, calls) => (table === 'sessions' && calls.some(call => call.method === 'update') ? { data: matched ? [{ id: 'general-1' }] : [] } : undefined))
        withServiceRole(db)
        return db
    }

    beforeEach(() => vi.clearAllMocks())

    it('turns the shared General into an archived thread, for every member, and archives it on the machine', async () => {
        const db = conversation()

        expect(await resetGeneral('general-1', adminActor)).toBe(true)

        const [write] = db.writes('sessions')
        expect(write).toMatchObject({ method: 'update', payload: { kind: 'thread', status: 'idle', title: expect.stringMatching(/^General, \w{3} \d{1,2}$/), archived_at: expect.any(String), general_reset_at: expect.any(String) } })
        expect(write.filters).toContainEqual({ table: 'sessions', method: 'eq', args: ['kind', 'general'] })
        expect(setSessionArchived).toHaveBeenCalledWith(conn, 'engine-agent', 'engine-general', true)
        expect(deleteSession).not.toHaveBeenCalled()
        expect(db.writes('open_chats').map(w => w.method)).toEqual(['delete'])
        expect(db.writes('foreman_conversations').map(w => w.method)).toEqual(['delete'])
    })

    it("resets the Chief of Staff's General of the caller", async () => {
        const db = conversation({ ownerUserId: 'admin' })

        expect(await resetGeneral('general-1', adminActor)).toBe(true)

        expect(db.writes('sessions').map(w => w.method)).toEqual(['update'])
    })

    it('stops its runs on a machine that predates archiving, and still resets it', async () => {
        const db = conversation({ archivable: false })

        expect(await resetGeneral('general-1', adminActor)).toBe(true)

        expect(setSessionArchived).not.toHaveBeenCalled()
        expect(db.writes('sessions').map(w => w.method)).toContain('update')
    })

    it('leaves a thread alone', async () => {
        const db = conversation({ matched: false })

        expect(await resetGeneral('general-1', adminActor)).toBe(false)

        expect(setSessionArchived).not.toHaveBeenCalled()
        expect(db.writes('open_chats')).toEqual([])
    })

    it('reaches nothing of another member', async () => {
        const db = conversation()
        vi.mocked(assertSessionInWorkspace).mockRejectedValue(new AuthorizationError('sessionNotFound'))

        await expect(resetGeneral('general-1', adminActor)).rejects.toBeInstanceOf(AuthorizationError)

        expect(db.writes('sessions')).toEqual([])
    })

    it('leaves deleteConversation refusing General', async () => {
        const db = conversation()
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: { kind: 'general' }, error: null } as never)

        expect(await deleteConversation('general-1', adminActor)).toBe(false)

        expect(db.writes('sessions')).toEqual([])
    })
})

describe('generalMessageCount', () => {
    const conn = { baseUrl: 'http://engine', apiKey: 'key' }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(assertSessionInWorkspace).mockResolvedValue({ id: 'general-1' } as never)
        vi.mocked(getSessionEngineContext).mockResolvedValue({ agentId: 'agent-1', conn, engineAgentId: 'engine-agent', engineSessionId: 'engine-general' } as never)
    })

    it('reads the count the machine keeps', async () => {
        vi.mocked(getSession).mockResolvedValue({ id: 'engine-general', messageCount: 342 } as never)
        expect(await generalMessageCount('general-1', adminActor)).toBe(342)
    })

    it('is unknown on a machine that predates counting, or that does not answer', async () => {
        vi.mocked(getSession).mockResolvedValue({ id: 'engine-general' } as never)
        expect(await generalMessageCount('general-1', adminActor)).toBeNull()
        vi.mocked(getSession).mockRejectedValue(new Error('down'))
        expect(await generalMessageCount('general-1', adminActor)).toBeNull()
    })

    it('is zero before anything was said', async () => {
        vi.mocked(getSessionEngineContext).mockResolvedValue({ agentId: 'agent-1', conn, engineAgentId: 'engine-agent', engineSessionId: null } as never)
        expect(await generalMessageCount('general-1', adminActor)).toBe(0)
    })
})

describe('cancelSessionRuns', () => {
    beforeEach(() => vi.clearAllMocks())

    const conn = { url: 'http://box', key: 'k' }

    it('cancels every running run of the conversation, and only those', async () => {
        vi.mocked(getSessionEngineContext).mockResolvedValue({ conn, engineAgentId: 'engine-agent', engineSessionId: 'es-1' } as never)
        vi.mocked(listRuns).mockResolvedValue([
            { id: 'r1', sessionId: 'es-1', status: 'running' },
            { id: 'r2', sessionId: 'es-1', status: 'completed' },
            { id: 'r3', sessionId: 'es-2', status: 'running' },
            { id: 'r4', sessionId: 'es-1', status: 'running' },
        ] as never)
        vi.mocked(cancelRun).mockResolvedValue(undefined as never)

        await cancelSessionRuns('session-1')

        expect(vi.mocked(cancelRun).mock.calls.map(call => call[2])).toEqual(['r1', 'r4'])
    })

    it('keeps going when one cancellation fails', async () => {
        vi.mocked(getSessionEngineContext).mockResolvedValue({ conn, engineAgentId: 'engine-agent', engineSessionId: 'es-1' } as never)
        vi.mocked(listRuns).mockResolvedValue([
            { id: 'r1', sessionId: 'es-1', status: 'running' },
            { id: 'r2', sessionId: 'es-1', status: 'running' },
        ] as never)
        vi.mocked(cancelRun).mockRejectedValueOnce(new Error('box down')).mockResolvedValueOnce(undefined as never)

        await expect(cancelSessionRuns('session-1')).resolves.toBeUndefined()
        expect(cancelRun).toHaveBeenCalledTimes(2)
    })

    it('does not reach the Box for a conversation it cannot resolve', async () => {
        vi.mocked(getSessionEngineContext).mockResolvedValue(null as never)

        await cancelSessionRuns('session-1')

        expect(listRuns).not.toHaveBeenCalled()
    })
})

describe('adoptEngineSession', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        withServiceRole(fakeSupabase())
        vi.mocked(assertAgentAccess).mockResolvedValue(reached())
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: {}, engineAgentId: 'engine-agent' } as never)
        vi.mocked(createSessionRow).mockResolvedValue('new-session' as never)
    })

    it('returns the existing mirror row without asking the Box', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: { id: 'mirrored' }, error: null } as never)

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).resolves.toBe('mirrored')
        expect(listSessions).not.toHaveBeenCalled()
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it('mirrors no session the Box does not hold for this agent', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)
        vi.mocked(getSession).mockResolvedValue(null as never)
        vi.mocked(listSessions).mockResolvedValue([] as never)

        await expect(adoptEngineSession('agent-1', 'someone-elses-session', 'Title')).rejects.toThrow('Conversation not found')
        expect(createSessionRow).not.toHaveBeenCalled()
    })

    it('refuses an agent from another workspace before any read', async () => {
        vi.mocked(assertAgentAccess).mockRejectedValueOnce(new Error('Agent not found'))

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).rejects.toThrow('Agent not found')
        expect(selectMaybeSingle).not.toHaveBeenCalled()
    })

    it('resolves the origin agent within the workspace only', async () => {
        vi.mocked(selectMaybeSingle)
            .mockResolvedValueOnce({ data: null, error: null } as never)
            .mockResolvedValueOnce({ data: { id: 'origin-agent' }, error: null } as never)
        vi.mocked(getSession).mockResolvedValue({ id: 'es-1', originAgentId: 'engine-origin', source: 'agent' } as never)

        await expect(adoptEngineSession('agent-1', 'es-1', 'Title')).resolves.toBe('new-session')

        expect(assertAgentAccess).toHaveBeenCalledWith('agent-1', 'use', undefined)
        expect(resolveAgentTarget).toHaveBeenCalledWith('agent-1', 'use', adminActor)
        expect(listSessions).not.toHaveBeenCalled()

        expect(vi.mocked(selectMaybeSingle).mock.calls[1][1]).toBe('agents')
        expect(vi.mocked(selectMaybeSingle).mock.calls[1][3]).toEqual({ engine_agent_id: 'engine-origin', workspace_id: 7 })
        expect(createSessionRow).toHaveBeenCalledWith('agent-1', 'es-1', 'Title', 'origin-agent', 'agent')
    })

    it('adopts a session with no origin agent without looking one up', async () => {
        vi.mocked(selectMaybeSingle).mockResolvedValueOnce({ data: null, error: null } as never)
        vi.mocked(getSession).mockResolvedValue(null)
        vi.mocked(listSessions).mockResolvedValue([{ id: 'es-1', source: 'dashboard' }] as never)

        await adoptEngineSession('agent-1', 'es-1', 'Title')

        expect(selectMaybeSingle).toHaveBeenCalledTimes(1)
        expect(createSessionRow).toHaveBeenCalledWith('agent-1', 'es-1', 'Title', null, 'dashboard')
    })
})

describe('readSessionSnapshot', () => {
    const conn = { url: 'http://box', key: 'k' }
    const lastDone = { id: 'r1', sessionId: 'es-1', status: 'done' }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(getSessionEngineContext).mockResolvedValue({ conn, engineAgentId: 'engine-agent', engineSessionId: 'es-1' } as never)
        vi.mocked(getSessionMessagePage).mockResolvedValue({ messages: [{ id: 'm1' }], olderCursor: 'm1' } as never)
        vi.mocked(transformEngineMessages).mockReturnValue([{ id: 'h1' }] as never)
        vi.mocked(listSkillProposals).mockResolvedValue([{ id: 'p1' }] as never)
    })

    it('answers the last turns of the conversation from one resolution of the session', async () => {
        vi.mocked(listSessionRuns).mockResolvedValue({ latest: lastDone, lastDone, running: { id: 'r2' } } as never)
        vi.mocked(readUsageSeed).mockResolvedValue({ usage: { inputTokens: 3 }, provider: 'claude' } as never)
        vi.mocked(lastRunError).mockReturnValue(null)

        await expect(readSessionSnapshot('session-1')).resolves.toEqual({ messages: [{ id: 'h1' }], olderCursor: 'engine-m1', usage: { usage: { inputTokens: 3 }, provider: 'claude' }, lastError: null, activeRunId: 'r2', proposals: [{ id: 'p1' }] })
        expect(getSessionMessagePage).toHaveBeenCalledWith(conn, 'engine-agent', 'es-1', { turns: MESSAGE_PAGE_TURNS })
        expect(getSessionMessages).not.toHaveBeenCalled()
        expect(getSessionEngineContext).toHaveBeenCalledTimes(1)
        expect(readUsageSeed).toHaveBeenCalledWith(conn, 'engine-agent', lastDone)
    })

    it('keeps the transcript when the runs cannot be read', async () => {
        vi.mocked(listSessionRuns).mockRejectedValue(new Error('box down'))
        vi.mocked(lastRunError).mockReturnValue(null)

        const snapshot = await readSessionSnapshot('session-1')

        expect(snapshot.messages).toEqual([{ id: 'h1' }])
        expect(snapshot.usage).toBeNull()
        expect(snapshot.activeRunId).toBeNull()
        expect(readUsageSeed).not.toHaveBeenCalled()
    })

    it('answers an empty conversation for a session not on the engine yet', async () => {
        vi.mocked(getSessionEngineContext).mockResolvedValue({ conn, engineAgentId: 'engine-agent', engineSessionId: null } as never)

        await expect(readSessionSnapshot('session-1')).resolves.toBe(EMPTY_SESSION_SNAPSHOT)
        expect(getSessionMessagePage).not.toHaveBeenCalled()
    })
})

describe('readSessionPage and readSessionTail', () => {
    const conn = { url: 'http://box', key: 'k' }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(getSessionEngineContext).mockResolvedValue({ conn, engineAgentId: 'engine-agent', engineSessionId: 'es-1' } as never)
        vi.mocked(transformEngineMessages).mockImplementation(rows => rows.map(row => ({ id: `engine-${row.id}` })) as never)
    })

    it('reads the turns before the first message the chat holds, its cursor in the chat\'s ids', async () => {
        vi.mocked(getSessionMessagePage).mockResolvedValue({ messages: [{ id: 'u5' }, { id: 'a5' }], olderCursor: 'u5' } as never)

        await expect(readSessionPage('session-1', 'engine-u9')).resolves.toEqual({ messages: [{ id: 'engine-u5' }, { id: 'engine-a5' }], olderCursor: 'engine-u5' })
        expect(getSessionMessagePage).toHaveBeenCalledWith(conn, 'engine-agent', 'es-1', { turns: MESSAGE_PAGE_TURNS, before: 'u9' })
    })

    it('answers null for a message gone or not from the engine', async () => {
        vi.mocked(getSessionMessagePage).mockResolvedValue(null)
        await expect(readSessionPage('session-1', 'engine-gone')).resolves.toBeNull()
        await expect(readSessionPage('session-1', 'sdk-msg-1')).resolves.toBeNull()
    })

    it('reads what follows the last message of the user on screen', async () => {
        vi.mocked(getSessionMessagePage).mockResolvedValue({ messages: [{ id: 'u9' }, { id: 'a9' }], olderCursor: 'u9' } as never)

        await expect(readSessionTail('session-1', 'engine-u9')).resolves.toEqual({ messages: [{ id: 'engine-u9' }, { id: 'engine-a9' }], olderCursor: 'engine-u9', from: 'engine-u9' })
        expect(getSessionMessagePage).toHaveBeenCalledWith(conn, 'engine-agent', 'es-1', { from: 'u9' })
    })

    it('starts over on the last turns when that message is gone', async () => {
        vi.mocked(getSessionMessagePage).mockResolvedValueOnce(null).mockResolvedValueOnce({ messages: [{ id: 'u1' }], olderCursor: null } as never)

        await expect(readSessionTail('session-1', 'engine-deleted')).resolves.toEqual({ messages: [{ id: 'engine-u1' }], olderCursor: null, from: null })
        expect(getSessionMessagePage).toHaveBeenLastCalledWith(conn, 'engine-agent', 'es-1', { turns: MESSAGE_PAGE_TURNS })
    })

    it('reads as many turns as asked for a chat that holds no message of the engine', async () => {
        vi.mocked(getSessionMessagePage).mockResolvedValue({ messages: [{ id: 'u1' }], olderCursor: null } as never)

        await readSessionTail('session-1', null, 45)

        expect(getSessionMessagePage).toHaveBeenCalledWith(conn, 'engine-agent', 'es-1', { turns: 45 })
    })
})

describe('searchWorkspaceConversations', () => {
    beforeEach(() => vi.clearAllMocks())

    // `foremanRows`: what the read of the caller's conversations with the Chief of Staff answers, when one is made.
    function found(agents: { id: string }[], rows: ReturnType<typeof session>[], foremanRows?: ReturnType<typeof session>[]) {
        vi.mocked(selectMany)
            .mockResolvedValueOnce({ data: agents, error: null } as never)
            .mockResolvedValueOnce({ data: rows, error: null } as never)
        if (foremanRows) vi.mocked(selectMany).mockResolvedValueOnce({ data: foremanRows, error: null } as never)
    }

    it('reads nothing for an empty query across the workspace', async () => {
        expect(await searchWorkspaceConversations(ctx, '  ')).toEqual([])
        expect(selectMany).not.toHaveBeenCalled()
    })

    it("matches titles literally, newest first, within the workspace's agents", async () => {
        found([{ id: 'a' }, { id: 'b' }], [session('a', 's1', '2026-09-18T10:00:00Z')], [])

        const hits = await searchWorkspaceConversations(ctx, '100%_off')

        expect(vi.mocked(selectMany).mock.calls[1].slice(3)).toEqual([{ agent_id: ['a', 'b'], archived_at: { isNull: true }, title: { ilike: '%100  off%' } }, { column: 'updated_at', ascending: false }, 20])
        expect(hits).toEqual([{ id: 's1', agentId: 'a', title: 's1 title', status: 'idle', updatedAt: '2026-09-18T10:00:00Z' }])
    })

    it("finds the caller's own conversations with the Chief of Staff, under its name, newest first", async () => {
        found([{ id: 'a' }], [session('a', 's1', '2026-09-18T10:00:00Z')], [session('cos-1', 's9', '2026-09-19T10:00:00Z')])

        const hits = await searchWorkspaceConversations(ctx, 'plan')

        expect(vi.mocked(selectMany).mock.calls[2][3]).toEqual({ agent_id: 'cos-1', owner_user_id: ctx.userId, archived_at: { isNull: true }, title: { ilike: '%plan%' } })
        expect(hits.map(hit => [hit.id, hit.agentId])).toEqual([
            ['s9', 'foreman'],
            ['s1', 'a'],
        ])
    })

    it("lists an agent's latest conversations when nothing is typed", async () => {
        found([{ id: 'a' }, { id: 'b' }], [])

        await searchWorkspaceConversations(ctx, '', 'b')

        expect(vi.mocked(selectMany).mock.calls[1].slice(3)).toEqual([{ agent_id: ['b'], archived_at: { isNull: true } }, { column: 'updated_at', ascending: false }, 8])
    })

    it("finds nothing on a coworker of a Box the member does not reach, without reading its conversations", async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValueOnce(new Set(['open']))
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a', space_id: 'open' }, { id: 'hidden', space_id: 'closed' }], error: null } as never)

        expect(await searchWorkspaceConversations(memberCtx, 'report', 'hidden')).toEqual([])
        expect(selectMany).toHaveBeenCalledTimes(1)
    })

    it('finds nothing on an agent of another workspace, without reading its conversations', async () => {
        vi.mocked(selectMany).mockResolvedValueOnce({ data: [{ id: 'a' }], error: null } as never)

        expect(await searchWorkspaceConversations(ctx, 'report', 'elsewhere')).toEqual([])
        expect(selectMany).toHaveBeenCalledTimes(1)
    })
})
