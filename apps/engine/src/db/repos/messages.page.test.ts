import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-message-page-'))
process.env.RERUN_API_KEY = ''

const { beforeEach, describe, expect, it, vi } = await import('vitest')
const { appendMessage, listMessageTurns, listMessages, listMessagesAfter, listMessagesFrom } = await import('./messages.js')

const agent = 'pageagent'
let session = ''
let ids: Record<string, string> = {}

// Three turns written within the same millisecond, the way a run writes its rows: the second one ends
// on a tool call whose result is a row of its own.
beforeEach(async () => {
    session = `s-${Math.random().toString(36).slice(2)}`
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'))
    const first = await appendMessage(agent, session, { role: 'user', content: 'first' })
    const firstReply = await appendMessage(agent, session, { role: 'assistant', content: 'one' })
    const second = await appendMessage(agent, session, { role: 'user', content: 'second' })
    const call = await appendMessage(agent, session, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: {} }] })
    const result = await appendMessage(agent, session, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'search', output: { type: 'text', value: 'ok' } }] })
    const answer = await appendMessage(agent, session, { role: 'assistant', content: 'two' })
    const third = await appendMessage(agent, session, { role: 'user', content: 'third' })
    const thirdReply = await appendMessage(agent, session, { role: 'assistant', content: 'three' })
    vi.useRealTimers()
    ids = { first: first.id, firstReply: firstReply.id, second: second.id, call: call.id, result: result.id, answer: answer.id, third: third.id, thirdReply: thirdReply.id }
})

const idsOf = (rows: { id: string }[]) => rows.map(row => row.id)

describe('listMessagesAfter', () => {
    // A summary that stops at a row of the run must not drop the rows written in its millisecond.
    it('returns every row after the one a summary stops at, those of the same millisecond included', async () => {
        expect(idsOf(await listMessagesAfter(agent, session, { id: ids.result, createdAt: '2026-12-03T10:00:00.000Z' }))).toEqual([ids.answer, ids.third, ids.thirdReply])
    })

    it('falls back on the time alone when that row is gone', async () => {
        expect(await listMessagesAfter(agent, session, { id: 'deleted', createdAt: '2026-12-03T10:00:00.000Z' })).toEqual([])
    })
})

describe('listMessages', () => {
    it('keeps the order rows were written in when they share a millisecond', async () => {
        expect(idsOf(await listMessages(agent, session))).toEqual(Object.values(ids))
    })
})

describe('listMessageTurns', () => {
    it('reads the last turns, from a message of the user on, and points at the page before', async () => {
        const page = await listMessageTurns(agent, session, 2)
        expect(idsOf(page!.messages)).toEqual([ids.second, ids.call, ids.result, ids.answer, ids.third, ids.thirdReply])
        expect(page!.olderCursor).toBe(ids.second)
    })

    it('reads the turns before a message, a tool call with its result', async () => {
        const page = await listMessageTurns(agent, session, 1, ids.third)
        expect(idsOf(page!.messages)).toEqual([ids.second, ids.call, ids.result, ids.answer])
        expect(page!.olderCursor).toBe(ids.second)
    })

    it('reaches the first message, and says there is nothing before it', async () => {
        const page = await listMessageTurns(agent, session, 5, ids.second)
        expect(idsOf(page!.messages)).toEqual([ids.first, ids.firstReply])
        expect(page!.olderCursor).toBeNull()
        expect((await listMessageTurns(agent, session, 30))!.olderCursor).toBeNull()
    })

    it('answers null for a message that is not in the conversation', async () => {
        expect(await listMessageTurns(agent, session, 2, 'gone')).toBeNull()
        expect(await listMessageTurns(agent, 'other-session', 2, ids.third)).toBeNull()
    })

    it('keeps a conversation that opens on a reply, before any message of the user', async () => {
        const opened = `s-${Math.random().toString(36).slice(2)}`
        const hello = await appendMessage(agent, opened, { role: 'assistant', content: 'hello' })
        const ask = await appendMessage(agent, opened, { role: 'user', content: 'hi' })
        const page = await listMessageTurns(agent, opened, 1)
        expect(idsOf(page!.messages)).toEqual([ask.id])
        expect(page!.olderCursor).toBe(ask.id)
        const before = await listMessageTurns(agent, opened, 1, ask.id)
        expect(idsOf(before!.messages)).toEqual([hello.id])
        expect(before!.olderCursor).toBeNull()
    })
})

describe('listMessagesFrom', () => {
    it('reads a message and everything after it', async () => {
        const page = await listMessagesFrom(agent, session, ids.third)
        expect(idsOf(page!.messages)).toEqual([ids.third, ids.thirdReply])
        expect(page!.olderCursor).toBe(ids.third)
    })

    it('answers null once the message is gone', async () => {
        expect(await listMessagesFrom(agent, session, 'gone')).toBeNull()
    })
})
