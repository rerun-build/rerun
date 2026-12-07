// @vitest-environment happy-dom
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage, type UIMessageChunk } from 'ai'
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ReplayChatTransport, withoutStreamedReply } from '@/lib/chat/replay-transport'

import { useRunReconnect, type RunReconnectTarget } from './useRunReconnect'

// RER-813: a dropped stream picked up again showed its run twice, and a chase whose reads failed put
// back a transcript without the reply, which vanished from the screen.

const opened: UIMessageChunk[] = [
    { type: 'start' },
    { type: 'start-step' },
    { type: 'tool-input-available', toolCallId: 'c1', toolName: 'vision_analyze', input: {}, dynamic: true },
    { type: 'tool-output-available', toolCallId: 'c1', output: 'ok', dynamic: true },
    { type: 'finish-step' },
    { type: 'start-step' },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: 'A' },
    { type: 'text-end', id: 't1' },
    { type: 'finish-step' },
    { type: 'start-step' },
    { type: 'text-start', id: 't2' },
    { type: 'text-delta', id: 't2', delta: 'B' },
    { type: 'text-end', id: 't2' },
    { type: 'tool-input-available', toolCallId: 'c2', toolName: 'shell', input: {}, dynamic: true },
]
const rest: UIMessageChunk[] = [
    { type: 'tool-output-available', toolCallId: 'c2', output: 'ok', dynamic: true },
    { type: 'finish-step' },
    { type: 'start-step' },
    { type: 'text-start', id: 't3' },
    { type: 'text-delta', id: 't3', delta: 'C' },
    { type: 'text-end', id: 't3' },
    { type: 'finish-step' },
    { type: 'finish' },
]
const whole = [...opened, ...rest]

// The clock of these tests is fake; a turn of the event loop lets the chat read what already arrived.
const nextTask = () => new Promise<void>(resolve => setImmediate(resolve))

// What /api/chat and /api/chat/resume answer: the events of the run, cut by `drop` when given. Each
// event lands a task after the one before, so a cut comes once the chat has drawn what preceded it.
function sse(chunks: UIMessageChunk[], drop?: Error): Response {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
        async start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
                await nextTask()
            }
            if (drop) controller.error(drop)
            else controller.close()
        },
    })
    return new Response(body, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } })
}

type Answer = () => Response

type Harness = { current: (ReturnType<typeof useChat> & { reconnecting: boolean }) | null }

let root: Root | null = null

async function mount({ send, resumes, target, replay = true }: { send: Answer; resumes: Answer[]; target: RunReconnectTarget; replay?: boolean }) {
    const answers = [...resumes]
    const fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => (init?.method === 'POST' ? send() : (answers.shift() ?? (() => new Response(null, { status: 204 })))()))
    const harness: Harness = { current: null }
    function Chat() {
        const dropStreamedReplyRef = useRef(() => {})
        const completedRef = useRef(false)
        const transport = useRef(replay ? new ReplayChatTransport<UIMessage>(dropStreamedReplyRef, { api: '/api/chat', fetch }) : new DefaultChatTransport<UIMessage>({ api: '/api/chat', fetch })).current
        const chat = useChat<UIMessage>({
            id: 'chat',
            transport,
            onFinish: ({ isAbort, isDisconnect, isError }) => {
                if (!isAbort && !isDisconnect && !isError) completedRef.current = true
            },
        })
        dropStreamedReplyRef.current = () => chat.setMessages(withoutStreamedReply)
        const reconnecting = useRunReconnect({ error: chat.error, completedRef, start: () => target, resumeStream: chat.resumeStream, messages: chat.messages, setMessages: chat.setMessages as (messages: never[]) => void, clearError: chat.clearError })
        harness.current = { ...chat, reconnecting }
        return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(createElement(Chat)))
    return harness
}

function targetOf(overrides: Partial<RunReconnectTarget> = {}): RunReconnectTarget {
    return { runId: 'run-1', getRun: vi.fn(async () => ({ status: 'done' })), fetchMessages: vi.fn(async () => []), onSettled: vi.fn(), ...overrides }
}

// The chase waits a second between two reads of the run: the clock is moved by hand until it is over.
async function sendAndSettle(harness: Harness) {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await act(async () => void harness.current!.sendMessage({ text: 'Olha esse print' }))
    for (let tick = 0; tick < 40 && (harness.current!.reconnecting || harness.current!.status !== 'ready'); tick++) {
        await act(() => vi.advanceTimersByTimeAsync(1000))
    }
    expect(harness.current!.reconnecting).toBe(false)
    expect(harness.current!.status).toBe('ready')
}

const replies = (harness: Harness) => harness.current!.messages.filter(message => message.role === 'assistant').map(message => message.parts.flatMap(part => (part.type === 'text' ? [part.text] : [])).join(''))

