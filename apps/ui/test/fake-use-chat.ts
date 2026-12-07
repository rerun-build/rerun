import type { UIMessage } from 'ai'
import { useCallback, useState } from 'react'
import { vi } from 'vitest'

type ChatStatus = 'ready' | 'submitted' | 'streaming' | 'error'
type ChatState = { id: string; messages: UIMessage[]; status: ChatStatus; error: Error | undefined }
type Finish = { message: UIMessage; isAbort: boolean; isDisconnect: boolean; isError: boolean }
type ChatOptions = { id: string; transport?: unknown; onFinish?: (finish: Finish) => void; onData?: (part: unknown) => void; onError?: (error: Error) => void }
type SetMessages = (update: UIMessage[] | ((messages: UIMessage[]) => UIMessage[])) => void

const blank = (id: string): ChatState => ({ id, messages: [], status: 'ready', error: undefined })

/**
 * `useChat` of `@ai-sdk/react` without a stream: a test reads what a chat asked of it and moves it
 * through its statuses itself. Mocked with `vi.mock('@ai-sdk/react', async () => ({ useChat: (await
 * import('@/test/fake-use-chat')).useFakeChat }))`; a new id starts a new chat, as the real one does.
 */
export const fakeChat = {
    options: null as ChatOptions | null,
    sendMessage: vi.fn(),
    regenerate: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    resumeStream: vi.fn(async () => {}),
    clearError: vi.fn(),
    update: (_next: Partial<Omit<ChatState, 'id'>>) => {},
    reset() {
        fakeChat.options = null
        for (const fn of [fakeChat.sendMessage, fakeChat.regenerate, fakeChat.stop, fakeChat.resumeStream, fakeChat.clearError]) fn.mockClear()
    },
}

export function useFakeChat(options: ChatOptions) {
    fakeChat.options = options
    const [state, setState] = useState<ChatState>(() => blank(options.id))
    let current = state
    if (state.id !== options.id) {
        current = blank(options.id)
        setState(current)
    }
    fakeChat.update = next => setState(prev => ({ ...prev, ...next }))
    const setMessages = useCallback<SetMessages>(update => setState(prev => ({ ...prev, messages: typeof update === 'function' ? update(prev.messages) : update })), [])
    const clearError = useCallback(() => {
        fakeChat.clearError()
        setState(prev => ({ ...prev, error: undefined, status: prev.status === 'error' ? 'ready' : prev.status }))
    }, [])
    const stop = useCallback(async () => {
        await fakeChat.stop()
        setState(prev => (prev.status === 'submitted' || prev.status === 'streaming' ? { ...prev, status: 'ready' } : prev))
    }, [])
    return { id: current.id, messages: current.messages, status: current.status, error: current.error, setMessages, clearError, stop, sendMessage: fakeChat.sendMessage, regenerate: fakeChat.regenerate, resumeStream: fakeChat.resumeStream, addToolResult: vi.fn() }
}
