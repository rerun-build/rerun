import type { InboxItem } from '@rerun/contracts'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { badgeLabel, inboxCount, mentionRowOf, recapRowOf, unseenDoneByAgent, waitingRows } from '@/components/inbox/inbox'

const item = (patch: Partial<InboxItem>): InboxItem => ({ id: 'i1', sessionId: 's1', sessionIds: ['s1'], agentId: 'a1', agentName: 'Scout', status: 'awaiting_question', title: 'Leads', message: null, updatedAt: '2026-10-22T10:00:00Z', count: 1, ...patch })

describe('inbox', () => {
    it('counts each coworker\'s finished conversations not opened yet, a question left out', () => {
        const counts = unseenDoneByAgent([item({ id: 'd1', status: 'done', sessionIds: ['s1', 's2'] }), item({ id: 'd2', status: 'done', agentId: 'a2' }), item({ id: 'ask' })])
        expect([...counts]).toEqual([
            ['a1', 2],
            ['a2', 1],
        ])
    })

    it('lists what blocks on you, newest first, and leaves finished runs and heads-ups on the coworker', () => {
        const rows = waitingRows([
            item({ id: 'done', status: 'done', updatedAt: '2026-10-22T12:00:00Z' }),
            item({ id: 'ask', updatedAt: '2026-10-22T09:00:00Z' }),
            item({ id: 'broke', status: 'error', updatedAt: '2026-10-22T11:00:00Z' }),
            item({ id: 'ack', status: 'awaiting_ack', updatedAt: '2026-10-22T13:00:00Z' }),
            item({ id: 'wait', status: 'waiting_human', updatedAt: '2026-10-22T10:00:00Z' }),
        ])
        expect(rows.map(row => row.id)).toEqual(['broke', 'wait', 'ask'])
    })

    it('counts every run a waiting row stands for, never a finished run, and caps the badge at 99+', () => {
        expect(inboxCount([item({}), item({ status: 'error', count: 3 }), item({ status: 'done', count: 24 }), item({ status: 'awaiting_ack' })])).toBe(4)
        expect(badgeLabel(7)).toBe('7')
        expect(badgeLabel(120)).toBe('99+')
    })

    it('lists a teammate\'s mention with what needs you, marked read by its own id', () => {
        const mention = mentionRowOf({ id: 'n-1', conversationId: 's9', agentId: 'a1', agentName: 'Closer', authorName: 'Alice Martin', authorAvatarUrl: null, boxName: 'Sales', message: '@bruno look', messageId: 'engine-42', createdAt: '2026-10-22T11:00:00Z' })
        expect(waitingRows([item({ id: 'done', status: 'done' }), mention]).map(row => row.id)).toEqual(['mention:n-1'])
        expect(mention).toMatchObject({ sessionId: 's9', sessionIds: ['mention:n-1'] })
    })

    it('pins the Chief of Staff\'s newest heads-up as its card, and counts the card as one', () => {
        const older = item({ id: 'recap-old', agentId: FOREMAN_AGENT_ID, status: 'awaiting_ack', updatedAt: '2026-10-22T08:00:00Z' })
        const newer = item({ id: 'recap-new', agentId: FOREMAN_AGENT_ID, status: 'awaiting_ack', updatedAt: '2026-10-22T09:00:00Z' })
        const coworkerHeadsUp = item({ id: 'ack', status: 'awaiting_ack', updatedAt: '2026-10-22T12:00:00Z' })
        expect(recapRowOf([older, coworkerHeadsUp, newer])?.id).toBe('recap-new')
        expect(recapRowOf([coworkerHeadsUp])).toBeNull()
        expect(inboxCount([older, newer, coworkerHeadsUp, item({ id: 'ask' })])).toBe(2)
    })
})
