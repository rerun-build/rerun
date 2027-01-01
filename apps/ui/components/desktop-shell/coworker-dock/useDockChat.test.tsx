// @vitest-environment happy-dom
import type { DockChat } from '@/app/api/_services/dock-chat.service'
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The conversation of a dock's card, pinned before it moves onto the conversation hook of the app's
// chat: it opens on the latest conversation, sends through the real chat, and a send the hub refuses
// leaves nothing behind.

const dock = vi.hoisted(() => ({ chats: [] as unknown[] }))

vi.mock('@/app/api/_actions/dock-chat.actions', () => ({ listDockChatsAction: vi.fn(async () => dock.chats) }))
// Kept off the network and the realtime channel: the card follows its conversation itself.
vi.mock('@/app/api/_actions/agent.actions', () => ({ getRunAction: vi.fn(async () => null) }))
const run = vi.hoisted(() => ({ state: null as { runId: string; startedAt?: string; underWay?: boolean } | null }))
vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPartFor: vi.fn(async () => run.state) }))
vi.mock('@/hooks/useTranscriptCatchUp', () => ({ useTranscriptCatchUp: () => {} }))
vi.mock('@/hooks/useWorkspaceConnections', () => ({ refreshWorkspaceConnections: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { useDockChat } = await import('./useDockChat')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GENERAL: DockChat = { id: 'session-1', title: 'General', kind: 'general', status: 'idle', updatedAt: '2026-12-07T10:00:00.000Z', preview: 'Hello' }
const said = (id: string, role: 'user' | 'assistant', text: string, createdAt?: string) => ({ id, role, parts: [{ type: 'text', text }], ...(createdAt && { metadata: { createdAt } }) })
const FIRST_TURN = [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')]
const QUESTION = said('engine-u2', 'user', 'From my phone')
const STREAM_HEADERS = { 'Content-Type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' }

type Post = { url: string; body: Record<string, unknown> }

let root: Root | null = null
let posts: Post[] = []
let snapshot: { messages: unknown[]; activeRunId: string | null }
let replayed: string[] = []
let answer: () => Response = () => new Response(null, { status: 500 })

function streamed(headers: Record<string, string> = {}) {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of [{ type: 'start' }, { type: 'finish' }]) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
            controller.close()
        },
    })
    return new Response(body, { headers: { ...STREAM_HEADERS, ...headers } })
}

// A run still answering: its stream stays open after its first words.
function replaying(text: string) {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of [{ type: 'start' }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: text }]) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
        },
    })
    return new Response(body, { headers: STREAM_HEADERS })
}

function hub(input: string | URL | Request, init?: RequestInit) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (init?.method === 'POST') {
        posts.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> })
        return Promise.resolve(answer())
    }
    if (url.startsWith('/api/sessions/session-1/snapshot')) return Promise.resolve(Response.json(snapshot))
    if (url.startsWith('/api/chat/resume')) {
        replayed.push(new URL(url, 'http://hub').searchParams.get('runId')!)
        return Promise.resolve(replaying('On my way'))
    }
    return Promise.resolve(Response.json(null))
}

// The chat hands its messages over at most every 80ms (experimental_throttle): wait past it.
async function settle() {
    for (let i = 0; i < 4; i++) await act(async () => await new Promise(resolve => setTimeout(resolve, 100)))
}

async function mountCard(entryId = 'agent-1') {
    const card = { current: null as ReturnType<typeof useDockChat> | null, revise: async (_revision: string) => {} }
    function Card({ revision }: { revision: string }) {
        const chat = useDockChat(entryId, revision)
        useLayoutEffect(() => void Object.assign(card, { current: chat }))
        return null
    }
    root = createRoot(document.createElement('div'))
    card.revise = async revision => {
        await act(async () => root!.render(createElement(Card, { revision })))
        await settle()
    }
    await card.revise('r1')
    return card
}

async function send(card: { current: ReturnType<typeof useDockChat> | null }, text: string) {
    let accepted: boolean | null = null
    await act(async () => {
        accepted = await card.current!.send(text)
    })
    await settle()
    return accepted
}

const texts = (card: { current: ReturnType<typeof useDockChat> | null }) => card.current!.messages.map(message => `${message.role}: ${message.text}`)

