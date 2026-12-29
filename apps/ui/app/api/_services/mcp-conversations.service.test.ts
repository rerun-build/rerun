import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({
    listAgentSessions: vi.fn(),
    readSessionTranscript: vi.fn(),
    searchConversationsAs: vi.fn(),
    listArchivedAgentSessions: vi.fn(),
    archiveConversation: vi.fn(),
    restoreConversation: vi.fn(),
    deleteConversation: vi.fn(),
    renameSession: vi.fn(),
    resolveRunTarget: vi.fn(),
    runSessionsInReach: vi.fn(),
    getRun: vi.fn(),
    cancelRun: vi.fn(),
    dispatchInboxTool: vi.fn(),
    dispatchPublishTool: vi.fn(),
    readTeamStatus: vi.fn(),
    visibleAgentIds: vi.fn(),
    archiveConversations: vi.fn(),
    restoreConversations: vi.fn(),
    deleteConversations: vi.fn(),
    agentRowIdOfAnyId: vi.fn(),
}))

vi.mock('./session-history.service', () => ({ listAgentSessions: mocks.listAgentSessions, listArchivedAgentSessions: mocks.listArchivedAgentSessions }))
vi.mock('./conversation.service', () => ({
    readSessionTranscript: mocks.readSessionTranscript,
    searchConversationsAs: mocks.searchConversationsAs,
    archiveConversation: mocks.archiveConversation,
    restoreConversation: mocks.restoreConversation,
    deleteConversation: mocks.deleteConversation,
}))
vi.mock('./conversation-rename.service', () => ({ renameSession: mocks.renameSession }))
vi.mock('./conversation-bulk.service', () => ({ archiveConversations: mocks.archiveConversations, restoreConversations: mocks.restoreConversations, deleteConversations: mocks.deleteConversations }))
vi.mock('./chat.service', () => ({ resolveRunTarget: mocks.resolveRunTarget }))
vi.mock('./mcp-publish.service', () => ({ dispatchPublishTool: mocks.dispatchPublishTool }))
vi.mock('./team-status.service', () => ({ readTeamStatus: mocks.readTeamStatus }))
vi.mock('@/lib/foreman/inbox-tools', () => ({ dispatchInboxTool: mocks.dispatchInboxTool }))
vi.mock('@/lib/engine/client', () => ({ getRun: mocks.getRun, cancelRun: mocks.cancelRun }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), runSessionsInReach: mocks.runSessionsInReach, visibleAgentIds: mocks.visibleAgentIds, agentRowIdOfAnyId: mocks.agentRowIdOfAnyId }))

const { dispatchConversationTool } = await import('./mcp-conversations.service')

const conn = { baseUrl: 'https://engine.test', apiKey: null }
const MEMBER: Actor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'member', boxScope: 'all' }

const run = (status: string) => ({ id: 'run-1', status, sessionId: 'engine-s1', provider: null, model: null, triggerSource: 'api', triggerSlug: null, stepCount: 2, inputTokens: null, outputTokens: null, totalTokens: null, costMicros: null, startedAt: '2026-11-26', finishedAt: null, error: null })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveRunTarget.mockResolvedValue({ conn, engineAgentId: 'engine-lea' })
    mocks.runSessionsInReach.mockResolvedValue({ inReach: () => true })
    mocks.readTeamStatus.mockResolvedValue({ checkedAt: '2026-11-26', agents: [] })
    mocks.visibleAgentIds.mockResolvedValue('all')
    mocks.agentRowIdOfAnyId.mockImplementation(async (agentId: string) => agentId)
})

