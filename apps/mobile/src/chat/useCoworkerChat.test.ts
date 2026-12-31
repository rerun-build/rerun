import { act, renderHook } from '@testing-library/react-native'
import { MESSAGE_PAGE_TURNS } from '@rerun/contracts'
import { AppState, type AppStateStatus } from 'react-native'

import { clearLocalCache, saveTranscript } from '@/data/local-cache'

import { fakeEndpoints, mockChat } from './__fixtures__/coworker-chat'
import type { ChatEndpoints } from './endpoints'
import { useCoworkerChat } from './useCoworkerChat'

jest.mock('@ai-sdk/react', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').aiSdk)
jest.mock('@/chat/transport', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').transport)
jest.mock('@/chat/background-grace', () => jest.requireActual<typeof import('./__fixtures__/coworker-chat')>('./__fixtures__/coworker-chat').backgroundGrace)
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

let appStateListener: (state: AppStateStatus) => void = () => {}

async function openConversation(endpoints: ChatEndpoints, initialSessionId: string | null = 's1') {
    const rendered = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId }))
    await act(async () => {})
    jest.clearAllMocks()
    return rendered
}

describe('useCoworkerChat stopping a run', () => {
    beforeEach(() => {
        mockChat.initialStatus = 'streaming'
    })

    it('says the run stopped once the hub stopped it', async () => {
        const endpoints = fakeEndpoints('run-1')
        const { result } = await openConversation(endpoints)

        let stopped: boolean | undefined
        await act(async () => {
            stopped = await result.current.stop()
        })

        expect(stopped).toBe(true)
        expect(jest.mocked(endpoints.stop).mock.calls[0].slice(0, 2)).toEqual([{ accessToken: 't', workspaceId: 7 }, 's1'])
    })

    // The run goes on spending on the machine: the screen follows it again instead of reading as stopped.
    it('says the run is still going when the hub could not stop it, and follows it again', async () => {
        const endpoints = fakeEndpoints('run-1')
        jest.mocked(endpoints.stop).mockRejectedValue(new Error('hub unreachable'))
        const { result } = await openConversation(endpoints)

        let stopped: boolean | undefined
        await act(async () => {
            stopped = await result.current.stop()
        })

        expect(stopped).toBe(false)
        expect(endpoints.activeRun).toHaveBeenCalled()
    })

    // RER-1589: the engine writes the stopped turn before it answers the stop, so a transcript read
    // any earlier holds only the question and wipes the reply already written off the screen.
    describe('with a reply already written', () => {
        const question = { id: 'question', role: 'user', parts: [{ type: 'text', text: 'Count the posts' }] }
        const partial = { id: 'partial', role: 'assistant', parts: [{ type: 'text', text: 'On it: pulling the posts…' }] }
        const stored = { id: 'stored', role: 'assistant', parts: [{ type: 'text', text: 'On it: pulling the posts…' }] }

        function stopAnsweredLater(endpoints: ChatEndpoints) {
            let answer: () => void = () => {}
            jest.mocked(endpoints.stop).mockImplementation(() => new Promise<void>(resolve => (answer = resolve)))
            return () => answer()
        }

        afterEach(() => {
            mockChat.messages = []
        })

        it('keeps it on screen until the stop has been stored', async () => {
            mockChat.messages = [question, partial]
            const endpoints = fakeEndpoints('run-1')
            jest.mocked(endpoints.messages).mockResolvedValue({ messages: [question], etag: null, updatedAt: null } as never)
            const answerStop = stopAnsweredLater(endpoints)
            const { result } = await openConversation(endpoints)

            let stopping!: Promise<boolean>
            await act(async () => {
                stopping = result.current.stop()
            })

            expect(endpoints.messages).not.toHaveBeenCalled()
            expect(mockChat.setMessages).not.toHaveBeenCalled()

            answerStop()
            await act(async () => {
                await stopping
            })
        })

        it('reads the transcript once the stop has been stored, with the stopped turn in it', async () => {
            mockChat.messages = [question, partial]
            const endpoints = fakeEndpoints('run-1')
            jest.mocked(endpoints.messages).mockResolvedValue({ messages: [question, stored], etag: null, updatedAt: null } as never)
            const answerStop = stopAnsweredLater(endpoints)
            const { result } = await openConversation(endpoints)

            let stopping!: Promise<boolean>
            await act(async () => {
                stopping = result.current.stop()
            })
            answerStop()
            await act(async () => {
                await stopping
            })

            expect(endpoints.messages).toHaveBeenCalledTimes(1)
            expect(mockChat.setMessages).toHaveBeenLastCalledWith([question, stored])
        })
    })
})

