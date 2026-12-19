import type { QueuedMessage, SessionStatus } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { useQueueFlush } from './useQueueFlush'

const waiting: QueuedMessage = { id: 'q1', text: 'Queued hello', createdAt: 0, behindRunId: 'run-1' }

type Setup = { queue?: QueuedMessage[]; restoredIds?: string[]; busy?: boolean; activeRunId?: string | null; status?: SessionStatus | null; draft?: string; stopped?: boolean }

async function flushWith({ queue = [waiting], restoredIds = [], busy = false, activeRunId = null, status = 'idle', draft = '', stopped = true }: Setup = {}) {
    const queued = { queue, restoredIds, enqueue: jest.fn(), remove: jest.fn(), promote: jest.fn(), move: jest.fn(), rebind: jest.fn(), clear: jest.fn() }
    const chat = { fresh: true, busy, status: busy ? ('streaming' as const) : ('ready' as const), error: undefined, activeRunId: () => activeRunId, send: jest.fn(async () => {}) }
    const setDraft = jest.fn()
    const onFlush = jest.fn()
    const stopRun = jest.fn(async () => stopped)
    const queuedSendRef = { current: false }
    const rendered = await renderHook(() => useQueueFlush({ queue: queued, chat: chat as never, status, draft, setDraft, uploading: false, queuedSendRef, onFlush, stopRun }))
    return { rendered, queued, chat, setDraft, onFlush, stopRun, queuedSendRef }
}

describe('useQueueFlush', () => {
    it('sends the first message waiting once no run holds the conversation, followed down the thread', async () => {
        const { chat, queued, onFlush, queuedSendRef } = await flushWith()
        expect(chat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
        expect(chat.send).toHaveBeenCalledTimes(1)
        expect(queued.remove).toHaveBeenCalledWith('q1')
        expect(onFlush).toHaveBeenCalledTimes(1)
        expect(queuedSendRef.current).toBe(true)
    })

    it('holds what waits while a run holds the conversation', async () => {
        const { chat } = await flushWith({ busy: true, status: 'working' })
        expect(chat.send).not.toHaveBeenCalled()
    })

    it('gives a queue found at opening back as one draft once its run is over', async () => {
        const { chat, queued, setDraft } = await flushWith({ restoredIds: ['q1'] })
        expect(chat.send).not.toHaveBeenCalled()
        expect(setDraft).toHaveBeenCalledWith('Queued hello')
        expect(queued.clear).toHaveBeenCalledTimes(1)
    })

    it('leaves a queue found at opening on screen when a draft is already written', async () => {
        const { chat, queued, setDraft } = await flushWith({ restoredIds: ['q1'], draft: 'Something else' })
        expect(chat.send).not.toHaveBeenCalled()
        expect(setDraft).not.toHaveBeenCalled()
        expect(queued.clear).not.toHaveBeenCalled()
    })

    it('keeps a queue found at opening behind the run it waited on', async () => {
        const { chat, queued } = await flushWith({ restoredIds: ['q1'], activeRunId: 'run-1' })
        expect(queued.clear).not.toHaveBeenCalled()
        expect(chat.send).toHaveBeenCalledWith('Queued hello', undefined, { queued: true })
    })

    it('sends one message now by stopping the run in its way, first in line', async () => {
        const { rendered, queued, stopRun } = await flushWith({ busy: true, status: 'working' })
        await act(async () => rendered.result.current.sendNow('q1'))
        expect(queued.promote).toHaveBeenCalledWith('q1')
        expect(stopRun).toHaveBeenCalledTimes(1)
        expect(rendered.result.current.stopping).toBe(false)
    })
})