describe('reading conversations', () => {
    const entry = (overrides: Record<string, unknown> = {}) => ({ id: 'conv-1', agentId: 'agent-lea', engineSessionId: 'e1', title: 'Weekly report', status: 'idle', updatedAt: '2026-11-26', source: 'schedule', originAgentId: null, originAgentName: null, automationName: 'weekly', outcome: null, kind: 'thread', createdAt: '2026-11-25', firstMessage: 'go', ...overrides })

    it('lists a coworker conversations with the id read_conversation takes, and the one send_message continues', async () => {
        mocks.listAgentSessions.mockResolvedValue({ entries: [entry(), entry({ id: null, engineSessionId: 'e2', originAgentName: 'Max', automationName: null, source: 'agent' })], before: '2026-11-20' })
        await expect(dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'agent-lea', before: '2026-11-27' })).resolves.toEqual({
            conversations: [
                { conversationId: 'conv-1', sessionId: 'e1', title: 'Weekly report', status: 'idle', kind: 'thread', source: 'schedule', automation: 'weekly', createdAt: '2026-11-25', updatedAt: '2026-11-26' },
                { conversationId: null, sessionId: 'e2', title: 'Weekly report', status: 'idle', kind: 'thread', source: 'agent', openedBy: 'Max', createdAt: '2026-11-25', updatedAt: '2026-11-26' },
            ],
            before: '2026-11-20',
        })
        expect(mocks.listAgentSessions).toHaveBeenCalledWith('agent-lea', MEMBER, 'all', '2026-11-27', {})
    })

    it('keeps the conversations that hold a word, archived ones included when asked', async () => {
        mocks.listAgentSessions.mockResolvedValue({ entries: [entry()], before: null })
        mocks.listArchivedAgentSessions.mockResolvedValue({ entries: [entry({ id: 'conv-old', archivedAt: '2026-11-01' })], total: 1 })
        await expect(dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'agent-lea', query: ' stripe ', includeArchived: true })).resolves.toMatchObject({ conversations: [{ conversationId: 'conv-1' }, { conversationId: 'conv-old', archivedAt: '2026-11-01' }], archivedTotal: 1 })
        expect(mocks.listAgentSessions).toHaveBeenCalledWith('agent-lea', MEMBER, 'all', undefined, { query: 'stripe' })
        expect(mocks.listArchivedAgentSessions).toHaveBeenCalledWith('agent-lea', MEMBER, 'stripe')
    })

    it('continues a conversation with the Chief of Staff by its own id, the one its turns go through', async () => {
        mocks.listAgentSessions.mockResolvedValue({ entries: [entry({ agentId: 'foreman', id: 'conv-cos', engineSessionId: 'e-cos', source: 'api', automationName: null })], before: null })
        await expect(dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'foreman' })).resolves.toMatchObject({ conversations: [{ conversationId: 'conv-cos', sessionId: 'conv-cos' }] })
    })

    it('reads the latest messages first, with the text and a preview of each tool call', async () => {
        const messages = Array.from({ length: 60 }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' : 'user', parts: [{ type: 'text', text: `line ${index}` }], metadata: { createdAt: '2026-11-26' } }))
        messages[59].parts.push({ type: 'tool-web_search', toolCallId: 't1', toolName: 'web_search', state: 'output-available', input: { q: 'x' }, output: 'y'.repeat(3000) } as never)
        mocks.readSessionTranscript.mockResolvedValue({ messages, updatedAt: '2026-11-26' })

        const out = (await dispatchConversationTool(MEMBER, 'read_conversation', { conversationId: 'conv-1' })) as { total: number; from: number; before: number | null; messages: { id: string; text: string; toolCalls?: { tool: string; input: string; result: string }[] }[] }
        expect(mocks.readSessionTranscript).toHaveBeenCalledWith('conv-1', MEMBER)
        expect(out).toMatchObject({ total: 60, from: 10, before: 10 })
        expect(out.messages).toHaveLength(50)
        const last = out.messages[49]
        expect(last).toMatchObject({ id: 'm59', text: 'line 59', toolCalls: [{ toolCallId: 't1', tool: 'web_search', input: '{"q":"x"}' }] })
        expect(last.toolCalls?.[0].result).toContain('[truncated]')

        await expect(dispatchConversationTool(MEMBER, 'read_conversation', { conversationId: 'conv-1', before: 10 })).resolves.toMatchObject({ from: 0, before: null })
    })

    it('searches the titles, and asks for something to search', async () => {
        mocks.searchConversationsAs.mockResolvedValue([{ id: 'conv-1', agentId: 'agent-lea', title: 'Pricing', status: 'idle', updatedAt: '2026-11-26' }])
        await expect(dispatchConversationTool(MEMBER, 'search_conversations', { query: 'pric' })).resolves.toEqual({ conversations: [{ conversationId: 'conv-1', agentId: 'agent-lea', title: 'Pricing', status: 'idle', updatedAt: '2026-11-26' }] })
        expect(mocks.searchConversationsAs).toHaveBeenCalledWith(MEMBER, 'pric', undefined)
        await expect(dispatchConversationTool(MEMBER, 'search_conversations', {})).rejects.toThrow('Pass a query')
    })
})

