// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { AGENT, BAKERIES, CHIEF_GRACE, DIGEST, ELSEWHERE, PRICING, type Row, agentInBox, engine, notifications, resetConversationsContract, sessions, state, tables, transcript } from './conversations-contract.harness'
import { CONVERSATION_TITLE_MAX, mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EngineRequestError } from '@/lib/engine/client'
import type { EngineRun } from '@/lib/engine/types'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, keeps, tableResolver, writeMethodOf } from '@/test/supabase-fake'

describe('a conversation in the mobile app', () => {
    beforeEach(resetConversationsContract)

    describe('renaming it', () => {
        const GENERAL = '17c635ef-36e8-4709-8a2b-c5d6e7f8091b'
        const withGeneral = [...sessions, { id: GENERAL, agent_id: AGENT, engine_session_id: 'eng-general', title: 'General', status: 'idle', kind: 'general', source: 'dashboard', updated_at: '2026-11-19T05:00:00.000Z', agent: agentInBox }] as const

        // The update hands back the rows its filters kept, as PostgREST does: none for General.
        beforeEach(() => {
            const doneForBoth: Row<'notifications'> = { id: 'n-pricing-done', agent_id: AGENT, engine_session_id: 'eng-pricing', kind: 'done', message: 'Quote sent.', recipients: { 'user-ada': 'mine', 'user-grace': 'followed' }, created_at: '2026-11-19T08:35:00.000Z' }
            const rows = tableResolver({ ...tables, sessions: withGeneral, notifications: [...notifications, doneForBoth] })
            const db = fakeSupabase((table, calls) => {
                if (table === 'sessions' && writeMethodOf(calls) === 'update') return { data: withGeneral.filter(row => calls.every(call => keeps(row, call))).map(row => ({ id: row.id })) }
                return rows(table, calls)
            })
            state.db = db
            state.ctx = contractContext(db)
        })

        const rename = async (id: string, title: string) => {
            const { PATCH } = await import('@/app/api/v1/conversations/[id]/route')
            return callRoute(PATCH, mobileApi.renameConversation, { params: { id }, body: { title } })
        }

        it('gives a thread the name typed, trimmed and cut to the longest a title may be', async () => {
            expect(await expectContract(mobileApi.renameConversation, await rename(BAKERIES, '  Bakeries to call  '))).toBeUndefined()
            await expectContract(mobileApi.renameConversation, await rename(PRICING, 'x'.repeat(120)))
            expect(state.db?.writes('sessions')).toEqual([
                { method: 'update', payload: { title: 'Bakeries to call' }, filters: [{ table: 'sessions', method: 'eq', args: ['id', BAKERIES] }, { table: 'sessions', method: 'eq', args: ['kind', 'thread'] }, { table: 'sessions', method: 'select', args: ['id'] }] },
                { method: 'update', payload: { title: 'x'.repeat(CONVERSATION_TITLE_MAX) }, filters: [{ table: 'sessions', method: 'eq', args: ['id', PRICING] }, { table: 'sessions', method: 'eq', args: ['kind', 'thread'] }, { table: 'sessions', method: 'select', args: ['id'] }] },
            ])
        })

        it('answers 409 on General, which keeps its name', async () => {
            expect(await expectContract(mobileApi.renameConversation, await rename(GENERAL, 'My General'), 409)).toMatchObject({ code: 'conversationNotRenamable' })
        })

        it('answers 400 on an empty name, and 404 on a conversation of another workspace, without writing', async () => {
            await expectContract(mobileApi.renameConversation, await rename(BAKERIES, '   '), 400)
            await expectContract(mobileApi.renameConversation, await rename(ELSEWHERE, 'Mine now'), 404)
            expect(state.db?.writes('sessions')).toEqual([])
        })
    })

    // RER-1913
    describe('marking it unread', () => {
        const mark = async (id: string) => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/unread/route')
            return callRoute(POST, mobileApi.markConversationUnread, { params: { id } })
        }

        it('marks it for the caller alone', async () => {
            expect(await expectContract(mobileApi.markConversationUnread, await mark(PRICING))).toBeUndefined()
            expect(state.db!.writes('session_reads')).toMatchObject([{ method: 'upsert', payload: { session_id: PRICING, user_id: 'user-ada', marked_unread_at: expect.any(String) } }])
        })

        it('answers 404 on a conversation of another workspace, and on one another member holds', async () => {
            await expectContract(mobileApi.markConversationUnread, await mark(ELSEWHERE), 404)
            await expectContract(mobileApi.markConversationUnread, await mark(CHIEF_GRACE), 404)
            expect(state.db!.writes('session_reads')).toEqual([])
        })
    })

    describe('archiving, restoring and deleting it', () => {
        const GENERAL = '28d746f0-47f9-4a1a-9b3c-d6e7f8091a2c'
        const withGeneral = [...sessions, { id: GENERAL, agent_id: AGENT, engine_session_id: 'eng-general', title: 'General', status: 'idle', kind: 'general', source: 'dashboard', updated_at: '2026-11-19T05:00:00.000Z', agent: agentInBox }] as const

        beforeEach(() => {
            const doneForBoth: Row<'notifications'> = { id: 'n-pricing-done', agent_id: AGENT, engine_session_id: 'eng-pricing', kind: 'done', message: 'Quote sent.', recipients: { 'user-ada': 'mine', 'user-grace': 'followed' }, created_at: '2026-11-19T08:35:00.000Z' }
            const rows = tableResolver({ ...tables, sessions: withGeneral, notifications: [...notifications, doneForBoth] })
            const db = fakeSupabase((table, calls) => {
                if (table === 'sessions' && writeMethodOf(calls) === 'update') return { data: withGeneral.filter(row => calls.every(call => keeps(row, call))).map(row => ({ id: row.id })) }
                if (writeMethodOf(calls) === 'delete') return { data: null }
                return rows(table, calls)
            })
            state.db = db
            state.ctx = contractContext(db)
            engine.requireEngineCapabilities.mockResolvedValue(new Set())
            engine.supportsSessionArchive.mockResolvedValue(true)
            engine.setSessionArchived.mockResolvedValue()
            engine.deleteSession.mockResolvedValue()
        })

        const archive = async (id: string) => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/archive/route')
            return callRoute(POST, mobileApi.archiveConversation, { params: { id } })
        }
        const restore = async (id: string) => {
            const { DELETE } = await import('@/app/api/v1/conversations/[id]/archive/route')
            return callRoute(DELETE, mobileApi.restoreConversation, { params: { id } })
        }
        const remove = async (id: string) => {
            const { DELETE } = await import('@/app/api/v1/conversations/[id]/route')
            return callRoute(DELETE, mobileApi.deleteConversation, { params: { id } })
        }

        it('archives a thread: out of the lists, nothing waiting, its run stopped by the machine and its tabs closed', async () => {
            expect(await expectContract(mobileApi.archiveConversation, await archive(PRICING))).toBeUndefined()
            const [write] = state.db!.writes('sessions')
            expect(write).toMatchObject({ method: 'update', payload: { status: 'idle', archived_at: expect.any(String) } })
            expect(write.filters).toContainEqual({ table: 'sessions', method: 'eq', args: ['kind', 'thread'] })
            expect(engine.setSessionArchived).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-pricing', true)
            expect(state.db!.writes('open_chats')).toEqual([{ method: 'delete', payload: undefined, filters: [{ table: 'open_chats', method: 'eq', args: ['session_id', PRICING] }] }])
        })

        it('marks what it finished read for everyone it was told to, so it leaves every inbox', async () => {
            await expectContract(mobileApi.archiveConversation, await archive(PRICING))
            const [read] = state.db!.writes('session_reads')
            expect(read.method).toBe('upsert')
            expect((read.payload as { session_id: string; user_id: string }[]).map(row => [row.session_id, row.user_id])).toEqual([
                [PRICING, 'user-ada'],
                [PRICING, 'user-grace'],
            ])
        })

        // RER-1913: marked unread by somebody no run was addressed to, it would come back with its dot once restored.
        it('erases the unread marks of every member, a run finished in it or not', async () => {
            await expectContract(mobileApi.archiveConversation, await archive(BAKERIES))
            expect(state.db!.writes('session_reads')).toEqual([
                {
                    method: 'update',
                    payload: { marked_unread_at: null },
                    filters: [
                        { table: 'session_reads', method: 'eq', args: ['session_id', BAKERIES] },
                        { table: 'session_reads', method: 'not', args: ['marked_unread_at', 'is', null] },
                    ],
                },
            ])
        })

        it('stops the runs itself on a machine that predates archiving', async () => {
            engine.supportsSessionArchive.mockResolvedValue(false)
            engine.listRuns.mockResolvedValue([{ id: 'run-live', sessionId: 'eng-bakeries', status: 'running' } as EngineRun])
            engine.cancelRun.mockResolvedValue(undefined as never)
            await expectContract(mobileApi.archiveConversation, await archive(BAKERIES))
            expect(engine.setSessionArchived).not.toHaveBeenCalled()
            expect(engine.cancelRun).toHaveBeenCalledWith(expect.anything(), 'scout', 'run-live')
        })

        it('restores it', async () => {
            await expectContract(mobileApi.restoreConversation, await restore(PRICING))
            expect(state.db!.writes('sessions')[0]).toMatchObject({ method: 'update', payload: { archived_at: null, general_reset_at: null } })
            expect(engine.setSessionArchived).toHaveBeenCalledWith(expect.anything(), 'scout', 'eng-pricing', false)
        })

        it('keeps it archived when the machine does not restore it, and restores one the machine no longer holds', async () => {
            engine.setSessionArchived.mockRejectedValueOnce(new EngineRequestError('restarting', 503))
            const failed = await restore(PRICING)
            expect(failed.status).toBeGreaterThanOrEqual(500)
            expect(state.db!.writes('sessions')).toEqual([])

            engine.setSessionArchived.mockRejectedValueOnce(new EngineRequestError('session not found', 404))
            await expectContract(mobileApi.restoreConversation, await restore(PRICING))
            expect(state.db!.writes('sessions')[0]).toMatchObject({ method: 'update', payload: { archived_at: null } })
        })

        it('refuses to restore General, without asking the machine', async () => {
            expect(await expectContract(mobileApi.restoreConversation, await restore(GENERAL), 409)).toMatchObject({ code: 'conversationNotArchivable' })
            expect(engine.setSessionArchived).not.toHaveBeenCalled()
        })

        it('deletes it on the machine, then its row', async () => {
            await expectContract(mobileApi.deleteConversation, await remove(PRICING))
            expect(engine.deleteSession).toHaveBeenCalledWith(expect.anything(), 'scout', 'eng-pricing')
            expect(state.db!.writes('sessions')).toEqual([{ method: 'delete', payload: undefined, filters: [{ table: 'sessions', method: 'eq', args: ['id', PRICING] }] }])
        })

        it('keeps the thread on a machine that predates deleting', async () => {
            engine.supportsSessionArchive.mockResolvedValue(false)
            expect(await expectContract(mobileApi.deleteConversation, await remove(PRICING), 409)).toMatchObject({ code: 'conversationDeleteEngineOutdated' })
            expect(state.db!.writes('sessions')).toEqual([])
        })

        it('keeps the thread on a machine that does not answer, and says so', async () => {
            vi.spyOn(console, 'error').mockImplementationOnce(() => {})
            engine.requireEngineCapabilities.mockRejectedValueOnce(new Error('no answer'))
            expect(await expectContract(mobileApi.deleteConversation, await remove(PRICING), 502)).toMatchObject({ code: 'workspaceMachineNotAnswering' })
            expect(engine.deleteSession).not.toHaveBeenCalled()
            expect(state.db!.writes('sessions')).toEqual([])
        })

        it('answers 409 on General and 404 on a conversation of another workspace, without writing', async () => {
            expect(await expectContract(mobileApi.archiveConversation, await archive(GENERAL), 409)).toMatchObject({ code: 'conversationNotArchivable' })
            expect(await expectContract(mobileApi.deleteConversation, await remove(GENERAL), 409)).toMatchObject({ code: 'conversationNotArchivable' })
            await expectContract(mobileApi.archiveConversation, await archive(ELSEWHERE), 404)
            await expectContract(mobileApi.restoreConversation, await restore(ELSEWHERE), 404)
            await expectContract(mobileApi.deleteConversation, await remove(ELSEWHERE), 404)
            // The only write is the archive of General its `kind` filter turned down.
            expect(state.db!.writes('sessions').map(write => write.method)).toEqual(['update'])
            expect(engine.setSessionArchived).not.toHaveBeenCalled()
            expect(engine.deleteSession).not.toHaveBeenCalled()
        })
    })

    describe('a held message run anyway', () => {
        beforeEach(() => {
            const rows = tableResolver(tables)
            const db = fakeSupabase((table, calls) => {
                if (table === 'sessions' && writeMethodOf(calls) === 'update') return { data: sessions.find(row => calls.every(call => keeps(row, call))) ?? null }
                return rows(table, calls)
            })
            state.db = db
            state.ctx = contractContext(db)
        })

        const runHeld = async (id: string) => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/held/run/route')
            return callRoute(POST, mobileApi.runHeldMessage, { params: { id } })
        }

        it('runs it once the conversation is claimed, and names the run to follow', async () => {
            engine.runHeldMessage.mockResolvedValue({ runId: 'run-held' })
            expect(await expectContract(mobileApi.runHeldMessage, await runHeld(DIGEST))).toEqual({ runId: 'run-held' })
            expect(engine.runHeldMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-digest')
            expect(state.db?.writes('sessions')).toEqual([expect.objectContaining({ method: 'update', payload: { status: 'working' }, filters: expect.arrayContaining([expect.objectContaining({ method: 'eq', args: ['status', 'awaiting_ack'] })]) })])
        })

        it('answers null when nothing is left to run', async () => {
            expect(await expectContract(mobileApi.runHeldMessage, await runHeld(BAKERIES))).toEqual({ runId: null })
            expect(engine.runHeldMessage).not.toHaveBeenCalled()
        })

        it.each([
            { status: 403, code: 'coworkerSwitchedOff' },
            { status: 409, code: 'coworkerStillWorking' },
        ])('says why the engine refused ($code) and keeps the message held', async ({ status, code }) => {
            engine.runHeldMessage.mockRejectedValue(new EngineRequestError('refused', status))
            expect(await expectContract(mobileApi.runHeldMessage, await runHeld(DIGEST), status)).toMatchObject({ code })
            expect(state.db?.writes('sessions').map(write => write.payload)).toEqual([{ status: 'working' }, { status: 'awaiting_ack' }])
        })

        it('answers 404 for a conversation of another workspace, or one another member holds', async () => {
            await expectContract(mobileApi.runHeldMessage, await runHeld(ELSEWHERE), 404)
            await expectContract(mobileApi.runHeldMessage, await runHeld(CHIEF_GRACE), 404)
            expect(engine.runHeldMessage).not.toHaveBeenCalled()
        })
    })

    describe('deleting a message', () => {
        const remove = async (id: string, messageId: string) => {
            const { DELETE } = await import('@/app/api/v1/conversations/[id]/messages/[messageId]/route')
            return callRoute(DELETE, mobileApi.deleteConversationMessage, { params: { id, messageId } })
        }

        it('deletes the engine row the transcript id names', async () => {
            await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'engine-msg-u1'))
            expect(engine.deleteSessionMessage).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries', 'msg-u1')
        })

        it('answers 404 for an id the transcript never gave, or a conversation of another workspace', async () => {
            expect(await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'streamed-1'), 404)).toMatchObject({ code: 'messageNotFound' })
            await expectContract(mobileApi.deleteConversationMessage, await remove(ELSEWHERE, 'engine-msg-u1'), 404)
            expect(engine.deleteSessionMessage).not.toHaveBeenCalled()
        })

        it('puts the line under the coworker back on the last message left, at the time it was written', async () => {
            engine.getSessionMessages.mockResolvedValue(transcript.slice(0, 1))
            await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'engine-msg-a2'))
            expect(state.db?.writes('sessions')).toEqual([
                {
                    method: 'update',
                    payload: { last_message: 'Find bakeries in Lyon that are not in this list yet.', last_message_from: 'user', last_message_author_id: 'user-ada', last_message_at: '2026-11-19T08:38:00.000Z' },
                    filters: [{ table: 'sessions', method: 'eq', args: ['id', BAKERIES] }],
                },
            ])
        })

        it('clears the line once nothing is left', async () => {
            engine.getSessionMessages.mockResolvedValue([])
            await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'engine-msg-u1'))
            expect(state.db?.writes('sessions')[0]).toMatchObject({ payload: { last_message: null, last_message_from: null, last_message_author_id: null, last_message_at: null } })
        })

        it('lets go of a wait whose card went with the reply, and only that wait', async () => {
            await expectContract(mobileApi.deleteConversationMessage, await remove(PRICING, 'engine-msg-a2'))
            expect(state.db?.writes('sessions')[1]).toEqual({
                method: 'update',
                payload: { status: 'idle' },
                filters: [
                    { table: 'sessions', method: 'eq', args: ['id', PRICING] },
                    { table: 'sessions', method: 'eq', args: ['status', 'awaiting_question'] },
                ],
            })
        })

        it('keeps the wait while its card is still in the conversation', async () => {
            engine.getSessionMessages.mockResolvedValue([
                { id: 'msg-q1', sessionId: 'eng-pricing', role: 'assistant', contentJson: JSON.stringify([{ type: 'text', text: 'Which price list?' }, { type: 'tool-call', toolCallId: 'call-ask', toolName: 'ask_user', input: { questions: [{ question: 'Which price list?', options: ['2026', 'Summer promo'] }] } }]), toolCallsJson: null, authorId: null, createdAt: '2026-11-19T08:30:00.000Z' },
            ])
            await expectContract(mobileApi.deleteConversationMessage, await remove(PRICING, 'engine-msg-u9'))
            expect(state.db?.writes('sessions').filter(write => 'status' in (write.payload as object))).toEqual([])
        })

        it('answers 409 while a reply runs, and on a machine that predates message edits', async () => {
            engine.deleteSessionMessage.mockRejectedValueOnce(new EngineRequestError('busy', 409))
            expect(await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'engine-msg-u1'), 409)).toMatchObject({ code: 'messageEditRunInFlight' })
            engine.supportsMessageEdit.mockResolvedValue(false)
            expect(await expectContract(mobileApi.deleteConversationMessage, await remove(BAKERIES, 'engine-msg-u1'), 409)).toMatchObject({ code: 'messageEditEngineOutdated' })
        })
    })
})
