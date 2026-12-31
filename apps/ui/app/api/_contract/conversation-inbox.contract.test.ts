// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { AGENT, BAKERIES, CHIEF, CHIEF_GRACE, CHIEF_MINE, DIGEST, ELSEWHERE, FOR_GRACE, MORNING_RUN_1, MORNING_RUN_2, PRICING, notifications, resetConversationsContract, state, tables, unseenRuns } from './conversations-contract.harness'
import { CONVERSATION_PINS_MAX, mobileApi, type WorkspaceConversations } from '@rerun/contracts'
import { beforeEach, describe, expect, it } from 'vitest'

import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

describe('a conversation in the mobile app', () => {
    beforeEach(resetConversationsContract)

    describe('the search', () => {
        it('finds the caller’s conversations by their title', async () => {
            const { GET } = await import('@/app/api/v1/conversations/search/route')
            expect(await expectContract(mobileApi.searchConversations, await callRoute(GET, mobileApi.searchConversations, { query: { q: 'bakeries' } }))).toEqual([{ id: BAKERIES, agentId: AGENT, title: 'Bakeries in Lyon', status: 'working', updatedAt: '2026-11-19T08:40:00.000Z' }])
        })

        it('lists the latest conversations of one coworker without text', async () => {
            const { GET } = await import('@/app/api/v1/conversations/search/route')
            const hits = (await expectContract(mobileApi.searchConversations, await callRoute(GET, mobileApi.searchConversations, { query: { agentId: AGENT } }))) as { id: string }[]
            expect(hits.map(hit => hit.id)).toEqual([BAKERIES, PRICING, DIGEST, FOR_GRACE])
        })
    })

    describe('the list of the workspace', () => {
        const row = (id: string, agentId: string, minute: number, more: object = {}) => ({
            id,
            agent_id: agentId,
            engine_session_id: `eng-${id}`,
            title: `Title of ${id}`,
            status: 'idle',
            source: 'dashboard',
            kind: 'thread',
            last_message: null,
            last_message_from: null,
            last_message_author_id: null,
            created_at: '2026-11-19T06:00:00.000Z',
            updated_at: `2026-11-19T08:${minute}:00.000Z`,
            ...more,
        })

        function listing(sessions: object[]) {
            const db = fakeSupabase(tableResolver({ ...tables, sessions }))
            state.db = db
            state.ctx = contractContext(db)
        }

        const read = async (query: Record<string, string> = {}) => {
            const { GET } = await import('@/app/api/v1/conversations/route')
            return (await expectContract(mobileApi.listWorkspaceConversations, await callRoute(GET, mobileApi.listWorkspaceConversations, { query }))) as WorkspaceConversations
        }

        it('lists every coworker and the caller’s threads with the Chief of Staff, newest first', async () => {
            listing([
                row(PRICING, AGENT, 10, { status: 'awaiting_question', last_message: 'Send me the price list', last_message_from: 'user', last_message_author_id: 'user-ada' }),
                row(CHIEF_MINE, CHIEF, 30, { owner_user_id: 'user-ada' }),
                row(CHIEF_GRACE, CHIEF, 40, { owner_user_id: 'user-grace' }),
                row('chief-general', CHIEF, 50, { owner_user_id: 'user-ada', kind: 'general' }),
                row(ELSEWHERE, 'agent-other-workspace', 55),
                row('seen-run', AGENT, 45, { source: 'schedule' }),
                row(MORNING_RUN_2, AGENT, 11, { source: 'schedule' }),
            ])
            const { conversations, before } = await read()
            expect(before).toBeNull()
            expect(conversations.map(({ id, agentId, unseen }) => ({ id, agentId, unseen }))).toEqual([
                { id: CHIEF_MINE, agentId: 'foreman', unseen: false },
                { id: MORNING_RUN_2, agentId: AGENT, unseen: true },
                { id: PRICING, agentId: AGENT, unseen: false },
            ])
            expect(conversations.at(-1)).toMatchObject({ title: `Title of ${PRICING}`, status: 'awaiting_question', kind: 'thread', lastMessage: { text: 'Send me the price list', mine: true } })
        })

        // RER-1913
        it('shows a conversation the caller marked unread by hand, even a routine’s', async () => {
            const db = fakeSupabase(
                tableResolver({
                    ...tables,
                    sessions: [row(PRICING, AGENT, 10), row(DIGEST, AGENT, 20), row('marked-run', AGENT, 5, { source: 'schedule' })],
                    session_reads: [
                        { session_id: PRICING, user_id: 'user-ada', marked_unread_at: '2026-11-19T09:00:00.000Z' },
                        { session_id: 'marked-run', user_id: 'user-ada', marked_unread_at: '2026-11-19T09:00:00.000Z' },
                        { session_id: DIGEST, user_id: 'user-grace', marked_unread_at: '2026-11-19T09:00:00.000Z' },
                    ],
                })
            )
            state.db = db
            state.ctx = contractContext(db)
            const { conversations } = await read()
            expect(conversations.map(({ id, unseen }) => ({ id, unseen }))).toEqual([
                { id: DIGEST, unseen: false },
                { id: PRICING, unseen: true },
                { id: 'marked-run', unseen: true },
            ])
        })

        it('says nothing of what was read when the unseen runs cannot be, rather than reading it all as seen', async () => {
            const answers = tableResolver({ ...tables, sessions: [row(PRICING, AGENT, 10)] })
            const db = fakeSupabase((table, calls) => (table === 'rpc:unseen_runs' ? { data: null, error: { message: 'timeout' } } : answers(table, calls)))
            state.db = db
            state.ctx = contractContext(db)
            const { conversations } = await read()
            expect(conversations.map(conversation => conversation.id)).toEqual([PRICING])
            expect(conversations[0]).not.toHaveProperty('unseen')
        })

        it('reads on from the page before', async () => {
            listing([row('c', AGENT, 30), row('b', AGENT, 20), row('a', AGENT, 10)])
            const first = await read({ limit: '2' })
            expect(first.conversations.map(conversation => conversation.id)).toEqual(['c', 'b'])
            const next = await read({ limit: '2', before: first.before! })
            expect(next.conversations.map(conversation => conversation.id)).toEqual(['b', 'a'])
        })

        const pinnedBy = (pins: string[], sessions: object[]) => {
            const db = fakeSupabase(tableResolver({ ...tables, sessions, workspace_members: [{ workspace_id: 7, user_id: 'user-ada', role: 'admin', pinned_conversations: pins }] }))
            state.db = db
            state.ctx = contractContext(db)
        }

        const pin = async (body: { pin: string; pinned: boolean }) => {
            const { PUT } = await import('@/app/api/v1/conversations/pins/route')
            return callRoute(PUT, mobileApi.setConversationPin, { body })
        }

        // RER-2037
        it('brings what the caller pinned with the first page, however old, a General by its coworker', async () => {
            const pins = [`general:${AGENT}`, DIGEST]
            pinnedBy(pins, [row(PRICING, AGENT, 50), row(BAKERIES, AGENT, 40), row(DIGEST, AGENT, 11, { source: 'schedule' }), row('the-general', AGENT, 10, { kind: 'general' })])
            const first = await read({ limit: '1' })
            expect(first.pins).toEqual(pins)
            expect(first.conversations.map(conversation => conversation.id)).toEqual([PRICING, DIGEST, 'the-general'])
            const next = await read({ limit: '1', before: first.before! })
            expect(next).not.toHaveProperty('pins')
        })

        it('pins after the ones already there, once, and unpins, for the caller alone', async () => {
            pinnedBy([DIGEST], [])
            expect(await expectContract(mobileApi.setConversationPin, await pin({ pin: PRICING, pinned: true }))).toEqual({ pins: [DIGEST, PRICING] })
            expect(state.db!.writes('workspace_members')).toEqual([expect.objectContaining({ method: 'update', payload: { pinned_conversations: [DIGEST, PRICING] }, filters: expect.arrayContaining([expect.objectContaining({ method: 'eq', args: ['user_id', 'user-ada'] })]) })])
            expect(await expectContract(mobileApi.setConversationPin, await pin({ pin: DIGEST, pinned: true }))).toEqual({ pins: [DIGEST] })
            expect(await expectContract(mobileApi.setConversationPin, await pin({ pin: DIGEST, pinned: false }))).toEqual({ pins: [] })
        })

        const threads = Array.from({ length: CONVERSATION_PINS_MAX }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)

        it('refuses one past the limit, and first makes room with what is archived', async () => {
            pinnedBy(threads, threads.map(id => row(id, AGENT, 10, { archived_at: null })))
            const refused = await pin({ pin: PRICING, pinned: true })
            expect(refused.status).toBe(422)
            expect(await refused.json()).toMatchObject({ code: 'conversationPinsFull', params: { max: CONVERSATION_PINS_MAX } })
            pinnedBy(threads, threads.map((id, index) => row(id, AGENT, 10, { archived_at: index === 0 ? '2026-11-19T08:00:00.000Z' : null })))
            expect(await expectContract(mobileApi.setConversationPin, await pin({ pin: PRICING, pinned: true }))).toEqual({ pins: [...threads.slice(1), PRICING] })
        })

        it('takes nothing but the id of a conversation or of a coworker’s General', async () => {
            pinnedBy([], [])
            expect((await pin({ pin: 'general:', pinned: true })).status).toBe(400)
            expect(state.db!.writes('workspace_members')).toEqual([])
        })
    })

    describe('the inbox', () => {
        it('lists what waits on the caller and the runs they have not seen', async () => {
            const { GET } = await import('@/app/api/v1/inbox/route')
            const inbox = await expectContract(mobileApi.getInbox, await callRoute(GET, mobileApi.getInbox))
            expect(inbox).toEqual({
                items: [
                    // The Chief of Staff's conversation with the caller, by its address; Grace's stays hers.
                    { id: CHIEF_MINE, sessionId: CHIEF_MINE, sessionIds: [CHIEF_MINE], agentId: 'foreman', agentName: 'Chief of Staff', status: 'awaiting_question', title: 'Your invoices coworker keeps failing', message: 'Should I pause it until Monday?', updatedAt: '2026-11-19T08:50:00.000Z', count: 1 },
                    { id: PRICING, sessionId: PRICING, sessionIds: [PRICING], agentId: AGENT, agentName: 'Scout', status: 'awaiting_question', title: 'Quote for Maison Perrin', message: 'Which price list should I quote, the 2026 one or the summer promo?', updatedAt: '2026-11-19T08:30:00.000Z', count: 1 },
                    { id: DIGEST, sessionId: DIGEST, sessionIds: [DIGEST], agentId: AGENT, agentName: 'Scout', status: 'awaiting_ack', title: 'Weekly lead digest', message: '12 new leads this week, 3 of them in Villeurbanne.', updatedAt: '2026-11-19T07:00:00.000Z', count: 1 },
                    { id: `done:${AGENT}:schedule:morning-prospects`, sessionId: MORNING_RUN_2, sessionIds: [MORNING_RUN_2, MORNING_RUN_1], agentId: AGENT, agentName: 'Scout', status: 'done', title: 'morning-prospects', message: null, updatedAt: '2026-11-19T07:30:00.000Z', count: 2 },
                ],
                running: 1,
            })
        })

        it('says that a waiting message was held by the screening', async () => {
            const heldDigest = notifications.map(row => (row.id === 'n-digest' ? { ...row, metadata: { toolName: 'notify_user', held: true } } : row))
            const db = fakeSupabase(tableResolver({ ...tables, notifications: heldDigest }))
            state.db = db
            state.ctx = contractContext(db)
            const { GET } = await import('@/app/api/v1/inbox/route')
            expect(await expectContract(mobileApi.getInbox, await callRoute(GET, mobileApi.getInbox))).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ id: DIGEST, held: true })]) })
        })

        it('lists the mentions waiting for the caller, never one meant for someone else', async () => {
            Object.assign(state.db!.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: id === 'user-grace' ? { id, email: 'grace@atelier-nord.fr', user_metadata: { full_name: 'Grace Hopper', avatar_url: 'https://cdn.rerun.build/avatars/grace.png' } } : null } }) } } })
            const { GET } = await import('@/app/api/v1/inbox/mentions/route')
            expect(await expectContract(mobileApi.listInboxMentions, await callRoute(GET, mobileApi.listInboxMentions))).toEqual([
                { id: 'n-mention-ada', conversationId: PRICING, agentId: AGENT, agentName: 'Scout', authorName: 'Grace Hopper', authorAvatarUrl: 'https://cdn.rerun.build/avatars/grace.png', boxName: 'Sales', message: '@ada can you check the price list?', messageId: 'engine-msg-m1', createdAt: '2026-11-19T08:45:00.000Z' },
            ])
        })

        it('lists the messages of the team waiting for the caller, never one meant for someone else', async () => {
            const { GET } = await import('@/app/api/v1/inbox/system-messages/route')
            expect(await expectContract(mobileApi.listSystemMessages, await callRoute(GET, mobileApi.listSystemMessages))).toEqual([
                { id: 'n-system-ada', title: 'Your request shipped: spreadsheet export', message: 'You can now export a table to a spreadsheet.', action: { label: "See what's new", destination: 'whats_new', url: null }, createdAt: '2026-11-19T08:50:00.000Z' },
            ])
        })

        it('marks the rows read', async () => {
            const { POST } = await import('@/app/api/v1/inbox/read/route')
            await expectContract(mobileApi.markInboxRead, await callRoute(POST, mobileApi.markInboxRead, { body: { sessionIds: [PRICING, MORNING_RUN_2] } }))
            expect(state.db?.writes('sessions')).toMatchObject([
                { method: 'update', payload: { status: 'idle' }, filters: [{ args: ['agent_id', [AGENT]] }, { method: 'in', args: ['status', expect.arrayContaining(['awaiting_question'])] }, { args: ['id', [PRICING, MORNING_RUN_2]] }, { method: 'select' }] },
                // The caller's own conversations with the Chief of Staff, never another member's.
                { method: 'update', payload: { status: 'idle' }, filters: [{ args: ['agent_id', [CHIEF]] }, { method: 'in' }, { args: ['owner_user_id', 'user-ada'] }, { args: ['id', [PRICING, MORNING_RUN_2]] }, { method: 'select' }] },
            ])
            expect(state.db?.writes('session_reads')).toEqual([
                {
                    method: 'upsert',
                    payload: [
                        { session_id: PRICING, user_id: 'user-ada' },
                        { session_id: MORNING_RUN_2, user_id: 'user-ada' },
                    ],
                    filters: [],
                },
            ])
        })

        it('marks the whole inbox read', async () => {
            const { POST } = await import('@/app/api/v1/inbox/read/route')
            await expectContract(mobileApi.markInboxRead, await callRoute(POST, mobileApi.markInboxRead, { body: { all: true } }))
            const [read] = state.db?.writes('session_reads') ?? []
            expect(read.payload).toEqual(unseenRuns.map(unseen => ({ session_id: unseen.session_id, user_id: 'user-ada' })))
        })
    })
})
