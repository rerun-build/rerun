import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-quiet-routine-'))
process.env.RERUN_LOG_LEVEL = 'fatal'

const { describe, expect, it } = await import('vitest')
const { dropQuietTurn, ranQuiet } = await import('./quiet-routine.js')
const { appendMessage, listMessages, searchSessionMessages } = await import('../../db/repos/messages.js')
const { createSession } = await import('../../db/repos/sessions.js')

type ModelMessage = import('ai').ModelMessage

const inChat = { source: 'schedule', slug: 'refunds', name: 'Refunds', inConversation: true } as const

describe('a quiet routine run in its conversation (RER-1295)', () => {
    it('is quiet only in its conversation, once it said nothing new and asks nothing', () => {
        expect(ranQuiet(inChat, false, [])).toBe(false)
        expect(ranQuiet(inChat, true, [])).toBe(true)
        expect(ranQuiet({ source: 'schedule', slug: 'refunds', name: 'Refunds' }, true, [])).toBe(false)
        expect(ranQuiet({ ...inChat, oneOff: true }, true, [])).toBe(false)
        expect(ranQuiet({ source: 'chat' }, true, [])).toBe(false)
        const card: ModelMessage[] = [{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'q1', toolName: 'ask_user', input: { question: 'Refund this one?' } }] }]
        expect(ranQuiet(inChat, true, card)).toBe(false)
    })

    it('leaves the conversation as it was before the run', async () => {
        const session = await createSession('a1', 'Refunds')
        await appendMessage('a1', session.id, { role: 'user', content: 'Check the refund requests every 10 minutes.' })
        await appendMessage('a1', session.id, { role: 'assistant', content: 'Done, I only write when one comes in.' })
        const request = await appendMessage('a1', session.id, { role: 'user', content: '<scheduled_run schedule="refunds" name="Refunds">\nCheck the refund requests.\n</scheduled_run>' })
        await appendMessage('a1', session.id, { role: 'assistant', content: 'Zebracorn: no refund request since the last check.' })
        await dropQuietTurn('a1', session.id, 'refunds', request)
        expect((await listMessages('a1', session.id)).map(row => row.role)).toEqual(['user', 'assistant'])
        expect(await searchSessionMessages('a1', session.id, 'Zebracorn', 5)).toEqual([])
    })

    it('finds the routine message itself when a backup carried the run on', async () => {
        const session = await createSession('a1', 'Refunds')
        const marker = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text: 'Workspace state' }, { type: 'text' as const, text }, { type: 'text' as const, text: 'Now: 10:40' }] })
        await appendMessage('a1', session.id, marker('<scheduled_run schedule="refunds" name="Refunds">\nCheck the refund requests.\n</scheduled_run>'))
        await appendMessage('a1', session.id, { role: 'assistant', content: 'One refund request came in from Acme.' })
        await appendMessage('a1', session.id, marker('<scheduled_run schedule="refunds" name="Refunds">\nCheck the refund requests.\n</scheduled_run>'))
        await appendMessage('a1', session.id, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 't1', toolName: 'read_inbox', input: {} }] })
        await dropQuietTurn('a1', session.id, 'refunds', undefined)
        expect((await listMessages('a1', session.id)).map(row => row.role)).toEqual(['user', 'assistant'])
        expect(await searchSessionMessages('a1', session.id, 'Acme', 5)).toHaveLength(1)
    })

    it('leaves the conversation alone when its last message is not that routine', async () => {
        const session = await createSession('a1', 'Refunds')
        await appendMessage('a1', session.id, { role: 'user', content: 'Check the refund requests every 10 minutes.' })
        await appendMessage('a1', session.id, { role: 'assistant', content: 'Done.' })
        await dropQuietTurn('a1', session.id, 'refunds', undefined)
        expect(await listMessages('a1', session.id)).toHaveLength(2)
    })
})
