// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { ATTACHMENT, BAKERIES, CHIEF_GRACE, CHIEF_MINE, DIGEST, ELSEWHERE, FOR_GRACE, engine, resetConversationsContract, run, state, transcript } from './conversations-contract.harness'
import { MESSAGE_PAGE_TURNS, mobileApi, TRANSCRIPT_UPDATED_AT_HEADER } from '@rerun/contracts'
import { beforeEach, describe, expect, it } from 'vitest'

import { pageOfMessages } from '@/lib/engine/message-page'
import { callRoute, expectContract } from '@/test/mobile-contract'

describe('a conversation in the mobile app', () => {
    beforeEach(resetConversationsContract)

    describe('the transcript', () => {
        it('reads the engine transcript as the app renders it', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/messages/route')
            const messages = (await expectContract(mobileApi.getConversationMessages, await callRoute(GET, mobileApi.getConversationMessages, { params: { id: BAKERIES } }))) as { id: string; role: string; parts: Record<string, unknown>[]; metadata?: Record<string, unknown> }[]

            expect(engine.getSessionMessages).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries')
            expect(messages.map(message => [message.id, message.role])).toEqual([
                ['engine-msg-u1', 'user'],
                ['engine-msg-a1', 'assistant'],
                ['engine-msg-a2', 'assistant'],
            ])

            const [question, answer, followUp] = messages
            expect(question.parts).toEqual([{ type: 'text', text: 'Find bakeries in Lyon that are not in this list yet.' }])
            expect(question.metadata).toEqual({ createdAt: '2026-11-19T08:38:00.000Z', authorId: 'user-ada', attachments: [{ name: 'prospects.csv', path: ATTACHMENT, mediaType: 'text/csv' }] })

            expect(answer.parts.map(part => part.type)).toEqual(['data-provider-switch', 'text', 'tool-fs_read', 'tool-web_search', 'tool-linkup_fetch'])
            const [providerSwitch, , read, search, fetch] = answer.parts
            expect(providerSwitch.data).toMatchObject({ kind: 'switch', to: { provider: 'openrouter', name: 'OpenRouter' } })
            expect(read).toMatchObject({ toolCallId: 'call-read', state: 'output-available', output: { truncated: true } })
            expect(search).toMatchObject({ toolCallId: 'call-search', state: 'output-available', output: { type: 'json', value: { results: [{ title: 'Boulangerie Saint-Louis' }] } } })
            expect(fetch).toMatchObject({ toolCallId: 'call-fetch', state: 'output-error', errorText: 'Timed out after 30s' })
            expect(answer.metadata).toEqual({ createdAt: '2026-11-19T08:38:05.000Z' })

            expect(followUp.parts).toEqual([
                { type: 'text', text: 'Boulangerie Saint-Louis is not in your list yet.' },
                { type: 'tool-suggest_replies', toolCallId: 'call-replies', toolName: 'suggest_replies', state: 'input-available', input: { replies: ['Find 20 more', 'Add it to the sheet'] } },
            ])
        })

        it('answers 404 for a conversation of another workspace', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/messages/route')
            const res = await callRoute(GET, mobileApi.getConversationMessages, { params: { id: ELSEWHERE } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.getConversationMessages, res, 404)
            expect(engine.getSessionMessages).not.toHaveBeenCalled()
        })

        it('answers 502 when the Box does not answer', async () => {
            engine.getSessionMessages.mockRejectedValue(new TypeError('fetch failed'))
            const { GET } = await import('@/app/api/v1/conversations/[id]/messages/route')
            const res = await callRoute(GET, mobileApi.getConversationMessages, { params: { id: BAKERIES } })
            expect(res.status).toBe(502)
            expect(await expectContract(mobileApi.getConversationMessages, res, 502)).toMatchObject({ error: 'The Box did not answer. Try again in a moment.' })
        })

        it('answers 304 without a body when the app still holds the transcript', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/messages/route')
            const first = await callRoute(GET, mobileApi.getConversationMessages, { params: { id: BAKERIES } })
            await expectContract(mobileApi.getConversationMessages, first)
            const etag = first.headers.get('etag') ?? ''
            const again = await callRoute(GET, mobileApi.getConversationMessages, { params: { id: BAKERIES }, headers: { 'if-none-match': etag } })
            expect(again.status).toBe(304)
            expect(await expectContract(mobileApi.getConversationMessages, again)).toBeUndefined()
            expect(again.headers.get('etag')).toBe(etag)
        })
    })

    describe('the transcript, a page at a time', () => {
        it('opens on its last turns, with the version of the conversation it was read at', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            const res = await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES } })
            const page = (await expectContract(mobileApi.getConversationPage, res)) as { messages: { id: string }[]; olderCursor: string | null; from: string | null }

            expect(engine.getSessionMessagePage).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries', { turns: MESSAGE_PAGE_TURNS })
            expect(engine.getSessionMessages).not.toHaveBeenCalled()
            expect(page.messages.map(message => message.id)).toEqual(['engine-msg-u1', 'engine-msg-a1', 'engine-msg-a2'])
            expect(page).toMatchObject({ olderCursor: null, from: null })
            expect(res.headers.get(TRANSCRIPT_UPDATED_AT_HEADER)).toBe('2026-11-19T08:40:00.000Z')
        })

        it('carries what the context gauge reads: the last finished run and what every run spent', async () => {
            engine.listRuns.mockResolvedValue([run({ id: 'run-1', status: 'done', totalTokens: 9_000, usageJson: JSON.stringify({ totalTokens: 9_000, context: { usedTokens: 41_000, maxTokens: 400_000 } }) }), run({ id: 'run-2', status: 'error', totalTokens: 1_000, startedAt: '2026-11-19T08:38:00.000Z' })])
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            const page = (await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES } }))) as { usage: unknown }

            expect(page.usage).toEqual({ usage: { totalTokens: 9_000, context: { usedTokens: 41_000, maxTokens: 400_000 } }, provider: 'openrouter', model: 'openai/gpt-5', conversationTokens: 10_000 })
        })

        it('reads only what follows the last message of the user the app holds', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            const page = (await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES }, query: { from: 'engine-msg-u1' } }))) as { messages: { id: string }[]; from: string | null }

            expect(engine.getSessionMessagePage).toHaveBeenCalledWith(expect.anything(), 'scout', 'eng-bakeries', { from: 'msg-u1' })
            expect(page.from).toBe('engine-msg-u1')
            expect(page.messages.map(message => message.id)).toEqual(['engine-msg-u1', 'engine-msg-a1', 'engine-msg-a2'])
        })

        it('hands every reaction of the conversation by message, for the messages the app holds above the page', async () => {
            engine.getSessionMessagePage.mockImplementationOnce(async (_conn, _agent, _session, query) => ({ ...pageOfMessages(transcript, query)!, reactions: { 'msg-older': [{ emoji: '🇫🇷', memberIds: ['user-ada'] }] } }))
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            const page = await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES }, query: { from: 'engine-msg-u1' } }))
            expect(page).toMatchObject({ reactions: { 'engine-msg-older': [{ emoji: '🇫🇷', memberIds: ['user-ada'] }] } })
        })

        it('reads the turns before the first message the app holds, and answers 404 once it is gone', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            const page = (await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES }, query: { before: 'engine-msg-a1' } }))) as { messages: { id: string }[]; olderCursor: string | null }
            expect(engine.getSessionMessagePage).toHaveBeenCalledWith(expect.anything(), 'scout', 'eng-bakeries', { turns: MESSAGE_PAGE_TURNS, before: 'msg-a1' })
            expect(page.messages.map(message => message.id)).toEqual(['engine-msg-u1'])
            expect(page.olderCursor).toBeNull()

            const gone = await callRoute(GET, mobileApi.getConversationPage, { params: { id: BAKERIES }, query: { before: 'engine-msg-gone' } })
            await expectContract(mobileApi.getConversationPage, gone, 404)
        })

        it("reads a conversation of the Chief of Staff the same way, for the member who holds it alone", async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: CHIEF_MINE } }))
            expect(engine.getSessionMessagePage).toHaveBeenCalledWith(expect.anything(), 'foreman', 'eng-chief-ada', { turns: MESSAGE_PAGE_TURNS })

            await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: CHIEF_GRACE } }), 404)
        })

        it('answers 404 for a conversation of another workspace', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/page/route')
            await expectContract(mobileApi.getConversationPage, await callRoute(GET, mobileApi.getConversationPage, { params: { id: ELSEWHERE } }), 404)
            expect(engine.getSessionMessagePage).not.toHaveBeenCalled()
        })
    })

    describe('the run', () => {
        it('names the run still going in the conversation', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/active-run/route')
            expect(await expectContract(mobileApi.getActiveRun, await callRoute(GET, mobileApi.getActiveRun, { params: { id: BAKERIES } }))).toEqual({ runId: 'run-2', lastError: null, startedAt: '2026-11-19T08:38:00.000Z', underWay: true })
        })

        it.each([
            ['has made no call yet', 0, false],
            ['made a call before its first step ended', 1, true],
        ])('says whether a run is under way when it %s', async (_name, toolCallCount, underWay) => {
            engine.listRuns.mockResolvedValue([run({ id: 'run-2', status: 'running', stepCount: 0 })])
            engine.getRun.mockResolvedValue({ ...run({ id: 'run-2', status: 'running', stepCount: 0 }), toolCallCount })
            const { GET } = await import('@/app/api/v1/conversations/[id]/active-run/route')
            expect(await expectContract(mobileApi.getActiveRun, await callRoute(GET, mobileApi.getActiveRun, { params: { id: BAKERIES } }))).toMatchObject({ runId: 'run-2', underWay })
        })

        it('answers null when nothing runs', async () => {
            engine.listRuns.mockResolvedValue([run({ id: 'run-1', status: 'done' })])
            const { GET } = await import('@/app/api/v1/conversations/[id]/active-run/route')
            expect(await expectContract(mobileApi.getActiveRun, await callRoute(GET, mobileApi.getActiveRun, { params: { id: BAKERIES } }))).toEqual({ runId: null, lastError: null })
        })

        it('gives the error the newest run stopped on, for the app to show it on opening', async () => {
            engine.listRuns.mockResolvedValue([run({ id: 'run-1', status: 'done' }), run({ id: 'run-2', status: 'error', error: ' Hit 5-hour usage limit ', startedAt: '2026-11-19T08:38:00.000Z' })])
            const { GET } = await import('@/app/api/v1/conversations/[id]/active-run/route')
            expect(await expectContract(mobileApi.getActiveRun, await callRoute(GET, mobileApi.getActiveRun, { params: { id: BAKERIES } }))).toEqual({ runId: null, lastError: 'Hit 5-hour usage limit' })
        })

        it('stops every run of the conversation and leaves it idle', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/stop/route')
            await expectContract(mobileApi.stopConversation, await callRoute(POST, mobileApi.stopConversation, { params: { id: BAKERIES } }))
            expect(engine.cancelRun).toHaveBeenCalledTimes(1)
            expect(engine.cancelRun).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'run-2')
            expect(state.db?.writes('sessions')).toEqual([{ method: 'update', payload: { status: 'idle' }, filters: [{ table: 'sessions', method: 'eq', args: ['id', BAKERIES] }] }])
        })

        it('answers 502 and leaves the conversation working when the engine did not confirm the run stopped', async () => {
            engine.cancelRun.mockRejectedValue(new Error('The operation was aborted due to timeout'))
            const { POST } = await import('@/app/api/v1/conversations/[id]/stop/route')
            const res = await callRoute(POST, mobileApi.stopConversation, { params: { id: BAKERIES } })
            expect(res.status).toBe(502)
            expect(await expectContract(mobileApi.stopConversation, res, 502)).toMatchObject({ code: 'boxDidNotAnswer' })
            expect(state.db?.writes('sessions')).toEqual([])
        })

        it('approves from a push the card it names, and refuses it once it no longer waits', async () => {
            const waiting: Awaited<ReturnType<typeof engine.getSessionMessages>> = [
                { id: 'msg-g1', sessionId: 'eng-grace', role: 'assistant', contentJson: JSON.stringify([{ type: 'text', text: 'Ready to send.' }, { type: 'tool-call', toolCallId: 'call-grace', toolName: 'request_approval', input: { approvals: [{ action: 'Send the Q4 deck to the board' }] } }]), toolCallsJson: null, authorId: null, createdAt: '2026-11-19T06:00:00.000Z' },
            ]
            engine.getSessionMessages.mockResolvedValue(waiting)
            engine.getSessionMessagePage.mockImplementation(async (_conn, _agent, _session, query) => pageOfMessages(waiting, query))
            engine.chat.mockResolvedValue(new Response('data: {}\n\n', { headers: { 'x-run-id': 'run-grace' } }))
            const { POST } = await import('@/app/api/v1/conversations/[id]/reply/route')
            expect(await expectContract(mobileApi.replyToConversation, await callRoute(POST, mobileApi.replyToConversation, { params: { id: FOR_GRACE }, body: { action: 'approve', toolCallId: 'call-grace' } }))).toEqual({ runId: 'run-grace' })
            expect(engine.chat.mock.calls[0][2]).toMatchObject({ sessionId: 'eng-grace', message: expect.stringContaining('1. **APPROVED** — Send the Q4 deck to the board') })
            expect(state.db?.writes('sessions')[0]).toMatchObject({ method: 'update', payload: { status: 'working' }, filters: expect.arrayContaining([expect.objectContaining({ method: 'eq', args: ['status', 'awaiting_approval'] })]) })
            expect(await expectContract(mobileApi.replyToConversation, await callRoute(POST, mobileApi.replyToConversation, { params: { id: FOR_GRACE }, body: { action: 'deny', toolCallId: 'call-older' } }), 409)).toMatchObject({ code: 'requestAlreadyAnswered' })
        })

        it('clears the heads-up or the error the person read, and only that conversation', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/acknowledge/route')
            await expectContract(mobileApi.acknowledgeConversation, await callRoute(POST, mobileApi.acknowledgeConversation, { params: { id: DIGEST } }))
            expect(state.db?.writes('sessions')).toEqual([
                {
                    method: 'update',
                    payload: { status: 'idle' },
                    filters: [
                        { table: 'sessions', method: 'eq', args: ['id', DIGEST] },
                        { table: 'sessions', method: 'in', args: ['status', ['awaiting_ack', 'error']] },
                        { table: 'sessions', method: 'select', args: ['id'] },
                    ],
                },
            ])
        })

        it('answers 404 when the conversation to stop is not the caller’s', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/stop/route')
            const res = await callRoute(POST, mobileApi.stopConversation, { params: { id: ELSEWHERE } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.stopConversation, res, 404)
            expect(engine.cancelRun).not.toHaveBeenCalled()
        })
    })
})
