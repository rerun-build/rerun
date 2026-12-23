import { act, renderHook, waitFor } from '@testing-library/react-native'
import { classifyChatError, messageText } from '@rerun/contracts'
import { fetch as expoFetch } from 'expo/fetch'

import { fakeEndpoints } from './__fixtures__/coworker-chat'
import type { ChatEndpoints } from './endpoints'
import { useCoworkerChat } from './useCoworkerChat'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('@rerun/contracts', () => ({ ...jest.requireActual<typeof import('@rerun/contracts')>('@rerun/contracts'), sleep: () => Promise.resolve() }))
jest.mock('@/chat/background-grace', () => ({ BackgroundGrace: null }))
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

const fetchMock = expoFetch as unknown as jest.Mock
const ANDROID_ABORT = 'Software caused connection abort'
const REPLY = [{ type: 'start' }, { type: 'text-start', id: 't1' }, { type: 'text-delta', id: 't1', delta: 'ZeroWork is uninstalled.' }, { type: 'text-end', id: 't1' }, { type: 'finish' }]

// The hub's answer: the chunks of the reply, then its end, the socket the phone's network cut as OkHttp
// reports it on Android, or a socket a network closed cleanly before the engine's last event.
function hubStream(chunks: object[], end: 'close' | 'cut' | 'hang up') {
    const encoder = new TextEncoder()
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (sent < chunks.length) return controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunks[sent++])}\n\n`))
            if (end === 'cut') return controller.error(new Error(ANDROID_ABORT))
            if (end === 'hang up') return controller.close()
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
        },
    })
    return { ok: true, status: 200, headers: new Headers({ 'X-Run-Id': 'run-1', 'Content-Type': 'text/event-stream' }), body }
}

const cutReply = () => hubStream(REPLY.slice(0, 3), 'cut')

function storedReply(endpoints: ChatEndpoints) {
    ;(endpoints.messages as jest.Mock).mockResolvedValue({
        messages: [
            { id: 'msg_u1', role: 'user', parts: [{ type: 'text', text: 'APPROVED' }] },
            { id: 'msg_a1', role: 'assistant', parts: [{ type: 'text', text: 'ZeroWork is uninstalled, and its files are gone.' }] },
        ],
        etag: null,
        updatedAt: '2026-12-23T03:45:57Z',
    })
}

async function openAndSend(endpoints: ChatEndpoints, runningRun: string | null = null) {
    const rendered = await renderHook(() => {
        const chat = useCoworkerChat({ endpoints, initialSessionId: 's1' })
        // What the error card would show while the conversation is still busy following the run.
        if (chat.busy && chat.error) cardsShownWhileRecovering.push(chat.error.message)
        return chat
    })
    await act(async () => {})
    ;(endpoints.activeRun as jest.Mock).mockClear()
    // The run the hub names while it still goes on, once: after that it has ended.
    if (runningRun) (endpoints.activeRun as jest.Mock).mockResolvedValueOnce({ runId: runningRun, lastError: null })
    ;(endpoints.messages as jest.Mock).mockClear()
    await act(async () => {
        await rendered.result.current.send('APPROVED')
    })
    return rendered
}

let cardsShownWhileRecovering: string[] = []

const sends = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST').length

describe('useCoworkerChat when the network cuts a reply on screen (RER-1648)', () => {
    beforeEach(() => {
        fetchMock.mockReset()
        cardsShownWhileRecovering = []
    })

    it('follows the run again while it still goes on, without an error', async () => {
        fetchMock.mockResolvedValueOnce(cutReply()).mockResolvedValueOnce(hubStream(REPLY, 'close'))
        const endpoints = fakeEndpoints(null)
        const { result } = await openAndSend(endpoints, 'run-1')

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(result.current.busy).toBe(false))

        expect(endpoints.activeRun).toHaveBeenCalled()
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(sends()).toBe(1)
        expect(result.current.error).toBeUndefined()
    })

    it('follows the run again when the network closed the stream before its end', async () => {
        fetchMock.mockResolvedValueOnce(hubStream(REPLY.slice(0, 3), 'hang up')).mockResolvedValueOnce(hubStream(REPLY, 'close'))
        const endpoints = fakeEndpoints(null)
        const { result } = await openAndSend(endpoints, 'run-1')

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(result.current.busy).toBe(false))

        expect(sends()).toBe(1)
        expect(result.current.error).toBeUndefined()
    })

    it('reads the transcript when the run finished meanwhile, without an error', async () => {
        fetchMock.mockResolvedValueOnce(cutReply())
        const endpoints = fakeEndpoints(null)
        storedReply(endpoints)
        const { result } = await openAndSend(endpoints)

        await waitFor(() => expect(endpoints.messages).toHaveBeenCalled())
        await waitFor(() => expect(result.current.busy).toBe(false))

        expect(result.current.error).toBeUndefined()
        expect(result.current.replayedError).toBeNull()
    })

    it('says the connection is lost once the hub stays out of reach, and Try again follows the run instead of sending again', async () => {
        fetchMock.mockResolvedValueOnce(cutReply()).mockRejectedValue(new TypeError('Network request failed'))
        const endpoints = fakeEndpoints('run-1')
        ;(endpoints.activeRun as jest.Mock).mockRejectedValue(new TypeError('Network request failed'))
        ;(endpoints.messages as jest.Mock).mockRejectedValue(new TypeError('Network request failed'))
        const { result } = await openAndSend(endpoints)

        await waitFor(() => expect(result.current.error).toBeDefined())
        expect(classifyChatError(result.current.error!.message)).toBe('connection_lost')
        expect(result.current.busy).toBe(false)
        expect(cardsShownWhileRecovering).toEqual([])

        fetchMock.mockReset()
        fetchMock.mockResolvedValueOnce(hubStream(REPLY, 'close'))
        ;(endpoints.activeRun as jest.Mock).mockResolvedValue({ runId: 'run-1', lastError: null })
        await act(async () => {
            await result.current.retryError()
        })
        await waitFor(() => expect(result.current.busy).toBe(false))

        expect(sends()).toBe(0)
        expect(result.current.error).toBeUndefined()
    })

    it('Try again reads the transcript of a run that ended while the network was down', async () => {
        fetchMock.mockResolvedValueOnce(cutReply()).mockRejectedValue(new TypeError('Network request failed'))
        const endpoints = fakeEndpoints('run-1')
        ;(endpoints.activeRun as jest.Mock).mockRejectedValue(new TypeError('Network request failed'))
        ;(endpoints.messages as jest.Mock).mockRejectedValue(new TypeError('Network request failed'))
        const { result } = await openAndSend(endpoints)
        await waitFor(() => expect(result.current.error).toBeDefined())

        fetchMock.mockReset()
        ;(endpoints.activeRun as jest.Mock).mockResolvedValue({ runId: null, lastError: null })
        storedReply(endpoints)
        await act(async () => {
            await result.current.retryError()
        })
        await waitFor(() => expect(result.current.busy).toBe(false))

        await waitFor(() => expect(messageText(result.current.messages.at(-1)!)).toBe('ZeroWork is uninstalled, and its files are gone.'))
        expect(sends()).toBe(0)
        expect(result.current.error).toBeUndefined()
    })

    it('keeps the card of an error the engine wrote in the stream', async () => {
        fetchMock.mockResolvedValueOnce(hubStream([{ type: 'start' }, { type: 'error', errorText: 'Provider returned error' }], 'close'))
        const endpoints = fakeEndpoints(null)
        const { result } = await openAndSend(endpoints)

        await waitFor(() => expect(result.current.error?.message).toBe('Provider returned error'))

        expect(endpoints.activeRun).not.toHaveBeenCalled()
    })

    it('follows nothing after a stop', async () => {
        const endpoints = fakeEndpoints(null)
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        ;(endpoints.activeRun as jest.Mock).mockClear()
        fetchMock.mockReset()
        fetchMock.mockImplementationOnce(
            (_url: string, init: RequestInit) =>
                new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))))
        )

        await act(async () => {
            void result.current.send('APPROVED')
        })
        await act(async () => {
            await result.current.stop()
        })

        expect(endpoints.activeRun).not.toHaveBeenCalled()
        expect(result.current.error).toBeUndefined()
    })

    it('follows nothing after a stop in the middle of a reply', async () => {
        const encoder = new TextEncoder()
        fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
            let sent = 0
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    // As expo/fetch does: the abort errors the body before the chat cancels its read.
                    init.signal?.addEventListener('abort', () => controller.error(new DOMException('The operation was aborted.', 'AbortError')))
                },
                pull(controller) {
                    if (sent < 3) return controller.enqueue(encoder.encode(`data: ${JSON.stringify(REPLY[sent++])}\n\n`))
                    return new Promise(() => {})
                },
            })
            return Promise.resolve({ ok: true, status: 200, headers: new Headers({ 'X-Run-Id': 'run-1', 'Content-Type': 'text/event-stream' }), body })
        })
        const endpoints = fakeEndpoints(null)
        const { result } = await renderHook(() => useCoworkerChat({ endpoints, initialSessionId: 's1' }))
        await act(async () => {})
        ;(endpoints.activeRun as jest.Mock).mockClear()
        await act(async () => {
            void result.current.send('APPROVED')
        })
        await waitFor(() => expect(messageText(result.current.messages.at(-1)!)).toBe('ZeroWork is uninstalled.'))

        await act(async () => {
            await result.current.stop()
        })
        await waitFor(() => expect(result.current.busy).toBe(false))

        expect(endpoints.activeRun).not.toHaveBeenCalled()
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(result.current.error).toBeUndefined()
    })
})
