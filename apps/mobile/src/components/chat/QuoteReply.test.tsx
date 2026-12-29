import { QUOTE_FROM_USER } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import type { UIMessage } from 'ai'

import { useMessageActions } from '@/chat/useMessageActions'
import type { ChatEndpoints } from '@/chat/endpoints'

import { useQuoteReply, type QuoteSide } from './QuoteReply'


const answer: UIMessage = { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'First beat.\n\nSecond beat.' }] }
const question: UIMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Which one?' }] }

const quoteReply = () => {
    const focusComposer = jest.fn()
    const authorOf = (side: QuoteSide) => (side === 'assistant' ? 'Ada' : QUOTE_FROM_USER)
    const hook = renderHook(() => useQuoteReply({ sessionId: 's1', authorOf, scroll: { current: null }, scrollOffset: { current: 0 }, onLeaveEnd: () => {}, focusComposer }))
    return { hook, focusComposer }
}

const pressing = (messageId: string, text: string) => ({ side: 'assistant' as const, read: () => ({ messageId, text }) })

jest.mock('@/call/read-aloud', () => ({ readAloud: jest.fn(), stopReading: jest.fn(), useReadingMessageId: () => null }))

describe('useQuoteReply, a long press on a bubble', () => {
    it('quotes the bubble under the finger, not the rest of the answer', async () => {
        const { hook, focusComposer } = quoteReply()
        const { result } = await hook
        result.current.context?.touch(pressing('a1', 'Second beat.'))

        const reply = result.current.replyTo(answer)
        expect(reply).not.toBeNull()
        await act(async () => reply?.())

        expect(result.current.quote).toEqual({ from: 'Ada', messageId: 'a1', text: 'Second beat.' })
        expect(focusComposer).toHaveBeenCalledTimes(1)
    })

    it('quotes the words the bubble shows when Reply is picked, as a stream grows it', async () => {
        const { hook } = quoteReply()
        const { result } = await hook
        const drawn = { messageId: 'a1', text: 'Second be' }
        result.current.context?.touch({ side: 'assistant', read: () => drawn })

        const reply = result.current.replyTo(answer)
        drawn.text = 'Second beat.'
        await act(async () => reply?.())

        expect(result.current.quote?.text).toBe('Second beat.')
    })

    it('offers nothing when the finger rests on another message, or once it lifted', async () => {
        const { hook } = quoteReply()
        const { result } = await hook
        result.current.context?.touch(pressing('a1', 'Second beat.'))
        expect(result.current.replyTo(question)).toBeNull()

        result.current.context?.touch(null)
        expect(result.current.replyTo(answer)).toBeNull()
    })
})

describe('useQuoteReply, another conversation', () => {
    it('drops the quote taken in the previous one', async () => {
        const authorOf = () => 'Ada'
        const { result, rerender } = await renderHook(({ sessionId }: { sessionId: string | null }) => useQuoteReply({ sessionId, authorOf, scroll: { current: null }, scrollOffset: { current: 0 }, onLeaveEnd: () => {}, focusComposer: () => {} }), { initialProps: { sessionId: 's1' } })
        await act(async () => result.current.context?.quote('assistant', 'a1', 'First beat.'))
        expect(result.current.quote?.text).toBe('First beat.')

        await act(async () => rerender({ sessionId: 's2' }))
        expect(result.current.quote).toBeNull()
    })
})

describe('useMessageActions, the Reply action', () => {
    const chat = { messages: [question, answer], setMessages: () => {}, sessionId: 's1', busy: false, send: () => {}, regenerate: () => {}, error: undefined, clearError: () => {}, retry: () => {} }
    const actionsWith = (replyTo?: (message: UIMessage) => (() => void) | null, foreman = false) => renderHook(() => useMessageActions({ chat, caller: null, endpoints: {} as ChatEndpoints, agentId: 'agent-1', coworkerName: 'Ada', onEdit: () => {}, replyTo, foreman, memberId: 'user-1', onSelect: () => {} }))

    it('comes first in the menu when a bubble of the message was pressed, and quotes it', async () => {
        const quote = jest.fn()
        const { result } = await actionsWith(() => quote)
        const menu = result.current.menuOf(answer)
        expect(menu.actions).toEqual(['reply', 'copy', 'select', 'share', 'regenerate', 'readAloud', 'copyLink', 'fork', 'delete'])
        await act(async () => menu.run('reply'))
        expect(quote).toHaveBeenCalledTimes(1)
    })

    it('is left out when the press landed on nothing quotable', async () => {
        const { result } = await actionsWith(() => null)
        expect(result.current.menuOf(answer).actions).toEqual(['copy', 'select', 'share', 'regenerate', 'readAloud', 'copyLink', 'fork', 'delete'])
    })

    it('quotes a bubble of the Chief of Staff too, beside reading and passing on its words, Fork and Delete', async () => {
        const quote = jest.fn()
        const { result } = await actionsWith(() => quote, true)
        const menu = result.current.menuOf(answer)
        expect(menu.actions).toEqual(['reply', 'copy', 'select', 'share', 'readAloud', 'fork', 'delete'])
        await act(async () => menu.run('reply'))
        expect(quote).toHaveBeenCalledTimes(1)
    })
})
