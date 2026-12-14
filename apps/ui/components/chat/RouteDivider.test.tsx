// @vitest-environment happy-dom
import type { RouteChoice } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const CONNECTIONS = [
    { id: 'chatgpt-1', name: 'ChatGPT', provider: 'codex' },
    { id: 'openai-1', name: 'OpenAI', provider: 'openai' },
]
vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: () => ({ connections: CONNECTIONS }) }))

const { RouteDivider } = await import('./RouteDivider')

const fallback = (connectionId: string): RouteChoice => ({ name: null, status: 'low-confidence', boundary: 'first-message', connectionId, provider: connectionId === 'openai-1' ? 'openai' : 'codex', model: 'gpt-6-astra', effort: null, confidence: 0.83, criterion: null })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

// RER-1101: a ChatGPT plan and an OpenAI key both serve GPT-6 Astra. The line read "GPT-6 Astra" for
// either, so a chat billed to an OpenAI key with no credit left looked like it ran on the plan.
describe('RouteDivider', () => {
    it('names the connection the chat runs through', () => {
        act(() => root.render(createElement(RouteDivider, { choice: fallback('openai-1') })))
        expect(container.textContent).toContain('GPT-6 Astra on OpenAI')

        act(() => root.render(createElement(RouteDivider, { choice: fallback('chatgpt-1') })))
        expect(container.textContent).toContain('GPT-6 Astra on ChatGPT')
    })

    it('keeps the model alone once its connection is gone', () => {
        act(() => root.render(createElement(RouteDivider, { choice: fallback('deleted') })))
        expect(container.textContent).toContain('GPT-6 Astra')
        expect(container.textContent).not.toContain(' on ')
    })
})
