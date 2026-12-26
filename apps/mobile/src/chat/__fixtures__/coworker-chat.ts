import { mobileApi } from '@rerun/contracts'

import type { ChatEndpoints } from '../endpoints'

// As the SDK does it: a resume only reports 'submitted' once the reconnect has answered, and its
// promise settles when the stream ends, or at once when the reconnect found nothing.
export const mockChat = {
    initialStatus: 'streaming',
    setStatus: (_status: string) => {},
    setError: (_error: Error | undefined) => {},
    reconnected: () => {},
    streamEnded: () => {},
    stop: jest.fn(async (): Promise<void> => mockChat.setStatus('ready')),
    resumeStream: jest.fn(
        () =>
            new Promise<void>(resolve => {
                mockChat.reconnected = () => mockChat.setStatus('submitted')
                mockChat.streamEnded = resolve
            })
    ),
    setMessages: jest.fn(),
    clearError: jest.fn(),
    initialMessages: undefined as unknown,
    messages: [] as unknown[],
    resumeOntoRef: { current: null } as { current: string | null },
    reconnectFailedRef: { current: false } as { current: boolean },
    regenerate: jest.fn(async (): Promise<void> => {}),
}

export const mockGrace = { module: null as null | { begin: jest.Mock<Promise<number>, []>; end: jest.Mock<Promise<boolean>, []> } }

// The modules the hook reads, for `jest.mock` to hand out: `jest.mock('@ai-sdk/react', () => require(…).aiSdk)`.
export const aiSdk = {
    useChat: ({ messages }: { messages?: unknown[] }) => {
        const { useState } = jest.requireActual<typeof import('react')>('react')
        mockChat.initialMessages = messages
        const [status, setStatus] = useState(mockChat.initialStatus)
        mockChat.setStatus = setStatus
        const [error, setError] = useState<Error | undefined>(undefined)
        mockChat.setError = setError
        return { messages: mockChat.messages, status, error, clearError: mockChat.clearError, setMessages: mockChat.setMessages, resumeStream: mockChat.resumeStream, stop: mockChat.stop, sendMessage: jest.fn(), regenerate: mockChat.regenerate }
    },
}

export const transport = {
    createChatTransport: ({ resumeOntoRef, reconnectFailedRef }: { resumeOntoRef: { current: string | null }; reconnectFailedRef: { current: boolean } }) => {
        mockChat.resumeOntoRef = resumeOntoRef
        mockChat.reconnectFailedRef = reconnectFailedRef
        return {}
    },
}

export const backgroundGrace = {
    get BackgroundGrace() {
        return mockGrace.module
    },
}

export function fakeEndpoints(activeRunId: string | null, lastError: string | null = null): ChatEndpoints {
    return {
        agentId: 'agent-1',
        sendPath: mobileApi.sendChatMessage.path,
        sendBody: () => ({}),
        bornSessionOf: () => null,
        messages: jest.fn(async () => ({ messages: [], etag: null, updatedAt: null })),
        activeRun: jest.fn(async () => ({ runId: activeRunId, lastError })),
        stop: jest.fn(async () => {}),
        fileOwner: () => ({ kind: 'agent', agentId: 'agent-1' }),
    }
}
