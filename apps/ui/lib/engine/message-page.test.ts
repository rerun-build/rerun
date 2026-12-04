import { describe, expect, it } from 'vitest'

import { pageOfMessages } from './message-page'
import type { EngineMessage } from './types'

const row = (id: string, role: EngineMessage['role']): EngineMessage => ({ id, sessionId: 's', role, contentJson: '""', toolCallsJson: null, createdAt: '2026-12-03T10:00:00.000Z' })

// Three turns, the second one with a tool call whose result is a row of its own.
const all = [row('u1', 'user'), row('a1', 'assistant'), row('u2', 'user'), row('call', 'assistant'), row('result', 'tool'), row('a2', 'assistant'), row('u3', 'user'), row('a3', 'assistant')]
const ids = (page: ReturnType<typeof pageOfMessages>) => page?.messages.map(message => message.id)

describe('pageOfMessages, what an engine without paging is cut to', () => {
    it('keeps the last turns, from a message of the user on', () => {
        const page = pageOfMessages(all, { turns: 2 })
        expect(ids(page)).toEqual(['u2', 'call', 'result', 'a2', 'u3', 'a3'])
        expect(page?.olderCursor).toBe('u2')
    })

    it('reads the turns before a message, a tool call with its result', () => {
        const page = pageOfMessages(all, { turns: 1, before: 'u3' })
        expect(ids(page)).toEqual(['u2', 'call', 'result', 'a2'])
        expect(page?.olderCursor).toBe('u2')
    })

    it('reaches the start and says nothing is older', () => {
        expect(pageOfMessages(all, { turns: 30 })?.olderCursor).toBeNull()
        expect(ids(pageOfMessages(all, { turns: 5, before: 'u2' }))).toEqual(['u1', 'a1'])
    })

    it('reads a message and what follows it', () => {
        expect(ids(pageOfMessages(all, { from: 'u3' }))).toEqual(['u3', 'a3'])
        expect(pageOfMessages(all, { from: 'u1' })?.olderCursor).toBeNull()
    })

    it('answers null for a message that is not there', () => {
        expect(pageOfMessages(all, { from: 'gone' })).toBeNull()
        expect(pageOfMessages(all, { turns: 2, before: 'gone' })).toBeNull()
    })
})
