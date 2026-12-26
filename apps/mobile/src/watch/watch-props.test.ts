import { FOREMAN_AGENT_ID, type ConversationDecision } from '@rerun/contracts'

import type { HomeCoworker } from '@/components/home/board'
import type { InboxRowItem } from '@/components/inbox/inbox'
import { translatorFor } from '@/i18n/translator'

import { NO_CHIEF_EXCHANGE } from './watch-link'
import { WATCH_ASKS_MAX, watchFaceFileName, watchSnapshotOf, type WatchFaceState } from './watch-props'

jest.mock('@/data/useForemanName', () => ({
    foremanLabel: (name: string | null) => name ?? 'Chief of Staff',
    foremanNameValues: (name: string | null) => ({ named: name ? 'yes' : 'no', name: name ?? '' }),
}))

const t = translatorFor('mobileHome')

function row(sessionId: string, agentId: string, status: InboxRowItem['status'], patch: Partial<InboxRowItem> = {}): InboxRowItem {
    return { id: sessionId, sessionId, sessionIds: [sessionId], agentId, agentName: agentId[0].toUpperCase() + agentId.slice(1), status, title: `Conversation ${sessionId}`, message: null, updatedAt: '2026-12-26T10:00:00Z', count: 1, ...patch } as InboxRowItem
}

function coworker(id: string, status: HomeCoworker['status'], patch: Partial<HomeCoworker> = {}): HomeCoworker {
    return { id, name: id[0].toUpperCase() + id.slice(1), handle: null, description: null, status, paused: false, spaceId: 'box', latest: { id: `conv-${id}`, title: 'Weekly report', updatedAt: '2026-12-26T09:48:00Z' } as HomeCoworker['latest'], pending: 0, generalSessionId: null, ...patch }
}

const faceOf = (id: string, state: WatchFaceState) => (id === 'nova' ? watchFaceFileName(id, state) : '')

const snapshotOf = (items: InboxRowItem[], decisions: [string, ConversationDecision][] = [], coworkers: HomeCoworker[] = [], foremanName: string | null = null) =>
    watchSnapshotOf({ items, decisions: new Map(decisions), coworkers, t, locale: 'en', brandName: 'Rerun', foremanName, chief: NO_CHIEF_EXCHANGE, workspaceId: 7, faceOf })

describe('watchSnapshotOf', () => {
    it('gives an approval its two buttons, a single question its options, anything else a reply', () => {
        const { asks } = snapshotOf(
            [
                row('s1', 'nova', 'awaiting_approval', { message: 'Send the 4 invoices to Acme?', updatedAt: '2026-12-26T10:03:00Z' }),
                row('s2', 'atlas', 'awaiting_question', { updatedAt: '2026-12-26T10:02:00Z' }),
                row('s3', 'juno', 'waiting_human', { updatedAt: '2026-12-26T10:01:00Z' }),
                row('s4', 'iris', 'awaiting_connector', { updatedAt: '2026-12-26T10:00:00Z' }),
            ],
            [
                ['s1', { toolCallId: 'call-1', form: 'decide', choices: [] }],
                ['s2', { toolCallId: 'call-2', form: 'choose', choices: ['Ship faster', 'Meet your crew'] }],
            ]
        )
        expect(asks.map(ask => [ask.id, ask.kind, ask.options, ask.toolCallId])).toEqual([
            ['s1', 'approval', [], 'call-1'],
            ['s2', 'question', ['Ship faster', 'Meet your crew'], 'call-2'],
            ['s3', 'reply', [], null],
            ['s4', 'open', [], null],
        ])
        expect(asks[0]).toMatchObject({ agent: 'Nova', request: 'Send the 4 invoices to Acme?', conversation: 'Conversation s1', face: watchFaceFileName('nova', 'waiting'), since: '2026-12-26T10:03:00Z' })
        expect(asks[1].request).toBe('Conversation s2')
    })

    it('leaves out finished runs, heads-ups and teammates’ mentions, and keeps the newest ten', () => {
        const waiting = Array.from({ length: WATCH_ASKS_MAX + 2 }, (_, index) => row(`w${index}`, 'nova', 'waiting_human', { updatedAt: `2026-12-26T10:${String(index).padStart(2, '0')}:00Z` }))
        const { asks } = snapshotOf([row('d', 'nova', 'done'), row('a', 'nova', 'awaiting_ack'), row('m', 'nova', 'mentioned' as InboxRowItem['status']), ...waiting])
        expect(asks).toHaveLength(WATCH_ASKS_MAX)
        expect(asks[0].id).toBe(`w${WATCH_ASKS_MAX + 1}`)
    })

    it('lists who is at work and words the complication after whoever waits first', () => {
        const snapshot = snapshotOf([row('s1', 'nova', 'awaiting_approval'), row('s2', 'atlas', 'awaiting_question'), row('s3', 'juno', 'waiting_human')], [], [coworker('juno', 'working'), coworker('nova', 'waiting_human')])
        expect(snapshot.workers.map(worker => [worker.agent, worker.since])).toEqual([['Juno', '2026-12-26T09:48:00Z']])
        expect(snapshot.complication).toEqual({ headline: 'Nova', others: '+2 others need you' })
        expect(snapshotOf([], [], [coworker('juno', 'working')]).complication).toEqual({ headline: '1 at work', others: '' })
    })

    it('draws the Chief of Staff as its orb, never as a block to draw', () => {
        const drawn: string[] = []
        const faces = (id: string, state: WatchFaceState) => {
            drawn.push(id)
            return watchFaceFileName(id, state)
        }
        const snapshot = watchSnapshotOf({ items: [row('cos', FOREMAN_AGENT_ID, 'awaiting_question'), row('s1', 'nova', 'awaiting_approval')], decisions: new Map(), coworkers: [coworker(FOREMAN_AGENT_ID, 'working')], t, locale: 'en', brandName: 'Rerun', foremanName: null, chief: NO_CHIEF_EXCHANGE, workspaceId: 7, faceOf: faces })
        expect(snapshot.asks.map(ask => [ask.id, ask.chief, ask.face === ''])).toEqual([
            ['cos', true, true],
            ['s1', false, false],
        ])
        expect(snapshot.workers.map(worker => [worker.chief, worker.face])).toEqual([[true, '']])
        expect(drawn).toEqual(['nova'])
    })

    it('names the workspace of its crew, for the watch to send it back with each request', () => {
        expect(snapshotOf([]).workspaceId).toBe(7)
    })

    it('names the Chief of Staff as the workspace did', () => {
        expect(snapshotOf([]).labels).toMatchObject({ askChief: 'Ask the Chief of Staff', chiefName: 'Chief of Staff', settled: 'All settled', needsYou: 'Needs you', appName: 'Rerun', locale: 'en' })
        expect(snapshotOf([], [], [], 'Maya').labels).toMatchObject({ askChief: 'Ask Maya', chiefName: 'Maya' })
    })
})
