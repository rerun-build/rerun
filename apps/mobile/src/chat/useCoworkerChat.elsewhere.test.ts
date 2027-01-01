import { act, renderHook } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

import { clearLocalCache } from '@/data/local-cache'

import { fakeEndpoints, mockChat } from './__fixtures__/coworker-chat'
import { useCoworkerChat } from './useCoworkerChat'

jest.mock('@ai-sdk/react', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').aiSdk)
jest.mock('@/chat/transport', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').transport)
jest.mock('@/chat/background-grace', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').backgroundGrace)
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

let appStateListener: (state: AppStateStatus) => void = () => {}

const said = (id: string, role: 'user' | 'assistant', text: string, createdAt?: string) => ({ id, role, parts: [{ type: 'text' as const, text }], ...(createdAt && { metadata: { createdAt } }) })
const BEFORE = [said('engine-u1', 'user', 'Hi'), said('engine-a1', 'assistant', 'Hello')]
const QUESTION = said('engine-u2', 'user', 'From the desktop')
const ANSWER = said('engine-a2', 'assistant', 'Done')

// A conversation open on the phone, at rest, which another device writes in.
async function open() {
    const endpoints = fakeEndpoints(null)
    const hub = { messages: BEFORE, updatedAt: 'v1', runId: null as string | null, underWay: false }
    endpoints.messages = jest.fn(async () => ({ messages: hub.messages, etag: `"${hub.updatedAt}-${hub.messages.length}"`, updatedAt: hub.updatedAt }))
    endpoints.activeRun = jest.fn(async () => ({ runId: hub.runId, lastError: null, ...(hub.runId && { startedAt: '2026-12-31T09:00:00.000Z', underWay: hub.underWay }) }))
    const rendered = await renderHook(({ at }: { at: string }) => useCoworkerChat({ endpoints, initialSessionId: 's1', knownUpdatedAt: at }), { initialProps: { at: 'v1' } })
    await act(async () => {})
    jest.clearAllMocks()
    const listNames = async (at: string) => {
        hub.updatedAt = at
        await rendered.rerender({ at })
        await act(async () => {})
    }
    const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    return { endpoints, hub, listNames, wait, busy: () => rendered.result.current.busy, stop: () => act(async () => void (await rendered.result.current.stop())), unmount: rendered.unmount }
}

describe('useCoworkerChat on a conversation on screen another device writes in', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        mockChat.messages = BEFORE
        jest.clearAllMocks()
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListener = listener as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
    })
    afterEach(() => {
        mockChat.messages = []
        jest.useRealTimers()
    })

    it('shows the turn, and follows the run still answering it', async () => {
        const { hub, listNames } = await open()
        hub.messages = [...BEFORE, QUESTION]
        hub.runId = 'run-desktop'
        await listNames('v2')
        expect(mockChat.setMessages).toHaveBeenCalledWith([...BEFORE, QUESTION])
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('shows a turn that already ended', async () => {
        const { hub, listNames, busy } = await open()
        hub.messages = [...BEFORE, QUESTION, ANSWER]
        await listNames('v2')
        expect(mockChat.setMessages).toHaveBeenCalledWith([...BEFORE, QUESTION, ANSWER])
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(busy()).toBe(false)
    })

    it('reads once per version, and not at all for the one it read', async () => {
        const { endpoints, listNames } = await open()
        await listNames('v1')
        expect(endpoints.messages).not.toHaveBeenCalled()
        await listNames('v2')
        await listNames('v2')
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
    })

    it('waits, busy, for a question the engine has not stored yet', async () => {
        const { hub, listNames, wait, busy } = await open()
        hub.runId = 'run-desktop'
        await listNames('v2')
        await wait(8_000)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(busy()).toBe(true)

        hub.messages = [...BEFORE, QUESTION]
        await wait(3_000)
        expect(mockChat.setMessages).toHaveBeenCalledWith([...BEFORE, QUESTION])
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(busy()).toBe(true)
        await act(async () => mockChat.streamEnded())
        expect(busy()).toBe(false)
    })

    it('follows a run carried on without a question after a bounded wait', async () => {
        const { hub, listNames, wait } = await open()
        hub.runId = 'run-resumed'
        await listNames('v2')
        await wait(125_000)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('follows a run carried on without a question as soon as it is under way', async () => {
        const { hub, listNames, wait } = await open()
        hub.runId = 'run-resumed'
        hub.underWay = true
        await listNames('v2')
        await wait(1_000)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('waits for its question while a long conversation is summarised first', async () => {
        const { hub, listNames, wait } = await open()
        hub.runId = 'run-desktop'
        await listNames('v2')
        await wait(78_000)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()

        hub.messages = [...BEFORE, QUESTION]
        await wait(3_000)
        expect(mockChat.setMessages).toHaveBeenCalledWith([...BEFORE, QUESTION])
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('does not take a message left unanswered for its question', async () => {
        const leftUnanswered = said('engine-u2', 'user', 'Left unanswered', '2026-12-31T08:50:00.000Z')
        const { hub, listNames, wait } = await open()
        hub.messages = [...BEFORE, leftUnanswered]
        hub.runId = 'run-desktop'
        await listNames('v2')
        await wait(70_000)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()

        const question = said('engine-u3', 'user', 'From the desktop', '2026-12-31T09:01:10.000Z')
        hub.messages = [...BEFORE, leftUnanswered, question]
        await wait(3_000)
        expect(mockChat.setMessages).toHaveBeenCalledWith([...BEFORE, leftUnanswered, question])
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })

    it('is free again when the run ends before its question was read', async () => {
        const { hub, listNames, wait, busy } = await open()
        hub.runId = 'run-desktop'
        await listNames('v2')
        hub.runId = null
        await wait(10_000)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(busy()).toBe(false)
    })

    it.each([
        ['a stop', async (chat: Awaited<ReturnType<typeof open>>) => chat.stop()],
        ['the way out to the background', async () => act(async () => appStateListener('background'))],
        ['the page closed', async (chat: Awaited<ReturnType<typeof open>>) => chat.unmount()],
    ])('gives the wait up on %s', async (_name, leave) => {
        const chat = await open()
        chat.hub.runId = 'run-desktop'
        await chat.listNames('v2')
        await leave(chat)
        chat.hub.messages = [...BEFORE, QUESTION]
        await chat.wait(125_000)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
    })

    it('does not follow again the run it just followed, still named a moment after its stream ended', async () => {
        const { hub, listNames } = await open()
        hub.messages = [...BEFORE, QUESTION]
        hub.runId = 'run-desktop'
        await listNames('v2')
        await act(async () => mockChat.streamEnded())
        await listNames('v3')
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
    })
})