afterEach(() => {
    act(() => root?.unmount())
    root = null
    vi.useRealTimers()
})

describe('useRunReconnect picking up a dropped stream', () => {
    it.each([
        ['Safari', 'Load failed'],
        ['Firefox', 'Error in input stream'],
        ['Chrome', 'network error'],
    ])('replays the run into the reply on screen after a drop on %s', async (_, message) => {
        const harness = await mount({ send: () => sse(opened, new TypeError(message)), resumes: [() => sse(whole)], target: targetOf() })
        await sendAndSettle(harness)
        expect(replies(harness)).toEqual(['ABC'])
    })

    it('keeps a single reply when the replay drops too', async () => {
        const harness = await mount({ send: () => sse(opened, new TypeError('Load failed')), resumes: [() => sse(opened.slice(0, 9), new TypeError('Load failed')), () => sse(whole)], target: targetOf({ getRun: vi.fn(async () => ({ status: 'running' })) }) })
        await sendAndSettle(harness)
        expect(replies(harness)).toEqual(['ABC'])
    })

    // `useChat` hands the SDK a transport without `resumeStreamIsReplay`: the replay is written after
    // what the dropped stream drew, in the same reply on Chrome (the case of RER-813), in a second one elsewhere.
    it.each([
        ['Chrome', 'network error', ['ABABC']],
        ['Safari', 'Load failed', ['AB', 'ABC']],
    ])('showed the run twice on %s without the replay transport', async (_, message, shown) => {
        const harness = await mount({ send: () => sse(opened, new TypeError(message)), resumes: [() => sse(whole)], target: targetOf(), replay: false })
        await sendAndSettle(harness)
        expect(replies(harness)).toEqual(shown)
    })
})

describe('withoutStreamedReply', () => {
    const say = (id: string, role: UIMessage['role']): UIMessage => ({ id, role, parts: [] })

    it('takes off the replies this tab streamed after the last message of the user', () => {
        expect(withoutStreamedReply([say('engine-u1', 'user'), say('engine-a1', 'assistant'), say('u2', 'user'), say('a2', 'assistant'), say('a3', 'assistant')]).map(message => message.id)).toEqual(['engine-u1', 'engine-a1', 'u2'])
    })

    it('keeps a reply read back from the engine', () => {
        const read = [say('engine-u1', 'user'), say('engine-a1', 'assistant')]
        expect(withoutStreamedReply(read)).toBe(read)
    })
})

describe('useRunReconnect once nothing more comes back', () => {
    it('leaves the reply on screen when the run cannot be read and its transcript does not hold the reply yet', async () => {
        const asked: UIMessage = { id: 'engine-u1', role: 'user', parts: [{ type: 'text', text: 'Olha esse print' }] }
        const fetchMessages = vi.fn(async () => [asked])
        const harness = await mount({ send: () => sse(opened, new TypeError('Load failed')), resumes: [], target: targetOf({ getRun: vi.fn(async () => null), fetchMessages }) })
        await sendAndSettle(harness)
        expect(fetchMessages).toHaveBeenCalled()
        expect(replies(harness)).toEqual(['AB'])
    })

    it('ends quietly when every read of the run failed, without calling it dead', async () => {
        const onSettled = vi.fn()
        const harness = await mount({ send: () => sse(opened, new TypeError('Load failed')), resumes: [], target: targetOf({ getRun: vi.fn(async () => null), onSettled }) })
        await sendAndSettle(harness)
        expect(onSettled).toHaveBeenCalledWith({ errored: false, errorText: null })
    })

    it('does not call the run dead when it was read running once and every later read failed', async () => {
        const onSettled = vi.fn()
        const getRun = vi.fn<RunReconnectTarget['getRun']>().mockResolvedValueOnce({ status: 'running' }).mockResolvedValue(null)
        const harness = await mount({ send: () => sse(opened, new TypeError('Load failed')), resumes: [], target: targetOf({ getRun, onSettled }) })
        await sendAndSettle(harness)
        expect(onSettled).toHaveBeenCalledWith({ errored: false, errorText: null })
    })

    it('puts back the transcript of a run that ended while the stream was down', async () => {
        const transcript: UIMessage[] = [
            { id: 'engine-u1', role: 'user', parts: [{ type: 'text', text: 'Olha esse print' }] },
            { id: 'engine-a1', role: 'assistant', parts: [{ type: 'text', text: 'ABC' }] },
        ]
        const harness = await mount({ send: () => sse(opened, new TypeError('Load failed')), resumes: [], target: targetOf({ fetchMessages: vi.fn(async () => transcript) }) })
        await sendAndSettle(harness)
        expect(harness.current!.messages.map(message => message.id)).toEqual(['engine-u1', 'engine-a1'])
    })
})