describe('renaming a conversation', () => {
    it('renames as the caller and answers with the name as written', async () => {
        mocks.renameSession.mockResolvedValue(true)
        await expect(dispatchConversationTool(MEMBER, 'rename_conversation', { conversationId: 'conv-1', title: '  Winter launch  ' })).resolves.toEqual({ conversationId: 'conv-1', title: 'Winter launch' })
        expect(mocks.renameSession).toHaveBeenCalledWith('conv-1', 'Winter launch', MEMBER)
    })

    it('refuses General, which keeps its name', async () => {
        mocks.renameSession.mockResolvedValue(false)
        await expect(dispatchConversationTool(MEMBER, 'rename_conversation', { conversationId: 'general', title: 'Mine' })).rejects.toThrow(/General/)
    })

    it('asks for a title and a conversation before writing anything', async () => {
        await expect(dispatchConversationTool(MEMBER, 'rename_conversation', { conversationId: 'conv-1', title: '   ' })).rejects.toThrow(/title/)
        await expect(dispatchConversationTool(MEMBER, 'rename_conversation', { title: 'Mine' })).rejects.toThrow(/conversationId/)
        expect(mocks.renameSession).not.toHaveBeenCalled()
    })
})

describe('archiving, restoring and deleting a conversation', () => {
    it('lists the archived ones after the others only when asked, on the first page', async () => {
        mocks.listAgentSessions.mockResolvedValue({ entries: [{ id: 'live', agentId: 'agent-lea', engineSessionId: 'e1', title: 'Live', status: 'idle', updatedAt: '2026-11-26', source: 'dashboard', originAgentName: null, automationName: null, kind: 'thread', createdAt: '2026-11-25', archivedAt: null }], before: null })
        mocks.listArchivedAgentSessions.mockResolvedValue({ entries: [{ id: 'old', agentId: 'agent-lea', engineSessionId: 'e2', title: 'Old', status: 'idle', updatedAt: '2026-11-20', source: 'dashboard', originAgentName: null, automationName: null, kind: 'thread', createdAt: '2026-11-19', archivedAt: '2026-11-26T10:00:00Z' }], total: 3 })
        await expect(dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'agent-lea', includeArchived: true })).resolves.toMatchObject({
            conversations: [{ conversationId: 'live' }, { conversationId: 'old', archivedAt: '2026-11-26T10:00:00Z' }],
            archivedTotal: 3,
        })
        await dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'agent-lea' })
        await dispatchConversationTool(MEMBER, 'list_conversations', { agentId: 'agent-lea', includeArchived: true, before: '2026-11-01' })
        expect(mocks.listArchivedAgentSessions).toHaveBeenCalledTimes(1)
    })

    it('archives and restores as the caller, and refuses General', async () => {
        mocks.archiveConversation.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        mocks.restoreConversation.mockResolvedValue(true)
        await expect(dispatchConversationTool(MEMBER, 'archive_conversation', { conversationId: 'conv-1' })).resolves.toEqual({ conversationId: 'conv-1', archived: true })
        expect(mocks.archiveConversation).toHaveBeenCalledWith('conv-1', MEMBER)
        await expect(dispatchConversationTool(MEMBER, 'archive_conversation', { conversationId: 'general' })).rejects.toThrow(/General/)
        await expect(dispatchConversationTool(MEMBER, 'restore_conversation', { conversationId: 'conv-1' })).resolves.toEqual({ conversationId: 'conv-1', archived: false })
    })

    it('deletes only once the person agreed', async () => {
        mocks.deleteConversation.mockResolvedValue(true)
        await expect(dispatchConversationTool(MEMBER, 'delete_conversation', { conversationId: 'conv-1' })).rejects.toThrow(/confirm: true/)
        expect(mocks.deleteConversation).not.toHaveBeenCalled()
        await expect(dispatchConversationTool(MEMBER, 'delete_conversation', { conversationId: 'conv-1', confirm: true })).resolves.toEqual({ conversationId: 'conv-1', deleted: true })
        expect(mocks.deleteConversation).toHaveBeenCalledWith('conv-1', MEMBER)
    })

    it('archives several at once, a conversation without an id by its coworker and session, and says which stayed', async () => {
        mocks.agentRowIdOfAnyId.mockImplementation(async (agentId: string) => (agentId === 'engine-lea' ? 'agent-lea' : agentId))
        const askedForGone = { agentId: 'agent-lea', sessionId: 'engine-gone' }
        mocks.archiveConversations.mockResolvedValue([
            { target: { conversationId: 'conv-1' }, conversationId: 'conv-1', done: true },
            { target: { agentId: 'agent-lea', sessionId: 'engine-9' }, conversationId: 'adopted', done: true },
            { target: { conversationId: 'general' }, conversationId: 'general', done: false },
            { target: { conversationId: 'conv-3' }, conversationId: 'conv-3', done: false, error: new Error('The machine did not answer.') },
            { target: askedForGone, conversationId: null, done: false, error: new Error('Conversation not found.') },
        ])
        const conversations = [{ conversationId: 'conv-1' }, { agentId: 'engine-lea', sessionId: 'engine-9' }, { conversationId: 'general' }, { conversationId: 'conv-3' }, { agentId: 'agent-lea', sessionId: 'engine-gone' }]
        await expect(dispatchConversationTool(MEMBER, 'archive_conversations', { conversations })).resolves.toEqual({
            archived: ['conv-1', 'adopted'],
            refused: [
                { conversationId: 'general', reason: expect.stringMatching(/General/) },
                { conversationId: 'conv-3', reason: 'The machine did not answer.' },
                { conversationId: null, agentId: 'agent-lea', sessionId: 'engine-gone', reason: 'Conversation not found.' },
            ],
        })
        // The coworker named by its engine id is resolved to its row, as the top-level agentId of every tool is.
        expect(mocks.agentRowIdOfAnyId).toHaveBeenCalledWith('engine-lea', MEMBER.workspaceId)
        expect(mocks.archiveConversations).toHaveBeenCalledWith([{ conversationId: 'conv-1' }, { agentId: 'agent-lea', sessionId: 'engine-9' }, { conversationId: 'general' }, { conversationId: 'conv-3' }, askedForGone], MEMBER, { spareWorkingChiefOfStaff: true })
    })

    it('refuses an empty list, more than 200, and an item that names nothing', async () => {
        await expect(dispatchConversationTool(MEMBER, 'archive_conversations', { conversations: [] })).rejects.toThrow(/conversations/)
        await expect(dispatchConversationTool(MEMBER, 'restore_conversations', { conversations: Array.from({ length: 201 }, (_, i) => ({ conversationId: `c${i}` })) })).rejects.toThrow(/200/)
        await expect(dispatchConversationTool(MEMBER, 'archive_conversations', { conversations: [{ title: 'x' }] })).rejects.toThrow(/agentId/)
        expect(mocks.archiveConversations).not.toHaveBeenCalled()
        expect(mocks.restoreConversations).not.toHaveBeenCalled()
    })

    it('deletes several only once the person agreed', async () => {
        mocks.deleteConversations.mockResolvedValue([{ target: { conversationId: 'conv-1' }, conversationId: 'conv-1', done: true }])
        await expect(dispatchConversationTool(MEMBER, 'delete_conversations', { conversations: [{ conversationId: 'conv-1' }] })).rejects.toThrow(/confirm: true/)
        expect(mocks.deleteConversations).not.toHaveBeenCalled()
        await expect(dispatchConversationTool(MEMBER, 'delete_conversations', { conversations: [{ conversationId: 'conv-1' }], confirm: true })).resolves.toEqual({ deleted: ['conv-1'] })
    })
})

