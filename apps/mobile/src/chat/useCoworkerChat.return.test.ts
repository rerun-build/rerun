import { act, renderHook } from '@testing-library/react-native'
import type { ActiveRun } from '@rerun/contracts'
import { AppState, type AppStateStatus } from 'react-native'

import { clearLocalCache } from '@/data/local-cache'

import { fakeEndpoints, mockChat, mockGrace } from './__fixtures__/coworker-chat'
import type { ChatEndpoints } from './endpoints'
import { useCoworkerChat } from './useCoworkerChat'

jest.mock('@ai-sdk/react', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').aiSdk)
jest.mock('@/chat/transport', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').transport)
jest.mock('@/chat/background-grace', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').backgroundGrace)
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

let appStateListener: (state: AppStateStatus) => void = () => {}

// A run followed from the opening of the conversation: its id is known and its message is on screen.
async function followRun(endpoints: ChatEndpoints) {
    mockChat.initialStatus = 'ready'
    mockChat.messages = [
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'go' }] },
        { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'working' }] },
    ]
    const rendered = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
    await act(async () => {})
    await act(async () => mockChat.reconnected())
    await act(async () => mockChat.setStatus('streaming'))
    jest.clearAllMocks()
    return rendered
}

describe('useCoworkerChat back to a run it followed', () => {
    beforeEach(() => {
        clearLocalCache()
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListener = listener as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
    })
    afterEach(() => {
        mockChat.messages = []
    })

    it('picks the stream up at once on return, before any read, onto the message left on screen', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(endpoints.messages).not.toHaveBeenCalled()
        expect(mockChat.resumeOntoRef.current).toBe('a1')
        expect(result.current.busy).toBe(true)
    })

    it('reads the transcript once the replay ends', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))
        await act(async () => mockChat.streamEnded())

        expect(endpoints.messages).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(result.current.busy).toBe(false)
    })

    // RER-1609: the engine keeps a finished run's stream a few minutes, and its replay wrote the whole answer out again.
    it('shows the answer of a run that ended while away at once, without replaying it', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)
        const finished = [
            { id: 'u1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'go' }] },
            { id: 'a1', role: 'assistant' as const, parts: [{ type: 'text' as const, text: 'Here is the whole answer.' }] },
        ]
        let answerRead = () => {}
        endpoints.activeRun = jest.fn(async () => ({ runId: null, lastError: null }))
        endpoints.messages = jest.fn(() => new Promise<Awaited<ReturnType<typeof endpoints.messages>>>(resolve => (answerRead = () => resolve({ messages: finished, etag: null, updatedAt: null }))))

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)

        await act(async () => answerRead())
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
        expect(mockChat.setMessages).toHaveBeenCalledWith(finished)
        expect(result.current.busy).toBe(false)
    })

    it('waits for the run lookup before replaying anything', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)
        let answerLookup = (_run: ActiveRun) => {}
        endpoints.activeRun = jest.fn(() => new Promise<ActiveRun>(resolve => (answerLookup = resolve)))

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)

        await act(async () => answerLookup({ runId: 'run-1', lastError: null }))

        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(endpoints.messages).not.toHaveBeenCalled()
    })

    it('replays the run it followed when the lookup cannot answer', async () => {
        const endpoints = fakeEndpoints('run-1')
        await followRun(endpoints)
        endpoints.activeRun = jest.fn(async () => {
            throw new Error('offline')
        })

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('follows a newer run holding the conversation, without replaying the one that ended', async () => {
        const endpoints = fakeEndpoints('run-1')
        await followRun(endpoints)
        endpoints.activeRun = jest.fn(async () => ({ runId: 'run-9', lastError: null }))

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(endpoints.messages).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(mockChat.setMessages.mock.invocationCallOrder[0]).toBeLessThan(mockChat.resumeStream.mock.invocationCallOrder[0]!)
    })

    it('shows the error the run stopped on when it ended while away', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)
        endpoints.activeRun = jest.fn(async () => ({ runId: null, lastError: 'Hit 5-hour usage limit' }))

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(result.current.replayedError).toBe('Hit 5-hour usage limit')
        expect(result.current.busy).toBe(false)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
    })

    it('falls back to the transcript when the reconnect cannot reach the hub on return', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)
        mockChat.resumeStream.mockImplementationOnce(async () => {
            mockChat.reconnectFailedRef.current = true
            mockChat.setStatus('error')
        })

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.clearError).toHaveBeenCalledTimes(1)
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(2)
        expect(result.current.error).toBeUndefined()
    })
})

describe('useCoworkerChat in the time iOS grants in the background', () => {
    beforeEach(() => {
        clearLocalCache()
        jest.useFakeTimers()
        mockGrace.module = { begin: jest.fn(async () => 30), end: jest.fn(async () => true) }
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListener = listener as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
    })
    afterEach(() => {
        jest.useRealTimers()
        mockGrace.module = null
        mockChat.messages = []
    })

    it('keeps the stream open', async () => {
        const { result } = await followRun(fakeEndpoints('run-1'))

        await act(async () => appStateListener('background'))

        expect(mockGrace.module!.begin).toHaveBeenCalledTimes(1)
        expect(mockChat.stop).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)
    })

    it('comes back to a stream that never stopped, with nothing to load', async () => {
        const endpoints = fakeEndpoints('run-1')
        await followRun(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockGrace.module!.end).toHaveBeenCalledTimes(1)
        expect(mockChat.stop).not.toHaveBeenCalled()
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(endpoints.messages).not.toHaveBeenCalled()
    })

    it('lets the stream go a little before that time runs out, without stopping the run', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await followRun(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => jest.advanceTimersByTime(25_000))

        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(endpoints.stop).not.toHaveBeenCalled()
        expect(mockGrace.module!.end).toHaveBeenCalledTimes(1)
        expect(result.current.busy).toBe(true)
    })

    it('picks the run up on return when iOS took the time back first', async () => {
        const endpoints = fakeEndpoints('run-1')
        await followRun(endpoints)
        mockGrace.module!.end = jest.fn(async () => false)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeOntoRef.current).toBe('a1')
    })

    it('lets go at once when iOS grants too little time', async () => {
        await followRun(fakeEndpoints('run-1'))
        mockGrace.module!.begin = jest.fn(async () => 3)

        await act(async () => appStateListener('background'))

        expect(mockChat.stop).toHaveBeenCalledTimes(1)
    })
})
