// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AgentComputerThumbnail } from '@/components/agent/sheet/AgentComputerThumbnail'

const viewer = vi.hoisted(() => ({ end: (_reached: boolean) => {} }))

vi.mock('@/components/desktop/DesktopViewer', () => ({
    DesktopViewer: ({ onDisconnect }: { onDisconnect: (reached: boolean) => void }) => {
        viewer.end = onDisconnect
        return null
    },
}))

vi.mock('@/lib/desktop/open-desktop', () => ({ openDesktop: async () => ({ ok: true, socketUrl: 'wss://hub.test/desktop', dock: true }) }))

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    // The same translator on every render, as the real hook: the connection opens again when it changes.
    const translators = new Map<string, unknown>()
    return {
        useTranslations: (namespace: string) => {
            if (!translators.has(namespace)) translators.set(namespace, createTranslator({ locale: 'en', messages, namespace: namespace as never }))
            return translators.get(namespace)
        },
    }
})

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

describe('AgentComputerThumbnail', () => {
    it.each([
        { reached: false, says: "The machine's screen could not be reached. Try again in a moment." },
        { reached: true, says: 'The screen went away' },
    ])('says "$says" once the socket ends with reached: $reached', async ({ reached, says }) => {
        const container = document.createElement('div')
        const root = createRoot(container)
        await act(async () => root.render(createElement(AgentComputerThumbnail, { agentId: 'a1', working: false, disabledReason: null, onOpen: () => {} })))

        act(() => viewer.end(reached))
        expect(container.textContent).toContain(says)
        act(() => root.unmount())
    })
})
