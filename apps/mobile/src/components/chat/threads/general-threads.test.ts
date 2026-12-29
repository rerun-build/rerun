import type { Conversation } from '@rerun/contracts'

import { generalThreadsOf, placesHeld, threadsIn, waitingThreads, withOlderThreads, type ThreadItem } from '@/components/chat/threads/general-threads'

const conversation = (id: string | null, createdAt: string | undefined, extra: Partial<Conversation> = {}): Conversation => ({ id, agentId: 'a', engineSessionId: `engine-${id}`, title: `${id} title`, status: 'idle', source: 'dashboard', updatedAt: '2026-11-10T09:00:00Z', originAgentName: null, kind: 'thread', createdAt, ...extra })

describe('generalThreadsOf', () => {
    it('keeps the threads with their opening message, General left out', () => {
        const threads = generalThreadsOf([conversation('g', '2026-11-08T08:00:00Z', { kind: 'general' }), conversation('t', '2026-11-08T10:00:00Z', { firstMessage: 'Plan the posts', automationName: null, outcome: null })])
        expect(threads).toEqual([{ id: 't', title: 't title', status: 'idle', source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-11-08T10:00:00Z', updatedAt: '2026-11-10T09:00:00Z', firstMessage: 'Plan the posts' }])
    })

    it('leaves out a conversation nobody adopted yet, and one from a hub that does not date it', () => {
        expect(generalThreadsOf([conversation(null, '2026-11-08T10:00:00Z'), conversation('old', undefined)])).toEqual([])
    })

    it('keeps them newest first, and the threads read further back below them, never twice', () => {
        const threads = generalThreadsOf([conversation('a', '2026-11-08T08:00:00Z'), conversation('b', '2026-11-08T10:00:00Z')])
        expect(threads.map(thread => thread.id)).toEqual(['b', 'a'])
        expect(withOlderThreads(threads, [threads[1], { ...threads[1], id: 'z', createdAt: '2026-11-07T08:00:00Z' }]).map(thread => thread.id)).toEqual(['b', 'a', 'z'])
    })
})

describe('what waits on the person', () => {
    const thread = (id: string, status: ThreadItem['status']): ThreadItem => ({ id, title: id, status, source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-11-08T08:00:00Z', updatedAt: '2026-11-08T08:00:00Z' })

    it('is a question, an approval or a failure, in the order they came', () => {
        const threads = [thread('done', 'idle'), thread('asks', 'awaiting_question'), thread('runs', 'working'), thread('failed', 'error'), thread('approve', 'awaiting_approval')]
        expect(waitingThreads(threads).map(item => item.id)).toEqual(['asks', 'failed', 'approve'])
        expect(waitingThreads([])).toEqual([])
    })
})

describe('the place of a thread', () => {
    const from = (id: string, source: ThreadItem['source'], automationName: string | null = null): ThreadItem => ({ id, title: id, status: 'idle', source, automationName, outcome: null, originAgentName: null, createdAt: '2026-11-08T08:00:00Z', updatedAt: '2026-11-08T08:00:00Z' })

    it('tells a chat and another coworker apart', () => {
        const threads = (['dashboard', 'builder', 'api', 'schedule', 'trigger', 'agent', 'delegate'] as const).map(source => from(source, source))
        expect(threadsIn(threads, { origin: 'chat' }).map(thread => thread.id)).toEqual(['dashboard', 'builder', 'api'])
        expect(threadsIn(threads, { origin: 'coworker' }).map(thread => thread.id)).toEqual(['agent', 'delegate'])
        expect(threadsIn(threads, {}).map(thread => thread.id)).toHaveLength(7)
    })

    it('keeps the runs of one routine, named by their routine or by their title', () => {
        const threads = [from('r1', 'schedule', 'Weekly leads'), from('Daily digest', 'trigger'), from('r2', 'schedule', 'Weekly leads'), from('chat', 'dashboard', 'Weekly leads')]
        expect(threadsIn(threads, { routine: { name: 'Weekly leads', byTitle: false } }).map(thread => thread.id)).toEqual(['r1', 'r2'])
        expect(threadsIn(threads, { routine: { name: 'Daily digest', byTitle: true } }).map(thread => thread.id)).toEqual(['Daily digest'])
    })

    it('finds the places in the threads it holds when the hub cannot count them, each routine from its newest run', () => {
        const run = (id: string, source: ThreadItem['source'], automationName: string | null, outcome: ThreadItem['outcome'] = null): ThreadItem => ({ ...from(id, source, automationName), outcome })
        const held = [run('r2', 'schedule', 'Weekly leads', 'failed'), from('chat', 'dashboard'), run('Daily digest', 'trigger', null), run('r1', 'schedule', 'Weekly leads')]
        expect(placesHeld(held)).toEqual({
            fromCoworkers: false,
            routines: [
                { name: 'Weekly leads', byTitle: false, source: 'schedule', lastFailed: true },
                { name: 'Daily digest', byTitle: true, source: 'trigger', lastFailed: false },
            ],
        })
        expect(placesHeld([from('d', 'delegate')]).fromCoworkers).toBe(true)
    })
})
