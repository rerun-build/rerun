// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useQueuedMessage } from './useQueuedMessage'

const KEY = 'composer-queued-chat-1'

let root: Root
let queue: ReturnType<typeof useQueuedMessage>

function Probe({ onRender }: { onRender: (seen: ReturnType<typeof useQueuedMessage>) => void }) {
    onRender(useQueuedMessage('chat-1'))
    return null
}

async function mount() {
    await act(async () => root.render(createElement(Probe, { onRender: seen => (queue = seen) })))
}

const texts = () => queue.queue.map(item => item.text)
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]').map((item: { text: string }) => item.text)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.clear()
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

describe('useQueuedMessage', () => {
    it('keeps every message written during a run, in order, where a reload finds them', async () => {
        await mount()
        await act(async () => queue.enqueue('A', 'run-1'))
        await act(async () => queue.enqueue('B', 'run-1'))
        expect(texts()).toEqual(['A', 'B'])
        expect(stored()).toEqual(['A', 'B'])
    })

    it('reads the single message an older build stored, as restored', async () => {
        localStorage.setItem(KEY, JSON.stringify({ id: 'old', text: 'Left before', createdAt: 1, behindRunId: 'run-1' }))
        await mount()
        expect(texts()).toEqual(['Left before'])
        expect(queue.restoredIds).toEqual(['old'])
    })

    it('puts a refused message back first in line', async () => {
        await mount()
        await act(async () => queue.enqueue('B', 'run-1'))
        await act(async () => queue.enqueue('A', 'run-1', { front: true }))
        expect(texts()).toEqual(['A', 'B'])
    })

    it('moves the message sent now to the head, removes one, and clears the rest', async () => {
        await mount()
        for (const text of ['A', 'B', 'C']) await act(async () => queue.enqueue(text, 'run-1'))
        await act(async () => queue.promote(queue.queue[2].id))
        expect(texts()).toEqual(['C', 'A', 'B'])
        await act(async () => queue.remove(queue.queue[1].id))
        expect(texts()).toEqual(['C', 'B'])
        await act(async () => queue.clear())
        expect(texts()).toEqual([])
        expect(localStorage.getItem(KEY)).toBeNull()
    })

    it('moves a dragged message to the place of another, where a reload finds the new order', async () => {
        await mount()
        for (const text of ['A', 'B', 'C']) await act(async () => queue.enqueue(text, 'run-1'))
        await act(async () => queue.move(queue.queue[2].id, queue.queue[0].id))
        expect(texts()).toEqual(['C', 'A', 'B'])
        expect(stored()).toEqual(['C', 'A', 'B'])
    })

    it('keeps what another tab queued while a message was being dragged', async () => {
        await mount()
        for (const text of ['A', 'B']) await act(async () => queue.enqueue(text, 'run-1'))
        const [a, b] = queue.queue
        localStorage.setItem(KEY, JSON.stringify([...JSON.parse(localStorage.getItem(KEY) ?? '[]'), { id: 'other', text: 'From the other tab', createdAt: 2, behindRunId: 'run-1' }]))
        await act(async () => queue.move(b!.id, a!.id))
        expect(texts()).toEqual(['B', 'A', 'From the other tab'])
    })

    it('waits behind the run the first message started', async () => {
        await mount()
        await act(async () => queue.enqueue('A', 'run-1'))
        await act(async () => queue.enqueue('B', 'run-1'))
        await act(async () => queue.rebind('run-2'))
        expect(queue.queue.map(item => item.behindRunId)).toEqual(['run-2', 'run-2'])
    })

    it('keeps what another tab queued meanwhile', async () => {
        await mount()
        await act(async () => queue.enqueue('A', 'run-1'))
        localStorage.setItem(KEY, JSON.stringify([...JSON.parse(localStorage.getItem(KEY) ?? '[]'), { id: 'other', text: 'From the other tab', createdAt: 2, behindRunId: 'run-1' }]))
        await act(async () => queue.enqueue('B', 'run-1'))
        expect(texts()).toEqual(['A', 'From the other tab', 'B'])
    })

    it('lets one tab send the next message while another tab just sent one', async () => {
        await mount()
        expect(queue.claimFlush()).toBe(0)
        expect(queue.claimFlush()).toBe(0)
        localStorage.setItem(`${KEY}:flushing`, JSON.stringify({ tab: 'other-tab', at: Date.now() }))
        expect(queue.claimFlush()).toBeGreaterThan(0)
        localStorage.setItem(`${KEY}:flushing`, JSON.stringify({ tab: 'other-tab', at: Date.now() - 60_000 }))
        expect(queue.claimFlush()).toBe(0)
    })

    it('tells how long the other tab still holds the hand, for a closed one to be taken over', async () => {
        await mount()
        localStorage.setItem(`${KEY}:flushing`, JSON.stringify({ tab: 'closed-tab', at: Date.now() - 25_000 }))
        const wait = queue.claimFlush()
        expect(wait).toBeGreaterThan(4_000)
        expect(wait).toBeLessThanOrEqual(5_000)
    })
})

// RER-654: the Chief of Staff keeps one queue per conversation. The messages waiting in the thread just
// left must never be handed to the thread taking the screen, not even for the render the switch takes
// before the queue of the new one is read: that render is enough for them to be sent there.
describe('useQueuedMessage across the conversations of one chat', () => {
    function Switching({ uid, onRender }: { uid: string; onRender: (uid: string, seen: ReturnType<typeof useQueuedMessage>) => void }) {
        onRender(uid, useQueuedMessage(uid))
        return null
    }

    async function show(uid: string, renders: { uid: string; texts: string[] }[] = []) {
        await act(async () =>
            root.render(
                createElement(Switching, {
                    uid,
                    onRender: (rendered, seen) => {
                        queue = seen
                        renders.push({ uid: rendered, texts: seen.queue.map(item => item.text) })
                    },
                })
            )
        )
        return renders
    }

    it('never hands the messages waiting in one conversation to the next one', async () => {
        await show('foreman:youtube')
        await act(async () => queue.enqueue('Set up a monthly routine', 'run-1'))
        expect(texts()).toEqual(['Set up a monthly routine'])

        const renders = await show('foreman:trustpilot')

        expect(renders.flatMap(render => render.texts)).not.toContain('Set up a monthly routine')
        expect(texts()).toEqual([])
    })

    it('finds them again on coming back, as found waiting', async () => {
        await show('foreman:youtube')
        await act(async () => queue.enqueue('Set up a monthly routine', 'run-1'))
        const id = queue.queue[0].id

        await show('foreman:trustpilot')
        await show('foreman:youtube')

        expect(texts()).toEqual(['Set up a monthly routine'])
        expect(queue.restoredIds).toEqual([id])
    })
})
