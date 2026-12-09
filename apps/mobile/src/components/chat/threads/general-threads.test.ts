import type { Conversation } from '@rerun/contracts'

import { generalThreadsOf, originChoices, threadGroups, threadOrigins, threadsFrom, waitingThreadCount, withOlderThreads, type ThreadItem } from '@/components/chat/threads/general-threads'

const conversation = (id: string | null, createdAt: string | undefined, extra: Partial<Conversation> = {}): Conversation => ({ id, agentId: 'a', engineSessionId: `engine-${id}`, title: `${id} title`, status: 'idle', source: 'dashboard', updatedAt: '2026-11-10T09:00:00Z', originAgentName: null, kind: 'thread', createdAt, ...extra })

describe('generalThreadsOf', () => {
    it('keeps the threads with their opening message, General left out', () => {
        const threads = generalThreadsOf([conversation('g', '2026-11-08T08:00:00Z', { kind: 'general' }), conversation('t', '2026-11-08T10:00:00Z', { firstMessage: 'Plan the posts', automationName: null, outcome: null })])
        expect(threads).toEqual([{ id: 't', title: 't title', status: 'idle', source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-11-08T10:00:00Z', firstMessage: 'Plan the posts' }])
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

describe('threadGroups', () => {
    const thread = (id: string, status: ThreadItem['status']): ThreadItem => ({ id, title: id, status, source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: '2026-11-08T08:00:00Z' })

    it('puts what waits on the person first, a failure included, then what runs, then the rest', () => {
        const groups = threadGroups([thread('done', 'idle'), thread('asks', 'awaiting_question'), thread('runs', 'working'), thread('failed', 'error'), thread('approve', 'awaiting_approval')])
        expect(groups.map(group => [group.key, group.threads.map(item => item.id)])).toEqual([
            ['needsYou', ['asks', 'failed', 'approve']],
            ['working', ['runs']],
            ['done', ['done']],
        ])
    })

    it('leaves empty groups out and counts what waits', () => {
        const threads = [thread('a', 'idle'), thread('b', 'error')]
        expect(threadGroups(threads).map(group => group.key)).toEqual(['needsYou', 'done'])
        expect(waitingThreadCount(threads)).toBe(1)
        expect(threadGroups([])).toEqual([])
    })
})

describe('the origin of a thread', () => {
    const from = (id: string, source: ThreadItem['source']): ThreadItem => ({ id, title: id, status: 'idle', source, automationName: null, outcome: null, originAgentName: null, createdAt: '2026-11-08T08:00:00Z' })

    it('tells a chat, a routine, a webhook and another coworker apart', () => {
        const threads = (['dashboard', 'builder', 'api', 'schedule', 'trigger', 'agent', 'delegate'] as const).map(source => from(source, source))
        expect(threadsFrom(threads, 'chat').map(thread => thread.id)).toEqual(['dashboard', 'builder', 'api'])
        expect(threadsFrom(threads, 'routine').map(thread => thread.id)).toEqual(['schedule'])
        expect(threadsFrom(threads, 'webhook').map(thread => thread.id)).toEqual(['trigger'])
        expect(threadsFrom(threads, 'coworker').map(thread => thread.id)).toEqual(['agent', 'delegate'])
    })

    it('lists the origins the threads hold, in a fixed order, with how many each started', () => {
        const threads = [from('w1', 'trigger'), from('c1', 'dashboard'), from('w2', 'trigger'), from('a1', 'delegate')]
        expect(threadOrigins(threads)).toEqual([
            { origin: 'chat', count: 1 },
            { origin: 'webhook', count: 2 },
            { origin: 'coworker', count: 1 },
        ])
        expect(threadOrigins([])).toEqual([])
    })

    it('offers every origin, uncounted, while the list does not hold every thread', () => {
        const threads = [from('w1', 'trigger'), from('w2', 'trigger')]
        expect(originChoices(threads, true)).toEqual([{ origin: 'webhook', count: 2 }])
        expect(originChoices(threads, false)).toEqual([
            { origin: 'chat', count: null },
            { origin: 'routine', count: null },
            { origin: 'webhook', count: null },
            { origin: 'coworker', count: null },
        ])
    })

    it('keeps the threads of one origin, or all of them', () => {
        const threads = [from('w1', 'trigger'), from('r1', 'schedule'), from('w2', 'trigger')]
        expect(threadsFrom(threads, 'webhook').map(thread => thread.id)).toEqual(['w1', 'w2'])
        expect(threadsFrom(threads, 'all').map(thread => thread.id)).toEqual(['w1', 'r1', 'w2'])
    })
})
