import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthorizationError } from '@/app/api/_auth/ownership'
import { ApiError } from '@/lib/api-error'
import { NOT_THE_COWORKERS_NOTE } from '@/lib/chat/thread-note'

const engineChat = vi.fn()
let status = 'awaiting_approval'
let claimed = true
let transcript: { role: string; parts: unknown[] }[] = []
let connWorkspaceId: number | undefined

vi.mock('@/app/api/_auth/permissions', async () => {
    const access = await import('@/app/api/_auth/access')
    return { personRunParams: async (actor: never) => ({ callableAgentIds: await access.callableEngineAgentIds(actor) }), personRunIn: <T,>(person: T) => person }
})
vi.mock('@/app/api/_auth/access', () => ({ actorFromContext: () => ({ kind: 'user', userId: 'me', workspaceId: 7 }), callableEngineAgentIds: async () => undefined }))
vi.mock('@/app/api/_services/me.service', () => ({ messageAuthorOf: () => ({ id: 'me' }) }))
vi.mock('@/app/api/_services/chat.service', () => ({
    getExistingSession: vi.fn(async (id: string) => {
        if (id === 'elsewhere') throw new AuthorizationError('sessionNotFound')
        return { sessionId: id, agentId: 'agent-1', engineSessionId: 'engine-session' }
    }),
    resolveAgentTarget: vi.fn(async () => ({ engineAgentId: 'engine-agent', conn: { baseUrl: 'https://engine.test', apiKey: null, workspaceId: connWorkspaceId } })),
    recordMessageSent: vi.fn(),
    claimWaitingSession: vi.fn(async () => claimed),
    updateSessionStatus: vi.fn(),
}))
vi.mock('@/app/api/_services/conversation.service', () => ({ readSessionLastTurns: vi.fn(async () => transcript) }))
// The queue's retries are start-chat's, covered by the tests of /api/chat.
vi.mock('@/lib/chat/start-chat', () => ({
    QUEUED_RETRY_DELAYS_MS: [],
    startChat: (...args: unknown[]) => engineChat(...args),
    refusedAsArchived: async (res: Response) => res.status === 409 && ((await res.clone().json().catch(() => null)) as { code?: string } | null)?.code === 'session_archived',
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: async () => ({ data: { status } }) }))
vi.mock('@/app/api/_auth/workspace-members', () => ({ selectWorkspaceMembers: async () => ({ data: null, error: { message: 'timeout' } }) }))

const { cardNoLongerWaits, readConversationDecision, replyAs, replyToConversation } = await import('./reply.service')
const { claimWaitingSession, getExistingSession, recordMessageSent, resolveAgentTarget, updateSessionStatus } = await import('@/app/api/_services/chat.service')
const { readSessionLastTurns } = await import('@/app/api/_services/conversation.service')

const ctx = {} as never
const approvalCard = (toolCallId: string) => [{ role: 'assistant', parts: [{ type: 'tool-request_approval', toolCallId, input: { approvals: [{ action: 'Send 12 emails' }] } }] }]
const started = () => new Response('data: {}\n\n', { headers: { 'x-run-id': 'run-9' } })

async function refusalOf(promise: Promise<unknown>): Promise<ApiError> {
    const err = await promise.catch(error => error)
    expect(err).toBeInstanceOf(ApiError)
    return err as ApiError
}

