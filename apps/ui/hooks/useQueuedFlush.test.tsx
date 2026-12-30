// @vitest-environment happy-dom
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useQueuedFlush } from './useQueuedFlush'
import { useQueuedMessage } from './useQueuedMessage'

const KEY = 'composer-queued-chat-1'

let root: Root
let queue: ReturnType<typeof useQueuedMessage>
let sends: string[]

// The queue and its flush as a coworker's chat wires them: the message handed over is marked as on its
// way, and only the run the hub names takes it out of the line (`accepted`).
function Chat({ status, free, onRender }: { status: string; free: boolean; onRender: (seen: ReturnType<typeof useQueuedMessage>) => void }) {
    const seen = useQueuedMessage('chat-1')
    onRender(seen)
    const flushingRef = useRef<string | null>(null)
    const queued = seen.queue[0] ?? null
    useQueuedFlush({
        flushingRef,
        queued,
        canFlush: free && status === 'ready' && queued !== null,
        editingId: seen.editingId,
        status,
        mayLeave: () => true,
        claimFlush: seen.claimFlush,
        send: text => {
            sends.push(text)
            return true
        },
        onSent: seen.leave,
        leavingId: seen.leavingId,
        onStayed: seen.stayed,
    })
    return null
}

async function show(status: string, free = status === 'ready') {
    await act(async () => root.render(createElement(Chat, { status, free, onRender: seen => (queue = seen) })))
}

const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]').map((item: { text: string }) => item.text)

async function queueBehindRun(...texts: string[]) {
    await show('streaming')
    for (const text of texts) await act(async () => queue.enqueue(text, 'run-1'))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.clear()
    sends = []
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

// RER-1768: a message that left the line on its send was lost when the send never started a run.
describe('useQueuedFlush behind a long run', () => {
    it('keeps the message on its way stored, so a reload during the send finds it', async () => {
        await queueBehindRun('A', 'B')
        await show('ready')
        await show('submitted')
        expect(sends).toEqual(['A'])
        expect(stored()).toEqual(['A', 'B'])

        act(() => root.unmount())
        root = createRoot(document.createElement('div'))
        await show('streaming')
        expect(queue.queue.map(item => item.text)).toEqual(['A', 'B'])
        expect(queue.leavingId).toBeNull()
    })

    it('leaves a send refused without a run first in line, sent again only once the conversation is free', async () => {
        await queueBehindRun('A', 'B')
        await show('ready')
        await show('submitted')
        await show('error', false)
        expect(stored()).toEqual(['A', 'B'])
        expect(sends).toEqual(['A'])

        await show('ready')
        expect(sends).toEqual(['A', 'A'])
        expect(stored()).toEqual(['A', 'B'])
    })

    it('hides nothing else meanwhile: the message on its way is the one the strip leaves out', async () => {
        await queueBehindRun('A', 'B')
        await show('ready')
        expect(queue.leavingId).toBe(queue.queue[0].id)
        expect(queue.queue.filter(item => item.id !== queue.leavingId).map(item => item.text)).toEqual(['B'])
    })

    it('takes the message out once its run starts, and lets the next one go at the end of that run', async () => {
        await queueBehindRun('A', 'B')
        await show('ready')
        await show('submitted')
        await act(async () => queue.accepted('A'))
        expect(stored()).toEqual(['B'])
        expect(queue.leavingId).toBeNull()

        await show('streaming')
        expect(sends).toEqual(['A'])
        await show('ready')
        expect(sends).toEqual(['A', 'B'])
    })

    it('keeps the message on its way when what waits is cleared, back first in line if its send is refused', async () => {
        await queueBehindRun('A', 'B')
        await show('ready')
        await show('submitted')
        await act(async () => queue.clear())
        expect(stored()).toEqual(['A'])

        await show('error', false)
        await show('ready')
        expect(sends).toEqual(['A', 'A'])
        expect(stored()).toEqual(['A'])
    })

    it('leaves the message waiting when the run that starts answers another text', async () => {
        await queueBehindRun('A')
        await show('ready')
        await show('submitted')
        await act(async () => queue.accepted('Something typed meanwhile'))
        expect(stored()).toEqual(['A'])
        expect(queue.leavingId).toBe(queue.queue[0].id)
    })
})

// RER-1947: a message being rewritten must not leave under the person's hands.
describe('useQueuedFlush while a message is rewritten', () => {
    it('holds the first message and those behind it, then sends the new words once', async () => {
        await queueBehindRun('A', 'B')
        const { id } = queue.queue[0]
        await act(async () => queue.startEdit(id))
        await show('ready')
        expect(sends).toEqual([])
        await act(async () => queue.saveEdit(id, 'A, corrected'))
        expect(sends).toEqual(['A, corrected'])
        await show('ready')
        expect(sends).toEqual(['A, corrected'])
        expect(stored()).toEqual(['A, corrected', 'B'])
    })

    it('sends the original words once the edit is given up', async () => {
        await queueBehindRun('A')
        await act(async () => queue.startEdit(queue.queue[0].id))
        await show('ready')
        await act(async () => queue.cancelEdit())
        expect(sends).toEqual(['A'])
    })

    it('lets the message ahead leave while one behind it is rewritten', async () => {
        await queueBehindRun('A', 'B')
        await act(async () => queue.startEdit(queue.queue[1].id))
        await show('ready')
        expect(sends).toEqual(['A'])
        await show('streaming')
        await act(async () => queue.accepted('A'))
        await show('ready')
        expect(sends).toEqual(['A'])
    })
})