describe('useCoworkerChat in the background', () => {
    beforeEach(() => {
        mockChat.initialStatus = 'streaming'
        mockChat.reconnected = () => {}
        mockChat.streamEnded = () => {}
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListener = listener as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
    })

    it('lets go of an open stream on the way out, without stopping the run, and stays busy', async () => {
        const endpoints = fakeEndpoints(null)
        const { result } = await openConversation(endpoints)

        await act(async () => appStateListener('background'))

        expect(mockChat.stop).toHaveBeenCalledTimes(1)
        expect(endpoints.stop).not.toHaveBeenCalled()
        expect(endpoints.messages).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)
    })

    it('picks the run up again on return when it still goes on, busy all the way through the reconnect', async () => {
        const endpoints = fakeEndpoints('run-2')
        const { result } = await openConversation(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(endpoints.messages).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 's1', null)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(result.current.busy).toBe(true)

        await act(async () => mockChat.reconnected())

        expect(result.current.status).toBe('submitted')
        expect(result.current.busy).toBe(true)
        expect(result.current.error).toBeUndefined()
    })

    it('lets go on return when the reconnect finds no stream left', async () => {
        const { result } = await openConversation(fakeEndpoints('run-2'))

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))
        await act(async () => mockChat.streamEnded())

        expect(result.current.busy).toBe(false)
    })

    it('shows the stored transcript on return when the run has ended', async () => {
        const stored = [{ id: 'm1', role: 'assistant' as const, parts: [{ type: 'text' as const, text: 'done' }] }]
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => ({ messages: stored, etag: null, updatedAt: null }))
        const { result } = await openConversation(endpoints)

        await act(async () => appStateListener('background'))
        await act(async () => appStateListener('active'))

        expect(mockChat.setMessages).toHaveBeenCalledWith(stored)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(false)
    })

    it('leaves a conversation with nothing streaming alone on the way out', async () => {
        mockChat.initialStatus = 'ready'
        const { result } = await openConversation(fakeEndpoints(null))

        await act(async () => appStateListener('background'))

        expect(mockChat.stop).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(false)
    })

    it('keeps the stream of a call on the way out: the call keeps the app running', async () => {
        const endpoints = fakeEndpoints(null)
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1', keepStreamInBackground: true }))
        await act(async () => {})
        jest.clearAllMocks()

        await act(async () => appStateListener('background'))

        expect(mockChat.stop).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)
    })

    it('keeps the stream of a conversation not born yet: its id only comes with the response', async () => {
        mockChat.initialStatus = 'submitted'
        const { result } = await openConversation(fakeEndpoints(null), null)

        await act(async () => appStateListener('background'))

        expect(mockChat.stop).not.toHaveBeenCalled()
        expect(result.current.busy).toBe(true)
    })
})

