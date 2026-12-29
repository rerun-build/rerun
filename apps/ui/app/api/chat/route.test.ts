import { actorFromContext, callableEngineAgentIds } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { createSessionRow, findGeneralSession, GeneralAlreadyOpenError, recordMessageSent, resolveAgentTarget, getExistingSession } from '@/app/api/_services/chat.service'
import { cardNoLongerWaits } from '@/app/api/_services/reply.service'
import { generateSessionTitle } from '@/lib/ai/generate-title'
import { embedTextShared } from '@/lib/services/embed'
import { buildInstallMessage } from '@/lib/chat/install-marker'
import * as engine from '@/lib/engine/client'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '@/lib/i18n/action-error'
import { emitReplyWebhook } from '@/lib/webhooks/hub-events'
import { POST } from './route'

vi.mock('@/lib/i18n/request-locale', () => ({ requestTimeZone: vi.fn(async () => 'Europe/Paris') }))
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string) => `fr:${key}`) }))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn().mockResolvedValue({ userId: 'me', workspace: { id: 7 }, authUser: { app_metadata: {}, user_metadata: {} } }) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => ({ name: 'Nordlys' }) }))
vi.mock('@/lib/services/embed', () => ({ embedTextShared: vi.fn().mockResolvedValue(null) }))
vi.mock('@/app/api/_auth/permissions', async () => {
    const access = await import('@/app/api/_auth/access')
    return { personRunParams: async (actor: never) => ({ callableAgentIds: await access.callableEngineAgentIds(actor) }), personRunIn: <T,>(person: T) => person }
})
vi.mock('@/app/api/_auth/access', () => ({ actorFromContext: vi.fn(() => ({ kind: 'user', userId: 'me', workspaceId: 7, role: 'member', boxScope: 'assigned' })), callableEngineAgentIds: vi.fn(), MissingPermissionError: class MissingPermissionError extends Error {} }))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ recordSessionParticipant: vi.fn(), recordSessionRead: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_services/chat.service')>()),
    resolveAgentTarget: vi.fn(),
    getExistingSession: vi.fn(),
    createSessionRow: vi.fn(),
    findGeneralSession: vi.fn(),
    recordMessageSent: vi.fn(),
}))
vi.mock('@/app/api/_services/reply.service', () => ({ cardNoLongerWaits: vi.fn().mockResolvedValue(false) }))
vi.mock('@/app/api/_services/session-preview.service', () => ({ recordSentMessage: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/ai/generate-title', () => ({ generateSessionTitle: vi.fn().mockResolvedValue('Title') }))
// The workspace of these tests runs on the Europe route: what reads its content goes there.
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'eu'), aiHelperOn: vi.fn(async () => true) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/client', () => ({ chat: vi.fn(), reconnectRun: vi.fn(), cancelRun: vi.fn().mockResolvedValue(undefined), supportsMessageEdit: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/webhooks/hub-events')>()), emitReplyWebhook: vi.fn(async () => {}) }))

const busy = () => Response.json({ runId: 'run-1', startedAt: null }, { status: 409 })
const streaming = (runId: string, sessionId = 'engine-session') => new Response('data: {}\n\n', { headers: { 'Content-Type': 'text/event-stream', 'x-run-id': runId, 'x-session-id': sessionId } })

const SESSION = '4dfbb571-8f9a-4ff2-810c-11e414cb8569'

function request(body: Record<string, unknown>) {
    return new Request('https://rerun.test/api/chat', { method: 'POST', body: JSON.stringify({ agentId: 'agent', sessionId: SESSION, text: 'ship it', ...body }) })
}

// The route sleeps between retries; without fake timers the queued cases would take 25 seconds.
async function settle(response: Promise<Response>): Promise<Response> {
    await vi.runAllTimersAsync()
    return response
}

