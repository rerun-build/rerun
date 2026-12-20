import { act, renderHook } from '@testing-library/react-native'

import type { ChatEndpoints } from './endpoints'
import { useCoworkerChat } from './useCoworkerChat'

// RER-1510: a card answered from the web, the island, a push or by a teammate stayed on screen, and
// answering it here ran its action a second time. The answer names its card; the hub refuses it once
// the conversation no longer waits on it, and the app reads the conversation again.

const mockChat = { sendMessage: jest.fn(), clearError: jest.fn(), setMessages: jest.fn(), error: undefined as Error | undefined }

jest.mock('@ai-sdk/react', () => ({
    useChat: () => ({ messages: [], status: 'ready', error: mockChat.error, clearError: mockChat.clearError, setMessages: mockChat.setMessages, resumeStream: jest.fn(async () => {}), stop: jest.fn(), sendMessage: mockChat.sendMessage, regenerate: jest.fn() }),
}))
jest.mock('@/chat/transport', () => ({ createChatTransport: () => ({}) }))
jest.mock('@/chat/background-grace', () => ({ BackgroundGrace: null }))
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }) }))

function endpoints(): ChatEndpoints {
    return {
        agentId: 'agent-1',
        sendPath: '/api/chat',
        sendBody: () => ({}),
        bornSessionOf: () => null,
        messages: jest.fn(async () => ({ messages: [], etag: null, updatedAt: null })),
        activeRun: jest.fn(async () => ({ runId: null, lastError: null })),
        stop: jest.fn(async () => {}),
        fileOwner: () => ({ kind: 'agent', agentId: 'agent-1' }),
    }
}

async function open(chatEndpoints: ChatEndpoints) {
    const rendered = await renderHook(() => useCoworkerChat({ endpoints: chatEndpoints, initialSessionId: 's1' }))
    await act(async () => {})
    jest.clearAllMocks()
    return rendered
}

describe('useCoworkerChat answering a card', () => {
    afterEach(() => {
        mockChat.error = undefined
    })

    it('names the card it answers', async () => {
        const { result } = await open(endpoints())

        await act(async () => {
            result.current.send('Here are my approval decisions: …', undefined, { answering: 'call-1' })
        })

        expect(mockChat.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ text: 'Here are my approval decisions: …' }), { body: { answering: 'call-1' } })
    })

    it('reads the conversation again, with no error card, once the hub says the card was answered', async () => {
        const chatEndpoints = endpoints()
        const { result, rerender } = await open(chatEndpoints)

        mockChat.error = new Error('{"error":"request_already_answered"}')
        await rerender({})
        await act(async () => {})

        expect(mockChat.clearError).toHaveBeenCalled()
        // The answer put on screen goes before the read, which may fail.
        const dropped = mockChat.setMessages.mock.calls.find(([update]) => typeof update === 'function')?.[0] as (messages: { role: string }[]) => unknown
        expect(dropped([{ role: 'assistant' }, { role: 'user' }])).toEqual([{ role: 'assistant' }])
        expect(chatEndpoints.messages).toHaveBeenCalled()
        expect(result.current.error).toBeUndefined()
    })
})
