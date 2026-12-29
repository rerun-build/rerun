// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { AGENT, BAKERIES, CHIEF_MINE, ELSEWHERE, FEEDBACK, PRICING, cloud, engine, proposal, resetConversationsContract, state } from './conversations-contract.harness'
import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

describe('a conversation in the mobile app', () => {
    beforeEach(resetConversationsContract)

    describe('the rules the coworker offers to remember', () => {
        it('lists the proposals of the conversation', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/skill-proposals/route')
            expect(await expectContract(mobileApi.listSkillProposals, await callRoute(GET, mobileApi.listSkillProposals, { params: { id: BAKERIES } }))).toEqual({ proposals: [proposal] })
            expect(engine.listSkillProposals).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-bakeries')
        })

        it('accepts one and clears the wait it raised', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/skill-proposals/route')
            const decided = await expectContract(mobileApi.decideSkillProposal, await callRoute(POST, mobileApi.decideSkillProposal, { params: { id: BAKERIES }, body: { proposalId: 'prop-qualify', decision: 'accept' } }))
            expect(decided).toEqual({ proposal: { ...proposal, status: 'accepted' } })
            expect(engine.decideSkillProposal).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'prop-qualify', 'accept', undefined)
            expect(state.db?.writes('sessions')).toEqual([
                {
                    method: 'update',
                    payload: { status: 'idle' },
                    filters: [
                        { table: 'sessions', method: 'eq', args: ['id', BAKERIES] },
                        { table: 'sessions', method: 'eq', args: ['status', 'awaiting_approval'] },
                    ],
                },
            ])
        })
    })

    describe('the offer to make the first mission a routine', () => {
        it('reads the offer waiting in the conversation the mission ran in', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/routine-offer/route')
            expect(await expectContract(mobileApi.getRoutineOffer, await callRoute(GET, mobileApi.getRoutineOffer, { params: { id: BAKERIES } }))).toEqual({ offer: { coworkerName: 'Scout' } })
            expect(await expectContract(mobileApi.getRoutineOffer, await callRoute(GET, mobileApi.getRoutineOffer, { params: { id: PRICING } }))).toEqual({ offer: null })
        })

        it('makes the routine every morning in the time zone of the phone', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/routine-offer/route')
            const decided = await expectContract(mobileApi.decideRoutineOffer, await callRoute(POST, mobileApi.decideRoutineOffer, { params: { id: BAKERIES }, body: { decision: 'create', timezone: 'Europe/Paris' } }))
            expect(decided).toEqual({ slug: 'find-10-bakeries-in-lyon' })
            expect(engine.createSchedule).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', expect.objectContaining({ body: 'Find 10 bakeries in Lyon', cron: '0 8 * * *', timezone: 'Europe/Paris' }))
        })
    })

    describe('a request to the Rerun team', () => {
        const request = { toolCallId: 'toolu_request', kind: 'bug', title: 'Request cards do not show on Android', description: 'The card the Chief of Staff drafts never shows in the app.', workaround: 'Open the chat on the web.' } as const

        it('sends the card of the Chief of Staff, edited, pointing at its conversation without copying it', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/feature-requests/route')
            await expectContract(mobileApi.sendFeatureRequest, await callRoute(POST, mobileApi.sendFeatureRequest, { params: { id: CHIEF_MINE }, body: { scope: 'foreman', ...request } }))
            const [write] = state.db?.writes('feature_requests') ?? []
            expect(write.method).toBe('upsert')
            expect(write.payload).toMatchObject({ workspace_id: 7, user_id: 'user-ada', session_id: CHIEF_MINE, tool_call_id: 'toolu_request', kind: 'bug', title: 'Request cards do not show on Android', workaround: 'Open the chat on the web.' })
            expect(write.payload).not.toHaveProperty('transcript')
        })

        it("sends a coworker's card from its session", async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/feature-requests/route')
            await expectContract(mobileApi.sendFeatureRequest, await callRoute(POST, mobileApi.sendFeatureRequest, { params: { id: BAKERIES }, body: request }))
            expect(state.db?.writes('feature_requests')).toMatchObject([{ payload: { agent_id: AGENT, session_id: BAKERIES, tool_call_id: 'toolu_request' } }])
        })

        it('answers 404 for a conversation of another workspace', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/feature-requests/route')
            const res = await callRoute(POST, mobileApi.sendFeatureRequest, { params: { id: ELSEWHERE }, body: request })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.sendFeatureRequest, res, 404)
            expect(state.db?.writes('feature_requests')).toEqual([])
        })

        it('answers 403 where no team receives requests', async () => {
            cloud.featureRequests = false
            try {
                const { POST } = await import('@/app/api/v1/conversations/[id]/feature-requests/route')
                const res = await callRoute(POST, mobileApi.sendFeatureRequest, { params: { id: CHIEF_MINE }, body: { scope: 'foreman', ...request } })
                expect(await expectContract(mobileApi.sendFeatureRequest, res, 403)).toMatchObject({ code: 'featureRequestsUnavailable' })
                expect(state.db?.writes('feature_requests')).toEqual([])
            } finally {
                cloud.featureRequests = true
            }
        })
    })

    describe('the votes on the answers', () => {
        it('reads the votes of the conversation', async () => {
            const { GET } = await import('@/app/api/v1/conversations/[id]/feedback/route')
            expect(await expectContract(mobileApi.listMessageFeedback, await callRoute(GET, mobileApi.listMessageFeedback, { params: { id: BAKERIES } }))).toEqual({ feedback: [{ id: FEEDBACK, messageId: 'engine-msg-a2', rating: 'up' }] })
        })

        it('records a vote that points at the message, without copying the conversation', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/feedback/route')
            const body = { messageId: 'engine-msg-a2', rating: 'down', messageText: 'Boulangerie Saint-Louis is not in your list yet.' } as const
            expect(await expectContract(mobileApi.rateMessage, await callRoute(POST, mobileApi.rateMessage, { params: { id: BAKERIES }, body }))).toEqual({ id: FEEDBACK })
            const [write] = state.db?.writes('message_feedback') ?? []
            expect(write.method).toBe('upsert')
            expect(write.payload).toMatchObject({ workspace_id: 7, user_id: 'user-ada', agent_id: AGENT, session_id: BAKERIES, message_id: 'engine-msg-a2', rating: 'down' })
            expect(write.payload).not.toHaveProperty('transcript')
            expect(write.payload).not.toHaveProperty('message_text')
        })

        it('answers 404 for a vote on a conversation of another workspace', async () => {
            const { POST } = await import('@/app/api/v1/conversations/[id]/feedback/route')
            const res = await callRoute(POST, mobileApi.rateMessage, { params: { id: ELSEWHERE }, body: { messageId: 'engine-msg-a2', rating: 'up', messageText: 'Done.' } })
            expect(res.status).toBe(404)
            await expectContract(mobileApi.rateMessage, res, 404)
            expect(state.db?.writes('message_feedback')).toEqual([])
        })

        it('adds what went wrong to a vote', async () => {
            const { PATCH } = await import('@/app/api/v1/feedback/[id]/route')
            await expectContract(mobileApi.updateMessageFeedback, await callRoute(PATCH, mobileApi.updateMessageFeedback, { params: { id: FEEDBACK }, body: { category: 'incomplete', details: 'Missed the bakeries of the 7th' } }))
            const [write] = state.db?.writes('message_feedback') ?? []
            expect(write.payload).toMatchObject({ category: 'incomplete', details: 'Missed the bakeries of the 7th' })
            expect(write.filters.map(filter => filter.args)).toEqual([
                ['id', FEEDBACK],
                ['workspace_id', 7],
            ])
        })

        it('takes a vote back', async () => {
            const { DELETE } = await import('@/app/api/v1/feedback/[id]/route')
            await expectContract(mobileApi.clearMessageFeedback, await callRoute(DELETE, mobileApi.clearMessageFeedback, { params: { id: FEEDBACK } }))
            expect(state.db?.writes('message_feedback')).toMatchObject([{ method: 'delete', filters: [{ args: ['id', FEEDBACK] }, { args: ['workspace_id', 7] }] }])
        })
    })

    describe('the Undo of a Brain change', () => {
        it('puts the page back to the revision it had before', async () => {
            const { POST } = await import('@/app/api/v1/brain/pages/[slug]/revert/route')
            await expectContract(mobileApi.revertBrainPage, await callRoute(POST, mobileApi.revertBrainPage, { params: { slug: 'pricing' }, body: { revisionId: 'rev-1', expectedHash: 'h-after' } }))
            expect(engine.revertBrainPage).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'pricing', 'rev-1', 'user:ada@atelier-nord.fr', 'h-after')
        })

        it('answers 409 when the page changed since', async () => {
            const { EngineRequestError } = await import('@/lib/engine/client')
            engine.revertBrainPage.mockRejectedValue(new EngineRequestError('Page changed since', 409))
            const { POST } = await import('@/app/api/v1/brain/pages/[slug]/revert/route')
            const res = await callRoute(POST, mobileApi.revertBrainPage, { params: { slug: 'pricing' }, body: { revisionId: 'rev-1', expectedHash: 'h-after' } })
            expect(res.status).toBe(409)
            expect(await expectContract(mobileApi.revertBrainPage, res, 409)).toMatchObject({ error: 'This page changed since. Open it and restore a version from its history.' })
        })
    })
})
