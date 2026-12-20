// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TranscriptTail } from '@/lib/chat/session-snapshot'

import { useEngineConversation } from './useEngineConversation'

vi.mock('@/app/api/_actions/agent.actions', () => ({ getRunAction: vi.fn(async () => null) }))
vi.mock('@/hooks/useTranscriptCatchUp', () => ({ useTranscriptCatchUp: () => {} }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

// RER-1510: a card answered from the island, the inbox, a phone or by a teammate stayed on screen, and
// answering it there ran its action a second time. The hub now refuses an answer that names a card the
// conversation no longer waits on; the chat reads the conversation again instead of showing an error.

const card: UIMessage[] = [
    { id: 'engine-u1', role: 'user', parts: [{ type: 'text', text: 'Prepare the weekly report' }] },
    { id: 'engine-a1', role: 'assistant', parts: [{ type: 'tool-request_approval', toolCallId: 'call-1', state: 'input-available', input: { approvals: [{ action: 'Send the weekly report' }] } } as never] },
]
const answeredElsewhere: UIMessage[] = [
    card[0],
    { id: 'engine-a1', role: 'assistant', parts: [{ type: 'tool-request_approval', toolCallId: 'call-1', state: 'output-available', input: { approvals: [{ action: 'Send the weekly report' }] }, output: 'ok' } as never] },
    { id: 'engine-u2', role: 'user', parts: [{ type: 'text', text: 'Here are my approval decisions: …' }] },
    { id: 'engine-a2', role: 'assistant', parts: [{ type: 'text', text: 'The weekly report was sent.' }] },
]

type Harness = { current: ReturnType<typeof useEngineConversation> | null }

let root: Root | null = null

async function mount(answer: () => Response, { readFails = false } = {}) {
    const fetch = vi.fn(async () => answer())
    const fetchTail = vi.fn(async (from: string | null): Promise<TranscriptTail | null> => readFails ? null : ({ messages: answeredElsewhere.slice(from ? answeredElsewhere.findIndex(m => m.id === from) : 0) as never, olderCursor: null, from }))
    const harness: Harness = { current: null }
    const transport = { api: '/api/chat', body: () => ({ agentId: 'agent', sessionId: 'conv-1' }), resumeApi: () => '/api/chat/resume', fetch: fetch as typeof globalThis.fetch }
    function Chat() {
        harness.current = useEngineConversation({ chatId: 'chat', conversationId: 'conv-1', transport, history: { fetchTail, fetchOlder: async () => ({ messages: [], olderCursor: null }) } })
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Chat)))
    await act(async () => harness.current!.setMessages(card))
    return { harness, fetch, fetchTail }
}

// The chat throttles what it draws (`experimental_throttle`): a few of its periods let it catch up.
const SETTLE_MS = 400

async function answerTheCard(harness: Harness) {
    await act(async () => void harness.current!.send({ text: 'Here are my approval decisions: …' }, { body: { answering: 'call-1' } }))
    await act(() => new Promise<void>(resolve => setTimeout(resolve, SETTLE_MS)))
}

afterEach(() => {
    act(() => root?.unmount())
    root = null
})

describe('useEngineConversation answering a card', () => {
    it('names the card it answers', async () => {
        const { harness, fetch } = await mount(() => Response.json({ error: 'request_already_answered' }, { status: 409 }))
        await answerTheCard(harness)
        const init = fetch.mock.calls[0] as unknown as [string, RequestInit]
        expect(JSON.parse(String(init[1].body))).toMatchObject({ answering: 'call-1', text: 'Here are my approval decisions: …' })
    })

    it('shows the answer given elsewhere and what followed, with no error, once the hub says the card was answered', async () => {
        const { harness, fetchTail } = await mount(() => Response.json({ error: 'request_already_answered' }, { status: 409 }))
        await answerTheCard(harness)
        expect(fetchTail).toHaveBeenCalledWith('engine-u1')
        expect(harness.current!.messages.map(m => m.id)).toEqual(['engine-u1', 'engine-a1', 'engine-u2', 'engine-a2'])
        expect(harness.current!.error).toBeUndefined()
        expect(harness.current!.status).toBe('ready')
    })

    it('takes the answer back off the screen when the conversation cannot be read again', async () => {
        const { harness } = await mount(() => Response.json({ error: 'request_already_answered' }, { status: 409 }), { readFails: true })
        await answerTheCard(harness)
        expect(harness.current!.messages.map(m => m.id)).toEqual(['engine-u1', 'engine-a1'])
        expect(harness.current!.error).toBeUndefined()
    })

    it('keeps a refusal of another kind on screen', async () => {
        const { harness, fetchTail } = await mount(() => Response.json({ error: 'session_archived' }, { status: 409 }))
        await answerTheCard(harness)
        expect(harness.current!.error?.message).toContain('session_archived')
        expect(fetchTail).not.toHaveBeenCalled()
    })
})
