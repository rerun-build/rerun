// @vitest-environment happy-dom
import { act, createElement, useLayoutEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TranscriptPage, TranscriptTail } from '@/lib/chat/session-snapshot'

import { useConversationWindow } from './useConversationWindow'

type Message = { id: string; role: 'user' | 'assistant' }
const user = (id: string): Message => ({ id, role: 'user' })
const reply = (id: string): Message => ({ id, role: 'assistant' })

type Window = ReturnType<typeof useConversationWindow<Message>> & { messages: Message[]; setMessages: (messages: Message[]) => void }

let root: Root
let host: HTMLDivElement
const probe: { current: Window | null } = { current: null }
const fetchTail = vi.fn<(from: string | null) => Promise<TranscriptTail | null>>()
const fetchOlder = vi.fn<(before: string) => Promise<TranscriptPage>>()
const onUsage = vi.fn()

function Probe({ start, seekId, conversationId = 'c1' }: { start: Message[]; seekId?: string; conversationId?: string }) {
    const [messages, setMessages] = useState(start)
    const messagesRef = useRef(messages)
    useLayoutEffect(() => {
        messagesRef.current = messages
    })
    const window = useConversationWindow({ conversationId, messages, messagesRef, setMessages, fetchTail, fetchOlder, seekId, onUsage })
    useLayoutEffect(() => {
        probe.current = { ...window, messages, setMessages }
    })
    return null
}

async function mount(start: Message[], olderCursor: string | null, seekId?: string) {
    await act(async () => root.render(createElement(Probe, { start, seekId })))
    await act(async () => probe.current!.openOn({ olderCursor }))
}

async function switchTo(conversationId: string, start: Message[]) {
    await act(async () => root.render(createElement(Probe, { start, conversationId })))
}

const ids = () => probe.current!.messages.map(message => message.id)

beforeEach(() => {
    host = document.createElement('div')
    root = createRoot(host)
    fetchTail.mockReset()
    fetchOlder.mockReset()
    onUsage.mockReset()
})

afterEach(() => act(() => root.unmount()))

