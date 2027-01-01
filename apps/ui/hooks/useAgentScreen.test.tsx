// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAgentScreen } from '@/hooks/useAgentScreen'

vi.mock('@/lib/desktop/open-desktop', () => ({ openDesktop: async () => ({ ok: true, socketUrl: 'wss://hub.test/desktop', dock: true }) }))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

describe('useAgentScreen', () => {
    it.each([
        { reached: false, status: 'error' },
        { reached: true, status: 'disconnected' },
    ])('is $status once the socket ends with reached: $reached', async ({ reached, status }) => {
        let watched!: ReturnType<typeof useAgentScreen>
        function Watcher() {
            watched = useAgentScreen('a1')
            return null
        }
        const root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(Watcher)))
        expect(watched.screen.status).toBe('live')

        act(() => watched.onDisconnect(reached))
        expect(watched.screen.status).toBe(status)
        act(() => root.unmount())
    })
})
