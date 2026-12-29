// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { AGENT, BAKERIES, CHIEF, CHIEF_MINE, DIGEST, FOR_GRACE, MORNING_RUN_1, MORNING_RUN_2, PRICING, notifications, resetConversationsContract, state, tables, unseenRuns } from './conversations-contract.harness'
import { mobileApi } from '@rerun/contracts'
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