describe('POST /api/chat', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.useFakeTimers()
        withServiceRole(fakeSupabase())
        vi.mocked(resolveAgentTarget).mockResolvedValue({ engineAgentId: 'engine-agent', conn: { baseUrl: 'https://engine.test', apiKey: null } })
        vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'agent', engineSessionId: 'engine-session', archived: false, formerGeneral: false })
        vi.mocked(callableEngineAgentIds).mockResolvedValue(undefined)
        vi.mocked(engine.supportsMessageEdit).mockResolvedValue(true)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    // A coworker switched off, or inactive for want of a slot, says so in the person's language rather
    // than passing for one that does not exist.
    it('answers why the coworker cannot be talked to', async () => {
        vi.mocked(resolveAgentTarget).mockRejectedValue(new AppError('coworkerInactiveNoSlot'))

        const response = await POST(request({}))

        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({ error: 'fr:coworkerInactiveNoSlot', code: 'coworkerInactiveNoSlot' })
        expect(engine.chat).not.toHaveBeenCalled()
    })

    it('answers a coworker out of reach as one that does not exist', async () => {
        vi.mocked(resolveAgentTarget).mockRejectedValue(new AuthorizationError('coworkerNotFound'))

        const response = await POST(request({}))

        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({ error: 'Coworker not configured or not found' })
    })

    it('answers not found, without a lookup, for an engine session id sent as the conversation', async () => {
        const response = await POST(request({ sessionId: '3ovpbq4znpvo17t1in2bs' }))

        expect(response.status).toBe(404)
        expect(getExistingSession).not.toHaveBeenCalled()
        expect(embedTextShared).not.toHaveBeenCalled()
        expect(engine.chat).not.toHaveBeenCalled()
    })

    it('hands the caller it read once to the checks on the coworker and on the conversation', async () => {
        vi.mocked(engine.chat).mockImplementation(async () => streaming('run-1'))

        await settle(POST(request({})))

        const actor = { kind: 'user', userId: 'me', workspaceId: 7, role: 'member', boxScope: 'assigned' }
        expect(resolveAgentTarget).toHaveBeenCalledWith('agent', 'coworkers.use', actor)
        expect(getExistingSession).toHaveBeenCalledWith(SESSION, actor)
    })

    it('asks for the embedding of the message as it comes in, for the recall the coworker runs before its model', async () => {
        vi.mocked(engine.chat).mockImplementation(async () => streaming('run-1'))

        await settle(POST(request({})))

        expect(embedTextShared).toHaveBeenCalledWith(7, 'ship it')
    })

    it('sends the message even when that embedding fails', async () => {
        vi.mocked(embedTextShared).mockRejectedValueOnce(new Error('provider away'))
        vi.mocked(engine.chat).mockImplementation(async () => streaming('run-1'))

        expect((await settle(POST(request({})))).status).toBe(200)
    })

    it('hands a queued message back rather than tailing the run holding the conversation', async () => {
        vi.mocked(engine.chat).mockImplementation(async () => busy())

        const response = await settle(POST(request({ queued: true })))

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({ error: 'run_in_flight', runId: 'run-1' })
        expect(engine.reconnectRun).not.toHaveBeenCalled()
        expect(vi.mocked(engine.chat).mock.calls.length).toBeGreaterThan(1)
    })

    it('sends a queued message as soon as the engine releases the session', async () => {
        vi.mocked(engine.chat).mockImplementationOnce(async () => busy()).mockImplementationOnce(async () => streaming('run-2'))

        const response = await settle(POST(request({ queued: true })))

        expect(response.status).toBe(200)
        expect(response.headers.get('X-Run-Id')).toBe('run-2')
        expect(engine.chat).toHaveBeenCalledTimes(2)
    })

    it('still tails the run in flight for a message that was not queued', async () => {
        vi.mocked(engine.chat).mockImplementation(async () => busy())
        vi.mocked(engine.reconnectRun).mockResolvedValue(streaming('run-1'))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(200)
        expect(response.headers.get('X-Run-Id')).toBe('run-1')
        expect(engine.chat).toHaveBeenCalledTimes(1)
        expect(engine.reconnectRun).toHaveBeenCalledOnce()
    })

    it('refuses a message to an archived thread before the engine sees it', async () => {
        vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'agent', engineSessionId: 'engine-session', archived: true, formerGeneral: false })
        const res = await POST(request({}))
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ error: 'session_archived' })
        expect(engine.chat).not.toHaveBeenCalled()
    })

    // RER-1510: a card answered from the island, the inbox, a phone or by a teammate stayed on screen in
    // the chat, and answering it there ran its action a second time.
    describe('an answer sent from a card', () => {
        const answer = { text: 'Here are my approval decisions:\n\n1. **APPROVED** — Send the weekly report', answering: 'call-1' }

        it('refuses an answer to a card the conversation no longer waits on, before the engine sees it', async () => {
            vi.mocked(cardNoLongerWaits).mockResolvedValueOnce(true)

            const res = await settle(POST(request(answer)))

            expect(res.status).toBe(409)
            expect(await res.json()).toEqual({ error: 'request_already_answered' })
            expect(cardNoLongerWaits).toHaveBeenCalledWith(SESSION, 'call-1', expect.objectContaining({ userId: 'me' }))
            expect(engine.chat).not.toHaveBeenCalled()
        })

        it('sends the answer to the card the conversation waits on', async () => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-4'))

            expect((await settle(POST(request(answer)))).status).toBe(200)
            expect(engine.chat).toHaveBeenCalledOnce()
        })

        it('reads nothing more for a message that names no card: older apps, the island, a reply asked again', async () => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-5'))

            await settle(POST(request({ text: answer.text })))
            await settle(POST(request({ ...answer, replaceFrom: 'engine-row-1' })))

            expect(cardNoLongerWaits).not.toHaveBeenCalled()
            expect(engine.chat).toHaveBeenCalledTimes(2)
        })

        // RER-1775: the webhook names only a card the route checked.
        it('names the card it checked to the webhook of the answer', async () => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-6'))

            await settle(POST(request(answer)))

            expect(emitReplyWebhook).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'call-1' }))
        })

        it('names no card for a reply asked again, which skips the check', async () => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-7'))

            await settle(POST(request({ ...answer, replaceFrom: 'engine-row-1' })))

            expect(emitReplyWebhook).toHaveBeenCalledWith(expect.objectContaining({ requestId: null, source: 'chat' }))
        })

        it('names no card for an answer taken to a General reset meanwhile', async () => {
            vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'agent', engineSessionId: 'engine-session', archived: true, formerGeneral: true })
            vi.mocked(findGeneralSession).mockResolvedValue({ id: 'general-row', engineSessionId: 'engine-general' })
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-8', 'engine-general'))

            await settle(POST(request(answer)))

            expect(cardNoLongerWaits).not.toHaveBeenCalled()
            expect(emitReplyWebhook).toHaveBeenCalledWith(expect.objectContaining({ engineSessionId: 'engine-general', requestId: null }))
        })
    })

    it('hands the engine the coworkers the author reaches', async () => {
        vi.mocked(callableEngineAgentIds).mockResolvedValue(['engine-agent', 'engine-other'])
        vi.mocked(engine.chat).mockImplementation(async () => streaming('run-3'))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(200)
        expect(vi.mocked(engine.chat).mock.calls[0][2]).toMatchObject({ callableAgentIds: ['engine-agent', 'engine-other'] })
    })

    it('hands the engine the reasoning effort picked with the model, and drops one it does not know', async () => {
        vi.mocked(engine.chat).mockImplementation(async () => streaming('run-4'))

        await settle(POST(request({ connectionId: 'claude-1', model: 'claude-opus-5-5', effort: 'high' })))
        await settle(POST(request({ connectionId: 'claude-1', model: 'claude-opus-5-5', effort: null })))
        await settle(POST(request({ connectionId: 'claude-1', model: 'claude-opus-5-5', effort: 'extreme' })))
        await settle(POST(request({})))

        const sent = vi.mocked(engine.chat).mock.calls.map(call => call[2])
        expect(sent[0]).toMatchObject({ model: 'claude-opus-5-5', effort: 'high' })
        expect(sent[1]).toMatchObject({ effort: null })
        expect(sent[2].effort).toBeUndefined()
        // Nothing picked: the body the engine gets is the one it got before the setting existed.
        expect(JSON.parse(JSON.stringify(sent[3]))).not.toHaveProperty('effort')
    })

    it('refuses the send when what the author reaches cannot be read, rather than opening every coworker', async () => {
        vi.mocked(callableEngineAgentIds).mockRejectedValue(new Error('database down'))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(502)
        expect(engine.chat).not.toHaveBeenCalled()
    })

    it('refuses a conversation of another coworker without reaching the engine', async () => {
        vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'other-agent', engineSessionId: 'other-engine-session', archived: false, formerGeneral: false })

        const response = await settle(POST(request({})))

        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ error: 'session_not_found' })
        expect(engine.chat).not.toHaveBeenCalled()
    })

    it('answers not found for a conversation the caller cannot reach, as for one that does not exist', async () => {
        vi.mocked(getExistingSession).mockRejectedValue(new AuthorizationError('sessionNotFound'))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ error: 'session_not_found' })
        expect(engine.chat).not.toHaveBeenCalled()
    })

    it('still answers a 500 when the conversation could not be read at all', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(getExistingSession).mockRejectedValue(new Error('connection reset'))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(500)
        expect(await response.json()).toEqual({ error: 'Failed to resolve session' })
        expect(log).toHaveBeenCalled()
        expect(engine.chat).not.toHaveBeenCalled()
        log.mockRestore()
    })

    it('answers the engine refusing a session it does not hold with the same code, not its raw text', async () => {
        vi.mocked(engine.chat).mockResolvedValue(Response.json({ error: 'session not found for this agent' }, { status: 404 }))

        const response = await settle(POST(request({})))

        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ error: 'session_not_found' })
    })

    describe('replacing a message', () => {
        it('hands the engine the row the message replaces, without the prefix of the transcript', async () => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-edit'))

            const response = await settle(POST(request({ text: 'ship it today', replaceFrom: 'engine-row-1' })))

            expect(response.status).toBe(200)
            expect(vi.mocked(engine.chat).mock.calls[0][2]).toMatchObject({ sessionId: 'engine-session', message: 'ship it today', replaceFrom: 'row-1' })
        })

        it('refuses an id the transcript never gave, or one with no conversation, without reaching the engine', async () => {
            expect((await settle(POST(request({ replaceFrom: 'streamed-1' })))).status).toBe(404)
            expect((await settle(POST(request({ sessionId: undefined, replaceFrom: 'engine-row-1' })))).status).toBe(404)
            expect(engine.chat).not.toHaveBeenCalled()
        })

        it('answers engine_outdated on a machine that would only append', async () => {
            vi.mocked(engine.supportsMessageEdit).mockResolvedValue(false)

            const response = await settle(POST(request({ replaceFrom: 'engine-row-1' })))

            expect(response.status).toBe(409)
            expect(await response.json()).toEqual({ error: 'engine_outdated' })
            expect(engine.chat).not.toHaveBeenCalled()
        })

        it('answers message_not_found when the engine no longer holds the message', async () => {
            vi.mocked(engine.chat).mockResolvedValue(Response.json({ error: 'message not found', code: 'message_not_found' }, { status: 404 }))

            const response = await settle(POST(request({ replaceFrom: 'engine-row-1' })))

            expect(response.status).toBe(404)
            expect(await response.json()).toEqual({ error: 'message_not_found' })
        })
    })

    describe('General', () => {
        beforeEach(() => {
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-4'))
            vi.mocked(createSessionRow).mockResolvedValue('general-row')
            vi.mocked(findGeneralSession).mockResolvedValue(null)
        })

        it('opens the coworker\'s General on the first message, under its fixed name', async () => {
            const response = await settle(POST(request({ sessionId: undefined, kind: 'general' })))

            expect(response.status).toBe(200)
            expect(response.headers.get('X-Session-Id')).toBe('general-row')
            expect(createSessionRow).toHaveBeenCalledWith('agent', 'engine-session', 'ship it', null, undefined, 'general', 'ship it')
            expect(generateSessionTitle).not.toHaveBeenCalled()
        })

        it('continues the General another tab already opened rather than creating a second one', async () => {
            vi.mocked(findGeneralSession).mockResolvedValue({ id: 'general-row', engineSessionId: 'engine-general' })
            vi.mocked(getExistingSession).mockResolvedValue({ sessionId: 'general-row', agentId: 'agent', engineSessionId: 'engine-general', archived: false, formerGeneral: false })
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-4', 'engine-general'))

            const response = await settle(POST(request({ sessionId: undefined, kind: 'general' })))

            expect(response.status).toBe(200)
            expect(response.headers.get('X-Session-Id')).toBe('general-row')
            expect(vi.mocked(engine.chat).mock.calls[0][2]).toMatchObject({ sessionId: 'engine-general' })
            expect(createSessionRow).not.toHaveBeenCalled()
        })

        it('takes a message sent to a General reset meanwhile to the General of now', async () => {
            vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'agent', engineSessionId: 'engine-session', archived: true, formerGeneral: true })
            vi.mocked(findGeneralSession).mockResolvedValue({ id: 'general-row', engineSessionId: 'engine-general' })
            vi.mocked(engine.chat).mockImplementation(async () => streaming('run-4', 'engine-general'))

            const response = await settle(POST(request({})))

            expect(response.status).toBe(200)
            expect(response.headers.get('X-Session-Id')).toBe('general-row')
            expect(vi.mocked(engine.chat).mock.calls[0][2]).toMatchObject({ sessionId: 'engine-general' })
            expect(createSessionRow).not.toHaveBeenCalled()
        })

        it('opens a new General for a message sent to a General reset meanwhile, when none was opened since', async () => {
            vi.mocked(getExistingSession).mockResolvedValue({ sessionId: SESSION, agentId: 'agent', engineSessionId: 'engine-session', archived: true, formerGeneral: true })

            const response = await settle(POST(request({})))

            expect(response.status).toBe(200)
            expect(response.headers.get('X-Session-Id')).toBe('general-row')
            expect(createSessionRow).toHaveBeenCalledWith('agent', 'engine-session', 'ship it', null, undefined, 'general', 'ship it')
        })

        it('starts over on the General another tab opened between the lookup and the insert', async () => {
            vi.mocked(createSessionRow).mockRejectedValue(new GeneralAlreadyOpenError({ id: 'general-row', engineSessionId: 'engine-general' }))
            vi.mocked(engine.chat).mockImplementationOnce(async () => streaming('run-4', 'engine-orphan')).mockImplementationOnce(async () => streaming('run-5', 'engine-general'))

            const response = await settle(POST(request({ sessionId: undefined, kind: 'general' })))

            expect(response.status).toBe(200)
            expect(response.headers.get('X-Session-Id')).toBe('general-row')
            expect(response.headers.get('X-Run-Id')).toBe('run-5')
            expect(vi.mocked(engine.chat).mock.calls.map(call => call[2].sessionId)).toEqual([undefined, 'engine-general'])
            expect(engine.cancelRun).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'run-4')
            expect(createSessionRow).toHaveBeenCalledTimes(1)
        })

        it('hands the message back when the General that won is still answering the other tab', async () => {
            vi.mocked(createSessionRow).mockRejectedValue(new GeneralAlreadyOpenError({ id: 'general-row', engineSessionId: 'engine-general' }))
            vi.mocked(engine.chat).mockImplementationOnce(async () => streaming('run-4', 'engine-orphan')).mockImplementationOnce(async () => busy())

            const response = await settle(POST(request({ sessionId: undefined, kind: 'general' })))

            expect(response.status).toBe(409)
            expect(await response.json()).toMatchObject({ error: 'run_in_flight', runId: 'run-1' })
            expect(engine.reconnectRun).not.toHaveBeenCalled()
            expect(engine.cancelRun).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'run-4')
        })

        it('names a thread after its first message, as before, and keeps that message for General', async () => {
            const response = await settle(POST(request({ sessionId: undefined })))

            expect(response.status).toBe(200)
            expect(createSessionRow).toHaveBeenCalledWith('agent', 'engine-session', 'ship it', null, undefined, 'thread', 'ship it')
            expect(generateSessionTitle).toHaveBeenCalledWith('ship it', 'eu')
        })

        it('writes the generated title only on a thread still named after its first message', async () => {
            const db = fakeSupabase()
            withServiceRole(db)

            await settle(POST(request({ sessionId: undefined })))

            const [write] = db.writes('sessions')
            expect(write.payload).toEqual({ title: 'Title' })
            expect(write.filters.filter(call => call.method === 'eq').map(call => call.args)).toEqual([
                ['id', 'general-row'],
                ['title', 'ship it'],
            ])
        })

        it('keeps the first message as the title when the model writes none', async () => {
            const db = fakeSupabase()
            withServiceRole(db)
            vi.mocked(generateSessionTitle).mockResolvedValueOnce('')

            await settle(POST(request({ sessionId: undefined })))
            await vi.runAllTimersAsync()

            expect(generateSessionTitle).toHaveBeenCalledWith('ship it', 'eu')
            expect(db.writes('sessions')).toEqual([])
        })
    })

    describe('preview of the last message', () => {
        it('keeps what the person sent on their conversation, for the list of coworkers', async () => {
            vi.mocked(engine.chat).mockResolvedValue(streaming('run-3'))

            const response = await settle(POST(request({})))

            expect(response.status).toBe(200)
            expect(recordMessageSent).toHaveBeenCalledWith(SESSION, expect.objectContaining({ userId: 'me' }), 'ship it')
        })

        it('signs what the team of the organization sends with its brand, and keeps who sent it to the hub', async () => {
            vi.mocked(engine.chat).mockResolvedValue(streaming('run-5'))
            vi.mocked(requireWorkspaceContext).mockResolvedValueOnce({ userId: 'staff', organizationStaff: true, workspace: { id: 7 }, authUser: { app_metadata: {}, user_metadata: { full_name: 'Solveig Staff' } } } as never)
            vi.mocked(actorFromContext).mockReturnValueOnce({ kind: 'user', userId: 'staff', workspaceId: 7, role: 'admin', boxScope: 'all', organizationStaff: true })

            await settle(POST(request({})))

            expect(vi.mocked(engine.chat).mock.calls[0][2].author).toEqual({ id: 'organization', name: 'Nordlys' })
            expect(recordMessageSent).toHaveBeenCalledWith(SESSION, expect.objectContaining({ userId: 'staff', organizationStaff: true }), 'ship it')
        })

        it('keeps nothing of an install, which opens with its guide', async () => {
            vi.mocked(engine.chat).mockResolvedValue(streaming('run-4'))
            vi.mocked(createSessionRow).mockResolvedValue('new-session')

            await settle(POST(request({ sessionId: undefined, text: buildInstallMessage('Set up the coworker', 'Scout') })))

            expect(recordMessageSent).toHaveBeenCalledWith('new-session', expect.objectContaining({ userId: 'me' }), null)
        })

        it('keeps nothing when the engine refuses the message', async () => {
            vi.mocked(engine.chat).mockResolvedValue(new Response('boom', { status: 500 }))

            const response = await settle(POST(request({})))

            expect(response.status).toBe(502)
            expect(recordMessageSent).not.toHaveBeenCalled()
        })
    })
})
