// @vitest-environment happy-dom
import type { UIMessage } from 'ai'
import { act, createElement as h, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const reading = vi.hoisted(() => {
    let id: string | null = null
    const listeners = new Set<() => void>()
    const starts: string[] = []
    const set = (next: string | null) => {
        id = next
        listeners.forEach(listener => listener())
    }
    return {
        current: () => id,
        set,
        subscribe: (listener: () => void) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        // followReply is called on every piece of the stream; a reading starts only when it is not already on that reply.
        starts,
        followReply: vi.fn((message: { id: string }) => {
            if (id === message.id) return
            starts.push(message.id)
            set(message.id)
        }),
        readReply: vi.fn((message: { id: string }) => set(message.id)),
        stopReading: vi.fn(() => set(null)),
    }
})

vi.mock('@/lib/voice/reading', async () => {
    const { useSyncExternalStore } = await import('react')
    return {
        followReply: reading.followReply,
        readReply: reading.readReply,
        stopReading: reading.stopReading,
        renameReading: vi.fn(),
        useReadingMessageId: () => useSyncExternalStore(reading.subscribe, reading.current, reading.current),
    }
})
vi.mock('@/lib/voice/read-aloud', () => ({ useReadAloud: () => true }))
vi.mock('next-intl', () => ({ useLocale: () => 'en' }))

import { useReplyReader } from './useReplyReader'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Hook = ReturnType<typeof useReplyReader>
let root: Root
const seen: { hook: Hook | null } = { hook: null }

function Harness(props: Parameters<typeof useReplyReader>[0]) {
    const hook = useReplyReader(props)
    useEffect(() => {
        seen.hook = hook
    })
    return null
}

const asked: UIMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Who answered?' }] }
const older: UIMessage = { id: 'a0', role: 'assistant', parts: [{ type: 'text', text: 'Earlier answer.' }] }
const replyOf = (text: string): UIMessage => ({ id: 'a1', role: 'assistant', parts: [{ type: 'text', text, state: 'streaming' } as never] })

function render(messages: UIMessage[], busy: boolean, listening = true) {
    act(() => root.render(h(Harness, { messages, busy, listening })))
}

beforeEach(() => {
    root = createRoot(document.createElement('div'))
    reading.set(null)
    reading.followReply.mockClear()
    reading.starts.length = 0
    reading.readReply.mockClear()
    reading.stopReading.mockClear()
})
afterEach(() => {
    act(() => root.unmount())
})

describe('reading the replies out loud as they arrive', () => {
    it('follows a reply that starts on screen', () => {
        render([older, asked], false)
        render([older, asked, replyOf('Two of them.')], true)
        expect(reading.starts).toEqual(['a1'])
    })

    it('never starts a reply over once it was stopped while it is written', () => {
        render([older, asked], false)
        render([older, asked, replyOf('Two of them.')], true)
        act(() => reading.stopReading())
        render([older, asked, replyOf('Two of them. Atelier Brun')], true)
        render([older, asked, replyOf('Two of them. Atelier Brun wants a call.')], true)
        expect(reading.starts).toEqual(['a1'])
    })

    it('keeps reading the older reply asked for while another one is written', () => {
        render([older, asked], false)
        render([older, asked, replyOf('Two of them.')], true)
        act(() => seen.hook!.toggle(older))
        render([older, asked, replyOf('Two of them. Atelier Brun')], true)
        expect(reading.readReply).toHaveBeenCalledTimes(1)
        expect(reading.current()).toBe('a0')
        expect(reading.starts).toEqual(['a1'])
    })

    it('stops what it reads once the conversation leaves the screen', () => {
        render([older, asked], false)
        render([older, asked, replyOf('Two of them.')], true)
        render([older, asked, replyOf('Two of them.')], true, false)
        expect(reading.stopReading).toHaveBeenCalledTimes(1)
        expect(reading.current()).toBeNull()
    })
})