describe('cancel_run', () => {
    it('stops a run that is working, within the reach get_run has', async () => {
        mocks.getRun.mockResolvedValueOnce(run('running')).mockResolvedValueOnce(run('cancelled'))
        await expect(dispatchConversationTool(MEMBER, 'cancel_run', { agentId: 'agent-lea', runId: 'run-1' })).resolves.toMatchObject({ runId: 'run-1', status: 'cancelled', cancelled: true, stillWorking: [] })
        expect(mocks.resolveRunTarget).toHaveBeenCalledWith('agent-lea', 'use', MEMBER)
        expect(mocks.runSessionsInReach).toHaveBeenCalledWith('agent-lea', ['engine-s1'], MEMBER)
        expect(mocks.cancelRun).toHaveBeenCalledWith(conn, 'engine-lea', 'run-1')
    })

    // A run it passed to another coworker without waiting keeps going on its own (RER-678).
    it('names the coworkers still at work once it stopped, among the ones the member reaches', async () => {
        mocks.getRun.mockResolvedValueOnce(run('running')).mockResolvedValueOnce(run('cancelled'))
        const member = (id: string, name: string, status: string, runIds: string[]) => ({ id, name, status, running: runIds.map(runId => ({ runId })) })
        mocks.readTeamStatus.mockResolvedValue({ checkedAt: '2026-11-26', agents: [member('agent-lea', 'Lea', 'idle', []), member('agent-max', 'Max', 'working', ['run-2']), member('agent-hidden', 'Hidden', 'working', ['run-3'])] })
        mocks.visibleAgentIds.mockResolvedValue(new Set(['agent-lea', 'agent-max']))
        const answer = await dispatchConversationTool(MEMBER, 'cancel_run', { agentId: 'agent-lea', runId: 'run-1' })
        expect(answer).toMatchObject({ cancelled: true, stillWorking: [{ agentId: 'agent-max', name: 'Max', runIds: ['run-2'] }], note: expect.stringContaining('stillWorking') })
        expect(mocks.readTeamStatus).toHaveBeenCalledWith(7)
    })

    it('still answers the stop when the team cannot be read', async () => {
        mocks.getRun.mockResolvedValueOnce(run('running')).mockResolvedValueOnce(run('cancelled'))
        mocks.readTeamStatus.mockRejectedValue(new Error('engine down'))
        const answer = await dispatchConversationTool(MEMBER, 'cancel_run', { agentId: 'agent-lea', runId: 'run-1' })
        expect(answer).toMatchObject({ cancelled: true })
        expect(answer).not.toHaveProperty('stillWorking')
    })

    it('leaves a run that already ended', async () => {
        mocks.getRun.mockResolvedValue(run('success'))
        await expect(dispatchConversationTool(MEMBER, 'cancel_run', { agentId: 'agent-lea', runId: 'run-1' })).resolves.toMatchObject({ cancelled: false })
        expect(mocks.cancelRun).not.toHaveBeenCalled()
    })

    it("never stops another member's run with the Chief of Staff", async () => {
        mocks.getRun.mockResolvedValue(run('running'))
        mocks.runSessionsInReach.mockResolvedValue({ inReach: () => false })
        await expect(dispatchConversationTool(MEMBER, 'cancel_run', { agentId: 'foreman', runId: 'run-1' })).rejects.toThrow()
        expect(mocks.cancelRun).not.toHaveBeenCalled()
    })
})

it('answers the cards as the member, not as the Chief of Staff', async () => {
    await dispatchConversationTool(MEMBER, 'answer_card', { sessionId: 's1', action: 'approve', toolCallId: 't1' })
    expect(mocks.dispatchInboxTool).toHaveBeenCalledWith(MEMBER, 'answer_card', { sessionId: 's1', action: 'approve', toolCallId: 't1' }, 'api')
})

it('hands any other name to the published pages', async () => {
    await dispatchConversationTool(MEMBER, 'list_published_pages', {})
    expect(mocks.dispatchPublishTool).toHaveBeenCalledWith(MEMBER, 'list_published_pages', {})
})