describe('useCoworkerChat with a kept transcript', () => {
    const kept = [{ id: 'm1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'hello' }] }]

    beforeEach(() => {
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        jest.clearAllMocks()
    })

    it('opens on it at once, then takes the hub copy without redrawing what did not change', async () => {
        saveTranscript(7, 's1', kept, { etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' })
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => ({ messages: null, etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' }))
        mockChat.messages = kept

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))

        expect(mockChat.initialMessages).toEqual(kept)
        expect(result.current.history).toBe('ready')
        await act(async () => {})
        expect(endpoints.messages).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 's1', '"v1"')
        expect(mockChat.setMessages).not.toHaveBeenCalled()
        expect(result.current.fresh).toBe(true)
        mockChat.messages = []
    })

    // Regenerate takes the last answer off the screen first: a failed one leaves the screen on less than
    // the hub's copy, even when that copy did not move.
    it('puts the hub copy back when the screen moved away from it, whatever the hub says', async () => {
        saveTranscript(7, 's1', kept, { etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' })
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => ({ messages: null, etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' }))
        mockChat.messages = []

        await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        expect(mockChat.setMessages).toHaveBeenCalledWith(kept)
        mockChat.messages = []
    })

    // The list the hub just sent names the version the transcript was kept at: what waits on the person
    // (a question, quick replies) shows without waiting for the transcript.
    it('opens ready to act on when it was kept at the version the list names', async () => {
        saveTranscript(7, 's1', kept, { etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' })
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(() => new Promise<never>(() => {}))

        const current = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1', knownUpdatedAt: '2026-11-19T08:00:00Z' }))
        const moved = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1', knownUpdatedAt: '2026-11-19T08:03:00Z' }))

        expect(current.result.current.fresh).toBe(true)
        expect(moved.result.current.fresh).toBe(false)
    })

    it('keeps it on screen when the hub cannot be reached', async () => {
        saveTranscript(7, 's1', kept)
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => Promise.reject(new Error('offline')))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        expect(result.current.history).toBe('ready')
        expect(result.current.fresh).toBe(false)
    })

    it('keeps a stream started while the hub was being read, and reads again once it ends', async () => {
        saveTranscript(7, 's1', kept)
        const endpoints = fakeEndpoints('run-1')
        type Read = { messages: typeof kept; etag: null; updatedAt: null }
        let answer: (read: Read) => void = () => {}
        endpoints.messages = jest.fn(() => new Promise<Read>(resolve => (answer = resolve)))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => mockChat.setStatus('streaming'))
        await act(async () => answer({ messages: kept, etag: null, updatedAt: null }))

        expect(mockChat.setMessages).not.toHaveBeenCalled()
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
        expect(result.current.fresh).toBe(true)

        await act(async () => mockChat.setStatus('ready'))
        await act(async () => answer({ messages: kept, etag: null, updatedAt: null }))

        expect(endpoints.messages).toHaveBeenCalledTimes(2)
    })

    it('shows the loading state for a conversation never opened on this phone', async () => {
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(() => new Promise<never>(() => {}))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's2' }))

        expect(mockChat.initialMessages).toBeUndefined()
        expect(result.current.history).toBe('loading')
        expect(result.current.fresh).toBe(false)
    })
})

describe('useCoworkerChat opening a conversation', () => {
    const stored = [{ id: 'm1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'hello' }] }]

    beforeEach(() => {
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        jest.clearAllMocks()
    })

    it('asks for the running run without waiting for the transcript, and resumes only once the transcript is set', async () => {
        const endpoints = fakeEndpoints('run-2')
        type Read = { messages: typeof stored; etag: null; updatedAt: null }
        let transcriptArrives: (read: Read) => void = () => {}
        endpoints.messages = jest.fn(() => new Promise<Read>(resolve => (transcriptArrives = resolve)))
        await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))

        expect(endpoints.activeRun).toHaveBeenCalledTimes(1)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()

        await act(async () => transcriptArrives({ messages: stored, etag: null, updatedAt: null }))

        expect(mockChat.setMessages).toHaveBeenCalledWith(stored)
        expect(mockChat.resumeStream).toHaveBeenCalledTimes(1)
        expect(mockChat.setMessages.mock.invocationCallOrder[0]).toBeLessThan(mockChat.resumeStream.mock.invocationCallOrder[0]!)
    })

    it('is opened only once the hub answered, whatever the phone kept', async () => {
        saveTranscript(7, 's1', stored)
        const endpoints = fakeEndpoints(null)
        type Read = { messages: typeof stored; etag: null; updatedAt: null }
        let answer: (read: Read) => void = () => {}
        endpoints.messages = jest.fn(() => new Promise<Read>(resolve => (answer = resolve)))
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        expect(result.current).toMatchObject({ history: 'ready', opened: false })

        await act(async () => answer({ messages: stored, etag: null, updatedAt: null }))
        expect(result.current.opened).toBe(true)
    })

    it('is not opened while it reconnects to the run holding the conversation, nor before that run ends', async () => {
        const { result } = await renderHook(() => useCoworkerChat({ endpoints: fakeEndpoints('run-2'), initialSessionId: 's1' }))
        await act(async () => {})
        expect(result.current).toMatchObject({ history: 'ready', busy: false, opened: false })

        await act(async () => mockChat.reconnected())
        expect(result.current).toMatchObject({ busy: true, opened: false })
        await act(async () => {
            mockChat.setStatus('ready')
            mockChat.streamEnded()
        })
        expect(result.current).toMatchObject({ busy: false, opened: true })
    })

    it('is opened at once when new, and when the hub cannot be reached', async () => {
        const born = await renderHook(() => useCoworkerChat({ endpoints: fakeEndpoints(null), initialSessionId: null }))
        expect(born.result.current.opened).toBe(true)

        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => Promise.reject(new Error('offline')))
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        expect(result.current).toMatchObject({ history: 'error', opened: true })
    })

    it('still shows the transcript when the run lookup fails', async () => {
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => ({ messages: stored, etag: null, updatedAt: null }))
        endpoints.activeRun = jest.fn(async () => {
            throw new Error('offline')
        })
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        expect(result.current.history).toBe('ready')
        expect(mockChat.setMessages).toHaveBeenCalledWith(stored)
        expect(mockChat.resumeStream).not.toHaveBeenCalled()
    })

    it('replays the error the last run stopped on, until the next send', async () => {
        const endpoints = fakeEndpoints(null, 'Hit 5-hour usage limit')
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        expect(result.current.replayedError).toBe('Hit 5-hour usage limit')

        await act(async () => {
            await result.current.send('again')
        })
        expect(result.current.replayedError).toBeNull()
    })

    it('replays no error while a run holds the conversation', async () => {
        const endpoints = fakeEndpoints('run-2', 'Hit 5-hour usage limit')
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        expect(result.current.replayedError).toBeNull()
    })
})

// The pages a coworker keeps drawn beside the one shown do not all read the hub again at once.
describe('useCoworkerChat on a page kept beside the one shown', () => {
    beforeEach(() => {
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        jest.clearAllMocks()
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            appStateListener = listener as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
    })

    it('reads its transcript again once it comes on screen, not when the app comes back', async () => {
        const endpoints = fakeEndpoints(null)
        const { rerender } = await renderHook(({ onScreen }: { onScreen: boolean }) => useCoworkerChat({ endpoints, initialSessionId: 's1', onScreen }), { initialProps: { onScreen: false } })
        await act(async () => {})
        jest.clearAllMocks()

        await act(async () => appStateListener('active'))
        expect(endpoints.messages).not.toHaveBeenCalled()

        await rerender({ onScreen: true })
        await act(async () => {})
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
    })

    // Kept drawn beside the page shown, it hears nothing of its own conversation: the list does.
    it('reads its transcript again on return when the list names another version than the one read', async () => {
        const endpoints = fakeEndpoints(null)
        endpoints.messages = jest.fn(async () => ({ messages: [], etag: '"v1"', updatedAt: '2026-11-19T08:00:00Z' }))
        const page = (onScreen: boolean, knownUpdatedAt: string) => ({ onScreen, knownUpdatedAt })
        const { rerender } = await renderHook(({ onScreen, knownUpdatedAt }: ReturnType<typeof page>) => useCoworkerChat({ endpoints, initialSessionId: 's1', onScreen, knownUpdatedAt }), { initialProps: page(true, '2026-11-19T08:00:00Z') })
        await act(async () => {})
        jest.clearAllMocks()

        await rerender(page(false, '2026-11-19T08:00:00Z'))
        await rerender(page(true, '2026-11-19T08:00:00Z'))
        await act(async () => {})
        expect(endpoints.messages).not.toHaveBeenCalled()

        await rerender(page(false, '2026-11-19T08:05:00Z'))
        await rerender(page(true, '2026-11-19T08:05:00Z'))
        await act(async () => {})
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
    })

    it('reads again at once when it is the one on screen', async () => {
        const endpoints = fakeEndpoints(null)
        await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1', onScreen: true }))
        await act(async () => {})
        jest.clearAllMocks()

        await act(async () => appStateListener('active'))
        expect(endpoints.messages).toHaveBeenCalledTimes(1)
    })
})

// A turn read back from the hub is one message per step: aimed at its last step, the SDK's regenerate
// sends an empty text and the hub answers 400 "Missing message text" (RER-222).
// RER-1768: a queued message refused by a run still going left again a second later, before the chat
// had followed that run, and so on for the 75 minutes it lasted.
describe('useCoworkerChat refused by a run still going', () => {
    beforeEach(() => {
        mockChat.initialStatus = 'ready'
    })

    it('stays busy until it follows that run again', async () => {
        const endpoints = fakeEndpoints(null)
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        jest.mocked(endpoints.activeRun).mockResolvedValue({ runId: 'run-75', lastError: null })

        await act(async () => mockChat.setError(new Error('run_in_flight')))

        expect(endpoints.activeRun).toHaveBeenCalled()
        expect(mockChat.resumeStream).toHaveBeenCalled()
        expect(result.current.busy).toBe(true)
        await act(async () => mockChat.streamEnded())
        expect(result.current.busy).toBe(false)
    })

    it('is free again at once when that run turns out to be over', async () => {
        const endpoints = fakeEndpoints(null)
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        await act(async () => mockChat.setError(new Error('run_in_flight')))

        expect(endpoints.activeRun).toHaveBeenCalledTimes(2)
        expect(result.current.busy).toBe(false)
    })
})

describe('useCoworkerChat trying a failed turn again', () => {
    beforeEach(() => {
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        mockChat.messages = [
            { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Install Ubersuggest too' }] },
            { id: 'u1-step1', role: 'assistant', parts: [] },
            { id: 'u1-step2', role: 'assistant', parts: [] },
        ]
    })
    afterEach(() => {
        mockChat.messages = []
    })

    it('sends it again from the user message that opens the turn', async () => {
        const { result } = await openConversation(fakeEndpoints(null))

        await act(async () => result.current.regenerate())

        expect(mockChat.regenerate).toHaveBeenCalledWith({ messageId: 'u1' })
    })
})

describe('useCoworkerChat a page at a time', () => {
    const user = (id: string) => ({ id, role: 'user' as const, parts: [{ type: 'text' as const, text: id }] })
    const reply = (id: string) => ({ id, role: 'assistant' as const, parts: [{ type: 'text' as const, text: id }] })
    const caller = { accessToken: 't', workspaceId: 7 }

    function pagedEndpoints(read: NonNullable<ChatEndpoints['page']>): ChatEndpoints {
        return { ...fakeEndpoints(null), page: jest.fn(read) }
    }

    beforeEach(() => {
        clearLocalCache()
        mockChat.initialStatus = 'ready'
        mockChat.messages = []
        jest.clearAllMocks()
    })

    it('opens on the last turns of a conversation it kept nothing of, and knows older ones are left', async () => {
        const last = [user('engine-u2'), reply('engine-a2')]
        const endpoints = pagedEndpoints(async () => ({ messages: last, olderCursor: 'engine-u2', from: null, updatedAt: '2026-11-19T08:00:00Z' }))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        expect(endpoints.page).toHaveBeenCalledWith(caller, 's1', { turns: MESSAGE_PAGE_TURNS })
        expect(endpoints.messages).not.toHaveBeenCalled()
        expect(mockChat.setMessages).toHaveBeenCalledWith(last)
        expect(result.current.olderLeft).toBe(true)
    })

    it('reads only what follows the last message of the user it kept', async () => {
        const kept = [user('engine-u1'), reply('engine-a1')]
        saveTranscript(7, 's1', kept, { updatedAt: '2026-11-19T08:00:00Z', olderLeft: false })
        mockChat.messages = kept
        const endpoints = pagedEndpoints(async () => ({ messages: [user('engine-u1'), reply('engine-a1'), user('engine-u2'), reply('engine-a2')], olderCursor: null, from: 'engine-u1', updatedAt: '2026-11-19T08:05:00Z' }))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})

        expect(endpoints.page).toHaveBeenCalledWith(caller, 's1', { from: 'engine-u1' })
        expect(mockChat.setMessages).toHaveBeenCalledWith([user('engine-u1'), reply('engine-a1'), user('engine-u2'), reply('engine-a2')])
        expect(result.current.olderLeft).toBe(false)
    })

    it('reads the turns before the first message it holds, above them', async () => {
        const held = [user('engine-u2'), reply('engine-a2')]
        saveTranscript(7, 's1', held, { updatedAt: null, olderLeft: true })
        mockChat.messages = held
        const endpoints = pagedEndpoints(async (_caller, _sessionId, query) => (query.before ? { messages: [user('engine-u1'), reply('engine-a1')], olderCursor: null, from: null, updatedAt: null } : { messages: held, olderCursor: null, from: 'engine-u2', updatedAt: null }))

        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        expect(result.current.olderLeft).toBe(true)

        await act(async () => result.current.loadOlder())

        expect(endpoints.page).toHaveBeenLastCalledWith(caller, 's1', { before: 'engine-u2' })
        const update = mockChat.setMessages.mock.calls.at(-1)?.[0] as (live: unknown[]) => unknown[]
        expect(update(held)).toEqual([user('engine-u1'), reply('engine-a1'), ...held])
        expect(result.current.olderLeft).toBe(false)
    })
})
