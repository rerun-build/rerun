import { describe, expect, it } from 'vitest'

import { enqueueQueued, promoteQueued, rebindQueue, rewriteQueued, type QueuedMessage } from './chat-queue.js'

const message = (id: string, behindRunId: string | null = 'run-1'): QueuedMessage => ({ id, text: id, createdAt: 1, behindRunId })
const ids = (queue: QueuedMessage[]) => queue.map(item => item.id)

describe('enqueueQueued', () => {
    it('puts a message last in line, or first when it leaves next', () => {
        const queue = [message('a'), message('b')]
        expect(ids(enqueueQueued(queue, message('c')))).toEqual(['a', 'b', 'c'])
        expect(ids(enqueueQueued(queue, message('c'), true))).toEqual(['c', 'a', 'b'])
        expect(ids(queue)).toEqual(['a', 'b'])
    })
})

describe('promoteQueued', () => {
    it('puts a message first and keeps the order of the others', () => {
        expect(ids(promoteQueued([message('a'), message('b'), message('c')], 'c'))).toEqual(['c', 'a', 'b'])
    })

    it('leaves the queue as it is when the message is no longer there', () => {
        const queue = [message('a')]
        expect(promoteQueued(queue, 'gone')).toBe(queue)
    })
})

describe('rewriteQueued', () => {
    it('changes the words of a message where it stands', () => {
        const queue = [message('a'), message('b'), message('c')]
        expect(rewriteQueued(queue, 'b', 'other words')).toEqual([message('a'), { ...message('b'), text: 'other words' }, message('c')])
    })

    it('never brings back a message that has left', () => {
        expect(ids(rewriteQueued([message('a')], 'gone', 'other words'))).toEqual(['a'])
    })
})

describe('rebindQueue', () => {
    it('puts every message behind the run, whatever each one waited for', () => {
        const queue = [message('a', 'run-1'), message('b', null)]
        expect(rebindQueue(queue, 'run-2').map(item => item.behindRunId)).toEqual(['run-2', 'run-2'])
        expect(queue.map(item => item.behindRunId)).toEqual(['run-1', null])
    })

    it('keeps the same array when they all wait behind it already', () => {
        const queue = [message('a'), message('b')]
        expect(rebindQueue(queue, 'run-1')).toBe(queue)
    })
})