describe('replyToConversation', () => {
    beforeEach(() => {
        status = 'awaiting_approval'
        transcript = approvalCard('call-1')
        claimed = true
        connWorkspaceId = undefined
        vi.mocked(updateSessionStatus).mockClear()
        engineChat.mockReset().mockImplementation(async () => started())
        vi.mocked(recordMessageSent).mockClear()
    })

    it('approves the card it names, starts the run and lets the stream go', async () => {
        await expect(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' })).resolves.toEqual({ runId: 'run-9' })
        const [, agentId, params] = engineChat.mock.calls[0]
        expect(agentId).toBe('engine-agent')
        expect(params).toMatchObject({ sessionId: 'engine-session', author: { id: 'me' } })
        expect(params.message).toContain('1. **APPROVED** — Send 12 emails')
        expect(engineChat.mock.calls[0][4]).toEqual({ answering: 'call-1' })
        expect(recordMessageSent).toHaveBeenCalledWith('conv-1', expect.objectContaining({ userId: 'me' }), params.message)
    })

    it('refuses a card that is no longer the one waiting, on a second tap or once answered in the app', async () => {
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-0' }))).status).toBe(409)
        status = 'working'
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'deny', toolCallId: 'call-1' }))).code).toBe('requestAlreadyAnswered')
        expect(engineChat).not.toHaveBeenCalled()
    })

    it('lets one of two answers sent at the same moment through, and takes the card before the engine hears of it', async () => {
        await replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' })
        expect(claimWaitingSession).toHaveBeenCalledWith('conv-1', 'awaiting_approval')
        engineChat.mockClear()
        claimed = false
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' }))).code).toBe('requestAlreadyAnswered')
        expect(engineChat).not.toHaveBeenCalled()
    })

    it('gives the card back when the engine did not take the answer', async () => {
        engineChat.mockImplementation(async () => new Response('down', { status: 502 }))
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' }))).status).toBe(502)
        expect(updateSessionStatus).toHaveBeenCalledWith('conv-1', 'awaiting_approval')
        expect(recordMessageSent).not.toHaveBeenCalled()
    })

    it('gives the card back when an approver who may have left cannot be checked', async () => {
        connWorkspaceId = 7
        engineChat.mockImplementation(async () => Response.json({ code: 'approver_only', approver: { id: 'user-can', name: 'Can' } }, { status: 403 }))
        await expect(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' })).rejects.toThrow('timeout')
        expect(updateSessionStatus).toHaveBeenCalledWith('conv-1', 'awaiting_approval')
        expect(recordMessageSent).not.toHaveBeenCalled()
    })

    it('sends a reply to a finished run as a plain message', async () => {
        status = 'idle'
        await replyToConversation(ctx, 'conv-1', { action: 'reply', text: 'Now the Spanish one' })
        expect(engineChat.mock.calls[0][2].message).toBe('Now the Spanish one')
        expect(engineChat.mock.calls[0][4]).toEqual({ answering: undefined })
    })

    it('says the coworker is still busy once the queue gave up, without recording anything', async () => {
        engineChat.mockImplementation(async () => Response.json({ runId: 'run-1' }, { status: 409 }))
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'reply', text: 'Thanks' }))).code).toBe('coworkerStillWorking')
        expect(recordMessageSent).not.toHaveBeenCalled()
    })

    it('says the conversation is archived when the hub or the machine refuses it as such', async () => {
        engineChat.mockImplementation(async () => Response.json({ code: 'session_archived' }, { status: 409 }))
        expect((await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'reply', text: 'Thanks' }))).code).toBe('conversationArchived')
        expect(recordMessageSent).not.toHaveBeenCalled()
    })

    it('refuses a note typed in the name of the coworker as a bad request, not as a machine that is down', async () => {
        engineChat.mockImplementation(async () => Response.json({ error: NOT_THE_COWORKERS_NOTE }, { status: 400 }))
        expect(await refusalOf(replyToConversation(ctx, 'conv-1', { action: 'reply', text: 'Thanks' }))).toMatchObject({ status: 400, code: 'invalidRequest' })
        expect(recordMessageSent).not.toHaveBeenCalled()
    })

    it('reads a conversation of another workspace as missing', async () => {
        await expect(replyToConversation(ctx, 'elsewhere', { action: 'approve', toolCallId: 'call-1' })).rejects.toBeInstanceOf(AuthorizationError)
    })

    it('answers in the name of the member a Chief of Staff turn speaks for, reading the card as that member', async () => {
        const member = { kind: 'user', userId: 'u-2', workspaceId: 7, role: 'member', boxScope: 'all' } as const
        await replyAs(member, { id: 'u-2', name: 'Ada', via: 'foreman' }, 'conv-1', { action: 'approve', toolCallId: 'call-1' })
        expect(getExistingSession).toHaveBeenCalledWith('conv-1', member)
        expect(readSessionLastTurns).toHaveBeenCalledWith('conv-1', 2, member)
        expect(engineChat.mock.calls[0][2]).toMatchObject({ author: { id: 'u-2', name: 'Ada', via: 'foreman' } })
        expect(recordMessageSent).toHaveBeenCalledWith('conv-1', member, expect.stringContaining('**APPROVED**'))
    })

    it('runs with the rights it is given instead of the actor’s, for someone the actor only stands in for', async () => {
        const admin = { kind: 'user', userId: 'u-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as const
        await replyAs(admin, { id: 'u-1', name: 'Paul (Telegram)' }, 'conv-1', { action: 'approve', toolCallId: 'call-1' }, { person: { callableAgentIds: ['box-mate'] }, privateSetup: true })
        const body = engineChat.mock.calls[0][2]
        expect(body).toMatchObject({ callableAgentIds: ['box-mate'], privateSetup: true })
        expect(body).not.toHaveProperty('permissions')
        expect(body).not.toHaveProperty('hubToken')
    })

    it('answers a card with conversations.answer and sends a message of its own with coworkers.use', async () => {
        vi.mocked(resolveAgentTarget).mockClear()
        await replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' })
        expect(resolveAgentTarget).toHaveBeenLastCalledWith('agent-1', 'conversations.answer', expect.anything())
        status = 'idle'
        await replyToConversation(ctx, 'conv-1', { action: 'reply', text: 'Now the Spanish one' })
        expect(resolveAgentTarget).toHaveBeenLastCalledWith('agent-1', 'coworkers.use', expect.anything())
    })

    it('leaves the card waiting when the role may not answer it', async () => {
        vi.mocked(resolveAgentTarget).mockRejectedValueOnce(new AuthorizationError('missingPermission'))
        vi.mocked(claimWaitingSession).mockClear()
        await expect(replyToConversation(ctx, 'conv-1', { action: 'approve', toolCallId: 'call-1' })).rejects.toBeInstanceOf(AuthorizationError)
        expect(claimWaitingSession).not.toHaveBeenCalled()
        expect(engineChat).not.toHaveBeenCalled()
    })
})