describe('useDockChat', () => {
    beforeEach(() => {
        dock.chats = [GENERAL]
        posts = []
        replayed = []
        run.state = null
        snapshot = { messages: [...FIRST_TURN], activeRunId: null }
        vi.stubGlobal('fetch', vi.fn(hub))
    })
    afterEach(() => {
        act(() => root?.unmount())
        root = null
        vi.unstubAllGlobals()
    })

    it('opens on the latest conversation and reads it back', async () => {
        const card = await mountCard()

        expect(card.current!.sessionId).toBe('session-1')
        expect(card.current!.loading).toBe(false)
        expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello'])
    })

    it('sends only the new message, in the conversation on screen', async () => {
        answer = () => streamed({ 'X-Run-Id': 'run-1' })
        const card = await mountCard()

        expect(await send(card, 'More')).toBe(true)

        expect(posts).toHaveLength(1)
        expect(posts[0].url).toBe('/api/chat')
        expect(posts[0].body).toMatchObject({ agentId: 'agent-1', sessionId: 'session-1', kind: 'general', text: 'More' })
        expect(posts[0].body).not.toHaveProperty('messages')
        expect(texts(card)).toContain('user: More')
        expect(card.current!.notice).toBeNull()
    })

    it('says the coworker is busy when the hub refuses the send for a run in flight, and leaves nothing behind', async () => {
        answer = () => Response.json({ error: 'run_in_flight' }, { status: 409 })
        const card = await mountCard()

        expect(await send(card, 'More')).toBe(false)

        expect(card.current!.notice).toBe('busy')
        expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello'])
    })

    it('says the send failed on any other refusal', async () => {
        answer = () => Response.json({ error: 'Coworker not configured or not found' }, { status: 404 })
        const card = await mountCard()

        expect(await send(card, 'More')).toBe(false)

        expect(card.current!.notice).toBe('failed')
        expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello'])
    })

    it('learns the id of a new conversation from the answer to its first message', async () => {
        answer = () => streamed({ 'X-Run-Id': 'run-2', 'X-Session-Id': 'session-2' })
        const card = await mountCard()
        act(() => card.current!.pick(null))
        await settle()
        expect(texts(card)).toEqual([])

        expect(await send(card, 'A new task')).toBe(true)

        expect(posts[0].body).toMatchObject({ agentId: 'agent-1', kind: 'thread', text: 'A new task' })
        expect(card.current!.sessionId).toBe('session-2')
    })

    describe('a message sent from another device', () => {
        it('shows its question and streams its reply', async () => {
            const card = await mountCard()

            snapshot = { messages: [...FIRST_TURN, QUESTION], activeRunId: 'run-9' }
            await card.revise('r2')

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello', 'user: From my phone'])
            expect(card.current!.live).toEqual({ step: 'streaming', text: 'On my way' })
            expect(replayed).toEqual(['run-9'])
        })

        it('keeps the last reply on screen until its question is stored, then streams under it', async () => {
            const card = await mountCard()

            snapshot = { messages: [...FIRST_TURN], activeRunId: 'run-9' }
            await card.revise('r2')

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello'])
            expect(card.current!.live).toEqual({ step: 'thinking' })
            expect(card.current!.busy).toBe(true)
            expect(replayed).toEqual([])

            snapshot = { messages: [...FIRST_TURN, QUESTION], activeRunId: 'run-9' }
            await settle()
            await settle()

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello', 'user: From my phone'])
            expect(card.current!.live).toEqual({ step: 'streaming', text: 'On my way' })
            expect(replayed).toEqual(['run-9'])
        })

        it('does not take a message left unanswered for its question', async () => {
            const leftUnanswered = said('engine-u2', 'user', 'Left unanswered', '2026-12-31T08:50:00.000Z')
            const card = await mountCard()
            run.state = { runId: 'run-9', startedAt: '2026-12-31T09:00:00.000Z', underWay: false }
            snapshot = { messages: [...FIRST_TURN, leftUnanswered], activeRunId: 'run-9' }
            await card.revise('r2')

            expect(card.current!.live).toEqual({ step: 'thinking' })
            expect(replayed).toEqual([])

            snapshot = { messages: [...FIRST_TURN, leftUnanswered, said('engine-u3', 'user', 'From my phone', '2026-12-31T09:01:10.000Z')], activeRunId: 'run-9' }
            await settle()
            await settle()

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello', 'user: Left unanswered', 'user: From my phone'])
            expect(replayed).toEqual(['run-9'])
        })

        it('follows a run carried on without a question once it is under way', async () => {
            const card = await mountCard()
            run.state = { runId: 'run-9', startedAt: '2026-12-31T09:00:00.000Z', underWay: true }
            snapshot = { messages: [...FIRST_TURN], activeRunId: 'run-9' }
            await card.revise('r2')
            await settle()

            expect(replayed).toEqual(['run-9'])
        })

        it('shows the whole turn when the run ends before its question was seen', async () => {
            const card = await mountCard()
            snapshot = { messages: [...FIRST_TURN], activeRunId: 'run-9' }
            await card.revise('r2')

            snapshot = { messages: [...FIRST_TURN, QUESTION, said('engine-a2', 'assistant', 'Done')], activeRunId: null }
            await settle()
            await settle()

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello', 'user: From my phone', 'assistant: Done'])
            expect(card.current!.busy).toBe(false)
            expect(replayed).toEqual([])
        })

        it('keeps the conversation on screen when a read fails during the wait', async () => {
            const card = await mountCard()
            snapshot = { messages: [...FIRST_TURN], activeRunId: 'run-9' }
            await card.revise('r2')

            snapshot = { messages: [], activeRunId: null }
            await settle()
            await settle()

            expect(texts(card)).toEqual(['user: Hi', 'assistant: Hello'])
            expect(card.current!.live).toEqual({ step: 'thinking' })
        })

        it('lets go of the wait when another conversation is picked', async () => {
            const card = await mountCard()
            snapshot = { messages: [...FIRST_TURN], activeRunId: 'run-9' }
            await card.revise('r2')

            act(() => card.current!.pick(null))
            await settle()
            snapshot = { messages: [...FIRST_TURN, QUESTION], activeRunId: 'run-9' }
            await settle()
            await settle()

            expect(texts(card)).toEqual([])
            expect(card.current!.busy).toBe(false)
            expect(replayed).toEqual([])
        })
    })
})
