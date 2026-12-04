// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { UIMessage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('./useForemanMentionAgents', () => ({ useForemanMentionAgents: () => [] }))
vi.mock('@/components/chat/MessageView', () => ({ MessageView: ({ message }: { message: UIMessage }) => createElement('div', { 'data-view': message.id }) }))

const { ForemanChatLayer } = await import('./ForemanChatLayer')

// As useMessageActions does: a message with no words yet is drawn as it is, then wrapped once they come.
function wrap(message: UIMessage, view: ReactElement) {
    const hasText = message.parts.some(part => part.type === 'text' && part.text)
    return hasText ? createElement('div', { 'data-wrapped': message.id }, view) : view
}

const question: UIMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Draft the weekly report' }] }
const answer = (text: string): UIMessage => ({ id: 'a1', role: 'assistant', parts: text ? [{ type: 'text', text }] : [] })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('a Chief of Staff answer the selection wraps', () => {
    it('keeps its entrance when its first words arrive', () => {
        const render = (text: string) => act(() => root.render(createElement(ForemanChatLayer, { messages: [question, answer(text)], restored: true, streaming: true, wrap })))

        render('')
        const entrance = container.querySelector('[data-view="a1"]')?.parentElement
        expect(entrance).toBeTruthy()

        render('Here is the report')
        const wrapped = container.querySelector('[data-wrapped="a1"]')
        expect(wrapped?.parentElement).toBe(entrance)
        expect(entrance?.isConnected).toBe(true)
    })
})