describe('useConversationWindow', () => {
    it('puts older turns above when the person scrolls up, and stops at the first message', async () => {
        await mount([user('engine-u2'), reply('engine-a2')], 'engine-u2')
        fetchOlder.mockResolvedValue({ messages: [user('engine-u1'), reply('engine-a1')] as never, olderCursor: null })

        await act(() => probe.current!.loadOlder())

        expect(fetchOlder).toHaveBeenCalledWith('engine-u2')
        expect(ids()).toEqual(['engine-u1', 'engine-a1', 'engine-u2', 'engine-a2'])
        expect(probe.current!.olderLeft).toBe(false)
    })

    it('offers to try again when older turns could not be read', async () => {
        await mount([user('engine-u2')], 'engine-u2')
        fetchOlder.mockRejectedValue(new Error('503'))

        await act(() => probe.current!.loadOlder())

        expect(probe.current!.olderFailed).toBe(true)
        expect(ids()).toEqual(['engine-u2'])
        act(() => probe.current!.retryOlder())
        expect(probe.current!.olderFailed).toBe(false)
    })

    it('reads only what follows the last message of the user once a run moved the conversation', async () => {
        await mount([user('engine-u1'), reply('engine-a1'), user('engine-u2'), reply('sdk-streamed')], 'engine-u1')
        fetchTail.mockResolvedValue({ messages: [user('engine-u2'), reply('engine-a2')] as never, olderCursor: 'engine-u2', from: 'engine-u2' })

        const history = await probe.current!.readHistory()

        expect(fetchTail).toHaveBeenCalledWith('engine-u2')
        expect(history.map(message => message.id)).toEqual(['engine-u1', 'engine-a1', 'engine-u2', 'engine-a2'])
        expect(probe.current!.olderLeft).toBe(true)
    })

    it('hands over the usage a tail was read with only once that read is put on screen', async () => {
        await mount([user('engine-u1'), reply('sdk-streamed')], null)
        const usage = { usage: { totalTokens: 40 }, provider: null, conversationTokens: 900 }
        fetchTail.mockResolvedValue({ messages: [user('engine-u1'), reply('engine-a1')] as never, olderCursor: null, from: 'engine-u1', usage })

        const history = await probe.current!.readHistory()
        expect(onUsage).not.toHaveBeenCalled()

        act(() => probe.current!.applyHistory(history))
        expect(onUsage).toHaveBeenCalledWith(usage)
        expect(ids()).toEqual(['engine-u1', 'engine-a1'])
    })

    it('leaves the usage alone for a read that carries none', async () => {
        await mount([user('engine-u1'), reply('sdk-streamed')], null)
        fetchTail.mockResolvedValue({ messages: [user('engine-u1'), reply('engine-a1')] as never, olderCursor: null, from: 'engine-u1' })

        const history = await probe.current!.readHistory()
        act(() => probe.current!.applyHistory(history))

        expect(onUsage).not.toHaveBeenCalled()
    })

    it('keeps older turns read while the history was on its way', async () => {
        await mount([user('engine-u2'), reply('engine-a2')], 'engine-u2')
        fetchOlder.mockResolvedValue({ messages: [user('engine-u1')] as never, olderCursor: null })
        await act(() => probe.current!.loadOlder())

        act(() => probe.current!.applyHistory([user('engine-u2'), reply('engine-a2-done')]))

        expect(ids()).toEqual(['engine-u1', 'engine-u2', 'engine-a2-done'])
    })

    it('starts over on the last turns when the message it read from is gone', async () => {
        await mount([user('engine-u1')], null)
        fetchTail.mockResolvedValue({ messages: [user('engine-u7')] as never, olderCursor: 'engine-u7', from: null })

        const history = await act(() => probe.current!.readHistory())

        expect(history.map(message => message.id)).toEqual(['engine-u7'])
        expect(probe.current!.olderLeft).toBe(true)
    })

    it('drops older turns that come back once another conversation took the screen', async () => {
        await mount([user('engine-u2'), reply('engine-a2')], 'engine-u2')
        let answer: (page: TranscriptPage) => void = () => {}
        fetchOlder.mockReturnValue(new Promise(resolve => (answer = resolve)))

        let loading: Promise<void> = Promise.resolve()
        act(() => {
            loading = probe.current!.loadOlder()
        })
        await switchTo('c2', [user('engine-t1')])
        await act(async () => {
            answer({ messages: [user('engine-u1')] as never, olderCursor: null })
            await loading
        })

        expect(ids()).toEqual(['engine-u2', 'engine-a2'])
    })

    it('refuses a history read once another conversation took the screen', async () => {
        await mount([user('engine-u2')], 'engine-u2')
        let answer: (tail: TranscriptTail) => void = () => {}
        fetchTail.mockReturnValue(new Promise(resolve => (answer = resolve)))

        const reading = probe.current!.readHistory()
        await switchTo('c2', [user('engine-u2')])
        answer({ messages: [user('engine-u9')] as never, olderCursor: null, from: null })

        await expect(reading).rejects.toThrow()
        expect(probe.current!.olderLeft).toBe(false)
    })

    it('reads as many turns as a chat streamed in this tab holds, one more written meanwhile', async () => {
        const streamed = Array.from({ length: 35 }, (_, i) => [user(`sdk-u${i}`), reply(`sdk-a${i}`)]).flat()
        await mount(streamed, null)
        fetchTail.mockResolvedValue({ messages: [] as never, olderCursor: null, from: null })

        await act(() => probe.current!.readHistory())

        expect(fetchTail).toHaveBeenCalledWith(null, 36)
    })

    it('reads from the last message of the user when the chat holds one of the engine', async () => {
        await mount([user('engine-u1'), reply('sdk-a1')], null)
        fetchTail.mockResolvedValue({ messages: [user('engine-u1')] as never, olderCursor: null, from: 'engine-u1' })

        await act(() => probe.current!.readHistory())

        expect(fetchTail).toHaveBeenCalledWith('engine-u1')
    })

    it('reads further back until the message a link opened the conversation on is there', async () => {
        fetchOlder
            .mockResolvedValueOnce({ messages: [user('engine-u2')] as never, olderCursor: 'engine-u2' })
            .mockResolvedValueOnce({ messages: [user('engine-u1')] as never, olderCursor: null })
        await mount([user('engine-u3')], 'engine-u3', 'engine-u1')

        await act(async () => {
            await vi.waitFor(() => expect(ids()).toContain('engine-u1'))
        })

        expect(fetchOlder).toHaveBeenCalledTimes(2)
        expect(ids()).toEqual(['engine-u1', 'engine-u2', 'engine-u3'])
    })
})