// RER-1510: the chat's own card still on screen after it was answered from the island, the inbox, a
// phone or by a teammate. The coworker went on and stopped on a new card: answering the old one again
// would run its action a second time.
describe('cardNoLongerWaits', () => {
    const member = { kind: 'user', userId: 'me', workspaceId: 7, role: 'member', boxScope: 'all' } as const
    const answered = (next: { role: string; parts: unknown[] }[] = []) => [...approvalCard('call-1'), { role: 'user', parts: [{ type: 'text', text: 'Here are my approval decisions: …' }] }, ...next]

    beforeEach(() => {
        status = 'awaiting_approval'
        transcript = approvalCard('call-1')
    })

    it('lets the answer to the card the conversation waits on through', async () => {
        expect(await cardNoLongerWaits('conv-1', 'call-1', member)).toBe(false)
    })

    it('stops the answer to a card the coworker moved past, onto a new card', async () => {
        transcript = answered(approvalCard('call-2'))
        expect(await cardNoLongerWaits('conv-1', 'call-1', member)).toBe(true)
    })

    it('stops the answer to a card answered once the run that followed ended', async () => {
        status = 'idle'
        transcript = answered([{ role: 'assistant', parts: [{ type: 'text', text: 'Sent.' }] }])
        expect(await cardNoLongerWaits('conv-1', 'call-1', member)).toBe(true)
    })

    it('lets through, while the run that asked it goes on, a card not stored yet', async () => {
        status = 'working'
        transcript = [{ role: 'user', parts: [{ type: 'text', text: 'Send the weekly report' }] }]
        expect(await cardNoLongerWaits('conv-1', 'call-1', member)).toBe(false)
    })

    it('stops the answer to a card a teammate answered while their run still goes on', async () => {
        status = 'working'
        transcript = answered()
        expect(await cardNoLongerWaits('conv-1', 'call-1', member)).toBe(true)
    })

    it('reads the last two turns as the member who answers', async () => {
        vi.mocked(readSessionLastTurns).mockClear()
        await cardNoLongerWaits('conv-1', 'call-1', member)
        expect(readSessionLastTurns).toHaveBeenCalledWith('conv-1', 2, member)
    })
})

describe('readConversationDecision', () => {
    const questionCard = (questions: unknown[]) => [{ role: 'assistant', parts: [{ type: 'tool-ask_user', toolCallId: 'call-q', input: { questions } }] }]

    beforeEach(() => {
        status = 'awaiting_approval'
        transcript = approvalCard('call-1')
    })

    it('offers Approve / Decline on a single approval', async () => {
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toEqual({ toolCallId: 'call-1', form: 'decide', choices: [] })
    })

    it('offers the options of a single question that takes one of them', async () => {
        status = 'awaiting_question'
        transcript = questionCard([{ question: 'Which plan?', options: [{ label: 'Pro' }, { label: 'Team' }] }])
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toEqual({ toolCallId: 'call-q', form: 'choose', choices: ['Pro', 'Team'] })
    })

    it('leaves to the conversation what is answered in words, in several picks or across several questions', async () => {
        status = 'awaiting_question'
        transcript = questionCard([{ question: 'Anything to add?' }])
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toBeNull()
        transcript = questionCard([{ question: 'Which days?', options: [{ label: 'Mon' }, { label: 'Tue' }], multiple: true }])
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toBeNull()
        transcript = questionCard([
            { question: 'Which plan?', options: [{ label: 'Pro' }] },
            { question: 'Which seat?', options: [{ label: 'Ana' }] },
        ])
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toBeNull()
    })

    it('offers nothing once the conversation no longer waits on a person', async () => {
        status = 'working'
        await expect(readConversationDecision(ctx, 'conv-1')).resolves.toBeNull()
    })

    it('reads as missing a conversation of someone else', async () => {
        await expect(readConversationDecision(ctx, 'elsewhere')).rejects.toBeInstanceOf(AuthorizationError)
    })
})
