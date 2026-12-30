import type { QueuedMessage, SessionStatus } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import { useRef, useState } from 'react'

import { useQueueFlush } from './useQueueFlush'
import { useQueuedMessage } from './useQueuedMessage'

const waiting: QueuedMessage = { id: 'q1', text: 'Queued hello', createdAt: 0, behindRunId: 'run-1' }

type Setup = { queue?: QueuedMessage[]; restoredIds?: string[]; busy?: boolean; activeRunId?: string | null; status?: SessionStatus | null; draft?: string; stopped?: boolean; editingId?: string | null }

async function flushWith({ queue = [waiting], restoredIds = [], busy = false, activeRunId = null, status = 'idle', draft = '', stopped = true, editingId = null }: Setup = {}) {
    const queued = { queue, restoredIds, leavingId: null, editingId, startEdit: jest.fn(), cancelEdit: jest.fn(), saveEdit: jest.fn(), enqueue: jest.fn(), remove: jest.fn(), leave: jest.fn(), accepted: jest.fn(), stayed: jest.fn(), promote: jest.fn(), move: jest.fn(), rebind: jest.fn(), clear: jest.fn() }
    const chat = { fresh: true, busy, status: busy ? ('streaming' as const) : ('ready' as const), error: undefined, activeRunId: () => activeRunId, send: jest.fn(async () => {}), clearError: jest.fn() }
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
        expect(queued.leave).toHaveBeenCalledWith('q1')
        expect(queued.remove).not.toHaveBeenCalled()
        expect(onFlush).toHaveBeenCalledTimes(1)
        expect(queuedSendRef.current).toBe(true)
    })

    it('holds what waits while a run holds the conversation', async () => {
        const { chat } = await flushWith({ busy: true, status: 'working' })
        expect(chat.send).not.toHaveBeenCalled()
    })

    it('holds the message being rewritten and what waits behind it', async () => {
        const { chat } = await flushWith({ editingId: 'q1', queue: [waiting, { ...waiting, id: 'q2' }] })
        expect(chat.send).not.toHaveBeenCalled()
    })

    it('leaves a queue found at opening in line while one of its messages is rewritten', async () => {
        const { queued, setDraft } = await flushWith({ restoredIds: ['q1'], editingId: 'q1' })
        expect(setDraft).not.toHaveBeenCalled()
        expect(queued.clear).not.toHaveBeenCalled()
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

// RER-1768: the real queue and its flush, a chat standing in for useCoworkerChat. A 75-minute run held
// the conversation; each queued message left, was refused, left again a second later, and vanished the
// first time the app left the screen during one of those sends.
const mockFiles = new Map<string, string>()
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${Math.random().toString(36).slice(2)}` }))
jest.mock('expo-file-system', () => ({
    Paths: { document: 'doc' },
    Directory: class {
        create() {}
    },
    File: class {
        name: string
        constructor(_folder: unknown, name: string) {
            this.name = name
        }
        get exists() {
            return mockFiles.has(this.name)
        }
        textSync() {
            return mockFiles.get(this.name) ?? ''
        }
        // As on a phone: `write` empties the file at once and fills it later, only `writeSync` is done on return.
        async write(text: string) {
            mockFiles.set(this.name, '')
            await new Promise(resolve => setTimeout(resolve, 0))
            mockFiles.set(this.name, text)
        }
        writeSync(text: string) {
            mockFiles.set(this.name, text)
        }
        delete() {
            mockFiles.delete(this.name)
        }
    },
}))

function useLongRun() {
    const queue = useQueuedMessage('agent-1-s1')
    const [chatStatus, setChatStatus] = useState<'ready' | 'submitted' | 'streaming'>('streaming')
    const [rejoining, setRejoining] = useState(false)
    const sends = useRef<string[]>([])
    const chat = {
        fresh: true,
        busy: chatStatus !== 'ready' || rejoining,
        status: chatStatus,
        error: undefined,
        activeRunId: () => 'run-75',
        send: (text: string) => {
            sends.current.push(text)
            setChatStatus('submitted')
        },
    }
    const flush = useQueueFlush({ queue, chat: chat as never, status: 'working', draft: '', setDraft: () => {}, uploading: false, queuedSendRef: { current: false }, onFlush: () => {}, stopRun: async () => true })
    return {
        queue,
        sends,
        flush,
        // The stream followed closed while the run goes on.
        streamClosed: () => setChatStatus('ready'),
        // The hub's 26 s of retries are over: the run still holds the session. useCoworkerChat clears the
        // error and stays busy until it follows the run again.
        refused: () => {
            setRejoining(true)
            setChatStatus('ready')
        },
        followed: () => {
            setRejoining(false)
            setChatStatus('streaming')
        },
        // letGo(): the app left the screen and dropped the request, with no error. The hub stops retrying a
        // queued send once its client is gone, so nothing was delivered and the message leaves again.
        appLeft: () => setChatStatus('ready'),
        // The pane's own order: the message sent goes, then what is left waits behind its run.
        runStarted: () => {
            queue.accepted()
            queue.rebind('run-76')
        },
    }
}

describe('useQueueFlush behind a long run (RER-1768)', () => {
    beforeEach(() => mockFiles.clear())
    const texts = (queue: QueuedMessage[]) => queue.map(item => item.text)

    it('waits for the run it was refused by instead of leaving again at once', async () => {
        const { result } = await renderHook(useLongRun)
        await act(async () => result.current.queue.enqueue('Also fix the thumbnails', 'run-75'))
        await act(async () => result.current.streamClosed())
        expect(result.current.sends.current).toEqual(['Also fix the thumbnails'])
        await act(async () => result.current.refused())
        expect(result.current.sends.current).toHaveLength(1)
        expect(texts(result.current.queue.queue)).toEqual(['Also fix the thumbnails'])
        await act(async () => result.current.followed())
        expect(result.current.sends.current).toHaveLength(1)
    })

    it('keeps the message first in line when the app leaves the screen during its send, sent again on return', async () => {
        const { result } = await renderHook(useLongRun)
        await act(async () => result.current.queue.enqueue('Pls copy this style too', 'run-75'))
        await act(async () => result.current.queue.enqueue('I also would like to @ the plugin', 'run-75'))
        await act(async () => result.current.streamClosed())
        expect(result.current.queue.leavingId).toBe(result.current.queue.queue[0]?.id)
        await act(async () => result.current.appLeft())
        expect(texts(result.current.queue.queue)).toEqual(['Pls copy this style too', 'I also would like to @ the plugin'])
        expect(texts(JSON.parse(mockFiles.get('agent-1-s1.json') ?? '[]'))).toEqual(['Pls copy this style too', 'I also would like to @ the plugin'])
        expect(result.current.sends.current).toEqual(['Pls copy this style too', 'Pls copy this style too'])
    })

    it('lets the message go once the hub names the run it started, the next one waiting behind it', async () => {
        const { result } = await renderHook(useLongRun)
        await act(async () => result.current.queue.enqueue('First', 'run-75'))
        await act(async () => result.current.queue.enqueue('Second', 'run-75'))
        await act(async () => result.current.streamClosed())
        await act(async () => result.current.runStarted())
        expect(texts(result.current.queue.queue)).toEqual(['Second'])
        expect(result.current.queue.leavingId).toBeNull()
        expect(result.current.sends.current).toEqual(['First'])
    })

    // RER-1947: the file was written behind the app's back, so the next read brought back the message just
    // sent, or nothing at all.
    it('sends each message once when the first one, rewritten after the run ended, starts a run', async () => {
        const { result } = await renderHook(useLongRun)
        await act(async () => result.current.queue.enqueue('First', 'run-75'))
        await act(async () => result.current.queue.enqueue('Second', 'run-75'))
        const [first] = result.current.queue.queue
        await act(async () => result.current.queue.startEdit(first.id))
        await act(async () => result.current.streamClosed())
        expect(result.current.sends.current).toEqual([])
        await act(async () => result.current.queue.saveEdit(first.id, 'First, rewritten'))
        await act(async () => result.current.runStarted())
        expect(texts(result.current.queue.queue)).toEqual(['Second'])
        expect(texts(JSON.parse(mockFiles.get('agent-1-s1.json') ?? '[]'))).toEqual(['Second'])
        await act(async () => result.current.streamClosed())
        await act(async () => result.current.runStarted())
        await act(async () => result.current.streamClosed())
        expect(result.current.sends.current).toEqual(['First, rewritten', 'Second'])
        expect(result.current.queue.queue).toEqual([])
    })

    it('keeps the message on its way when what waits is cleared, back first in line if its send is refused', async () => {
        const { result } = await renderHook(useLongRun)
        await act(async () => result.current.queue.enqueue('First', 'run-75'))
        await act(async () => result.current.queue.enqueue('Second', 'run-75'))
        await act(async () => result.current.streamClosed())
        await act(async () => result.current.queue.clear())
        expect(texts(result.current.queue.queue)).toEqual(['First'])
        await act(async () => result.current.refused())
        expect(texts(result.current.queue.queue)).toEqual(['First'])
        expect(result.current.queue.leavingId).toBeNull()
    })
})
